use std::sync::Arc;

use uuid::Uuid;

use domain::ai_conversation::{AiConversation, AiMessage, CreateConversationRequest, SendMessageRequest};
use domain::error::DomainError;

use rig_core::client::CompletionClient;
use rig_core::completion::{Chat, Message};
use rig_core::providers::anthropic;

use crate::ai_tools::{AddPointTool, ListPointsTool, SearchPlacesTool};
use crate::plan_service::PlanService;
use crate::point_service::PointService;
use crate::ports::{ConversationRepository, MapProvider, MessageRepository};
use crate::settings_service::SettingsService;

pub struct AiService {
    conversation_repo: Arc<dyn ConversationRepository>,
    message_repo: Arc<dyn MessageRepository>,
    point_service: Arc<PointService>,
    map_provider: Arc<dyn MapProvider>,
    settings_service: Arc<SettingsService>,
    plan_service: Arc<PlanService>,
    llm_api_key: String,
    llm_base_url: Option<String>,
}

impl AiService {
    pub fn new(
        conversation_repo: Arc<dyn ConversationRepository>,
        message_repo: Arc<dyn MessageRepository>,
        point_service: Arc<PointService>,
        map_provider: Arc<dyn MapProvider>,
        settings_service: Arc<SettingsService>,
        plan_service: Arc<PlanService>,
        llm_api_key: String,
        llm_base_url: Option<String>,
    ) -> Self {
        Self {
            conversation_repo,
            message_repo,
            point_service,
            map_provider,
            settings_service,
            plan_service,
            llm_api_key,
            llm_base_url,
        }
    }

    // ── create conversation ────────────────────────────────────────────

    pub async fn create_conversation(
        &self,
        user_id: Uuid,
        req: CreateConversationRequest,
    ) -> Result<AiConversation, DomainError> {
        if !self.settings_service.is_valid_model(&req.model) {
            return Err(DomainError::Validation(format!(
                "unknown model: {}",
                req.model
            )));
        }

        self.conversation_repo
            .create(user_id, req.plan_id, &req.conv_type, &req.model)
            .await
    }

    // ── send message (non-streaming) ───────────────────────────────────

    pub async fn send_message(
        &self,
        conversation_id: Uuid,
        user_id: Uuid,
        req: SendMessageRequest,
    ) -> Result<String, DomainError> {
        // 1. Load conversation & verify ownership
        let conv = self
            .conversation_repo
            .find_by_id(conversation_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("conversation not found".into()))?;

        if conv.user_id != user_id {
            return Err(DomainError::Forbidden("not conversation owner".into()));
        }

        // 2. Load message history from DB
        let db_messages = self
            .message_repo
            .list_by_conversation(conversation_id)
            .await?;

        // 3. Build system preamble with optional plan context
        let preamble = self.build_preamble(&conv).await?;

        // 4. Build Rig Anthropic client
        let client = self.build_anthropic_client()?;

        // 5. Build agent with tools
        let agent = {
            let builder = client.agent(&conv.model).preamble(&preamble);

            // Attach tools if conversation is bound to a plan
            if let Some(plan_id) = conv.plan_id {
                builder
                    .tool(SearchPlacesTool {
                        map_provider: self.map_provider.clone(),
                    })
                    .tool(AddPointTool {
                        point_service: self.point_service.clone(),
                        user_id,
                        plan_id,
                    })
                    .tool(ListPointsTool {
                        point_service: self.point_service.clone(),
                        user_id,
                        plan_id,
                    })
                    .build()
            } else {
                // No plan attached -- search-only tools
                builder
                    .tool(SearchPlacesTool {
                        map_provider: self.map_provider.clone(),
                    })
                    .build()
            }
        };

        // 6. Convert DB messages to rig Message format
        let mut chat_history: Vec<Message> = db_messages
            .iter()
            .filter_map(|m| match m.role.as_str() {
                "user" => Some(Message::user(&m.content)),
                "assistant" => Some(Message::assistant(&m.content)),
                _ => None,
            })
            .collect();

        // 7. Call the agent with chat history
        let response = agent
            .chat(&req.content, &mut chat_history)
            .await
            .map_err(|e| DomainError::Internal(format!("LLM error: {e}")))?;

        // 8. Save user message and assistant response to DB
        self.message_repo
            .create(conversation_id, "user", &req.content, None, None)
            .await?;

        self.message_repo
            .create(conversation_id, "assistant", &response, None, None)
            .await?;

        // Increment message count (twice: user + assistant)
        self.conversation_repo
            .increment_message_count(conversation_id)
            .await?;
        self.conversation_repo
            .increment_message_count(conversation_id)
            .await?;

        Ok(response)
    }

    // ── list conversations ─────────────────────────────────────────────

    pub async fn list_conversations(
        &self,
        user_id: Uuid,
        limit: i64,
    ) -> Result<Vec<AiConversation>, DomainError> {
        self.conversation_repo.list_by_user(user_id, limit).await
    }

    // ── get conversation with messages ─────────────────────────────────

    pub async fn get_conversation(
        &self,
        conversation_id: Uuid,
        user_id: Uuid,
    ) -> Result<(AiConversation, Vec<AiMessage>), DomainError> {
        let conv = self
            .conversation_repo
            .find_by_id(conversation_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("conversation not found".into()))?;

        if conv.user_id != user_id {
            return Err(DomainError::Forbidden("not conversation owner".into()));
        }

        let messages = self
            .message_repo
            .list_by_conversation(conversation_id)
            .await?;

        Ok((conv, messages))
    }

    // ── delete conversation ────────────────────────────────────────────

    pub async fn delete_conversation(
        &self,
        conversation_id: Uuid,
        user_id: Uuid,
    ) -> Result<(), DomainError> {
        let conv = self
            .conversation_repo
            .find_by_id(conversation_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("conversation not found".into()))?;

        if conv.user_id != user_id {
            return Err(DomainError::Forbidden("not conversation owner".into()));
        }

        self.conversation_repo.delete(conversation_id).await
    }

    // ── private helpers ────────────────────────────────────────────────

    async fn build_preamble(&self, conv: &AiConversation) -> Result<String, DomainError> {
        let mut preamble = String::from(
            "你是一个旅行规划助手。你可以帮助用户搜索目的地、景点、餐厅等，\
             并将它们添加到旅行计划中。请用中文回答用户的问题。\n\n"
        );

        if let Some(plan_id) = conv.plan_id {
            // Load plan details for context
            let plan = self
                .plan_service
                .get_plan(plan_id, conv.user_id)
                .await;

            if let Ok(plan) = plan {
                preamble.push_str(&format!(
                    "当前旅行计划信息：\n\
                     - 标题: {}\n\
                     - 目的地: {}\n",
                    plan.title, plan.destination_city
                ));

                if let Some(start) = plan.start_date {
                    preamble.push_str(&format!("- 开始日期: {}\n", start));
                }
                if let Some(end) = plan.end_date {
                    preamble.push_str(&format!("- 结束日期: {}\n", end));
                }
                if let Some(desc) = &plan.description {
                    preamble.push_str(&format!("- 描述: {}\n", desc));
                }

                // Load existing points
                let points = self
                    .point_service
                    .list_points(plan_id, conv.user_id)
                    .await;

                if let Ok(points) = points {
                    if !points.is_empty() {
                        preamble.push_str("\n当前行程中的景点:\n");
                        for p in &points {
                            preamble.push_str(&format!(
                                "- [Day {}] {} ({})\n",
                                p.day_index,
                                p.name,
                                p.address.as_deref().unwrap_or("无地址")
                            ));
                        }
                    }
                }

                preamble.push('\n');
            }
        }

        preamble.push_str(
            "使用工具时请注意：\n\
             - 使用 search_places 搜索地点时，请提供具体的关键词和城市\n\
             - 搜索到结果后，向用户展示并确认后再使用 add_point 添加\n\
             - 使用 list_points 查看当前行程安排\n"
        );

        Ok(preamble)
    }

    fn build_anthropic_client(&self) -> Result<anthropic::Client, DomainError> {
        let mut builder = anthropic::Client::builder().api_key(&self.llm_api_key);

        if let Some(base_url) = &self.llm_base_url {
            builder = builder.base_url(base_url);
        }

        builder
            .build()
            .map_err(|e| DomainError::Internal(format!("failed to build LLM client: {e}")))
    }
}
