use std::sync::Arc;
use std::sync::Mutex;

use uuid::Uuid;

use domain::ai_conversation::{AiAssistantResponse, AiConversation, AiMessage, CreateConversationRequest, PendingAiPoint, SendMessageRequest};
use domain::error::DomainError;

use rig_core::client::CompletionClient;
use rig_core::completion::{Chat, Message};
use rig_core::providers::{anthropic, openai};

use crate::ai_tools::{AddPointTool, ListPointsTool, PendingAiPoints, SearchPlacesTool};
use crate::plan_service::PlanService;
use crate::point_service::PointService;
use crate::ports::{ConversationRepository, MapProvider, MessageRepository};
use crate::settings_service::SettingsService;

#[derive(Clone, Copy)]
pub enum LlmApiFormat {
    Anthropic,
    OpenAI,
}

#[derive(Clone)]
pub struct AiService {
    conversation_repo: Arc<dyn ConversationRepository>,
    message_repo: Arc<dyn MessageRepository>,
    point_service: Arc<PointService>,
    map_provider: Arc<dyn MapProvider>,
    settings_service: Arc<SettingsService>,
    plan_service: Arc<PlanService>,
    llm_api_key: String,
    llm_base_url: Option<String>,
    api_format: LlmApiFormat,
}

const LLM_TOOL_MAX_TURNS: usize = 4;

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
        api_format: String,
    ) -> Self {
        let api_format = match api_format.as_str() {
            "openai" => LlmApiFormat::OpenAI,
            _ => LlmApiFormat::Anthropic,
        };
        Self {
            conversation_repo,
            message_repo,
            point_service,
            map_provider,
            settings_service,
            plan_service,
            llm_api_key,
            llm_base_url,
            api_format,
        }
    }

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

    pub async fn send_message(
        &self,
        conversation_id: Uuid,
        user_id: Uuid,
        req: SendMessageRequest,
    ) -> Result<AiAssistantResponse, DomainError> {
        let conv = self
            .conversation_repo
            .find_by_id(conversation_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("conversation not found".into()))?;

        if conv.user_id != user_id {
            return Err(DomainError::Forbidden("not conversation owner".into()));
        }

        let model = req
            .model_override
            .as_deref()
            .unwrap_or(conv.model.as_str());
        if !self.settings_service.is_valid_model(model) {
            return Err(DomainError::Validation(format!(
                "unknown model: {}",
                model
            )));
        }

        let db_messages = self
            .message_repo
            .list_by_conversation(conversation_id)
            .await?;

        let preamble = self.build_preamble(&conv).await?;
        let pending_points: PendingAiPoints = Arc::new(Mutex::new(Vec::new()));

        let mut chat_history: Vec<Message> = db_messages
            .iter()
            .filter_map(|m| match m.role.as_str() {
                "user" => Some(Message::user(&m.content)),
                "assistant" => Some(Message::assistant(&m.content)),
                _ => None,
            })
            .collect();

        let response = match &self.api_format {
            LlmApiFormat::Anthropic => {
                let client = self.build_anthropic_client()?;
                let agent = self.build_agent_anthropic(
                    &client,
                    model,
                    &conv,
                    &preamble,
                    user_id,
                    pending_points.clone(),
                );
                agent
                    .chat(&req.content, &mut chat_history)
                    .await
                    .map_err(|e| DomainError::Internal(format!("LLM error: {e}")))?
            }
            LlmApiFormat::OpenAI => {
                let client = self.build_openai_client()?;
                let agent = self.build_agent_openai(
                    &client,
                    model,
                    &conv,
                    &preamble,
                    user_id,
                    pending_points.clone(),
                );
                agent
                    .chat(&req.content, &mut chat_history)
                    .await
                    .map_err(|e| DomainError::Internal(format!("LLM error: {e}")))?
            }
        };

        self.message_repo
            .create(conversation_id, "user", &req.content, None, None)
            .await?;

        self.message_repo
            .create(conversation_id, "assistant", &response, None, None)
            .await?;

        self.conversation_repo
            .increment_message_count(conversation_id)
            .await?;
        self.conversation_repo
            .increment_message_count(conversation_id)
            .await?;

        let pending_points = take_pending_points(&pending_points)?;

        Ok(AiAssistantResponse {
            content: response,
            pending_points,
        })
    }

    pub async fn list_conversations(
        &self,
        user_id: Uuid,
        limit: i64,
    ) -> Result<Vec<AiConversation>, DomainError> {
        self.conversation_repo.list_by_user(user_id, limit).await
    }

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

    // ── agent builders ────────────────────────────────────────────────

    fn build_agent_anthropic(
        &self,
        client: &anthropic::Client,
        model: &str,
        conv: &AiConversation,
        preamble: &str,
        user_id: Uuid,
        pending_points: PendingAiPoints,
    ) -> impl Chat + '_ {
        let builder = client
            .agent(model)
            .preamble(preamble)
            .max_tokens(4096)
            .default_max_turns(LLM_TOOL_MAX_TURNS);
        if let Some(plan_id) = conv.plan_id {
            builder
                .tool(SearchPlacesTool { map_provider: self.map_provider.clone() })
                .tool(AddPointTool { pending_points })
                .tool(ListPointsTool { point_service: self.point_service.clone(), user_id, plan_id })
                .build()
        } else {
            builder
                .tool(SearchPlacesTool { map_provider: self.map_provider.clone() })
                .build()
        }
    }

    fn build_agent_openai(
        &self,
        client: &openai::Client,
        model: &str,
        conv: &AiConversation,
        preamble: &str,
        user_id: Uuid,
        pending_points: PendingAiPoints,
    ) -> impl Chat + '_ {
        let builder = client
            .agent(model)
            .preamble(preamble)
            .max_tokens(4096)
            .default_max_turns(LLM_TOOL_MAX_TURNS);
        if let Some(plan_id) = conv.plan_id {
            builder
                .tool(SearchPlacesTool { map_provider: self.map_provider.clone() })
                .tool(AddPointTool { pending_points })
                .tool(ListPointsTool { point_service: self.point_service.clone(), user_id, plan_id })
                .build()
        } else {
            builder
                .tool(SearchPlacesTool { map_provider: self.map_provider.clone() })
                .build()
        }
    }

    // ── client builders ───────────────────────────────────────────────

    fn build_anthropic_client(&self) -> Result<anthropic::Client, DomainError> {
        let mut builder = anthropic::Client::builder().api_key(&self.llm_api_key);
        if let Some(base_url) = &self.llm_base_url {
            builder = builder.base_url(base_url);
        }
        builder
            .build()
            .map_err(|e| DomainError::Internal(format!("failed to build Anthropic client: {e}")))
    }

    fn build_openai_client(&self) -> Result<openai::Client, DomainError> {
        let mut builder = openai::Client::builder().api_key(&self.llm_api_key);
        if let Some(base_url) = &self.llm_base_url {
            builder = builder.base_url(base_url);
        }
        builder
            .build()
            .map_err(|e| DomainError::Internal(format!("failed to build OpenAI client: {e}")))
    }

    // ── preamble ──────────────────────────────────────────────────────

    async fn build_preamble(&self, conv: &AiConversation) -> Result<String, DomainError> {
        let mut preamble = String::from(
            "你是一个旅行规划助手。你可以帮助用户搜索目的地、景点、餐厅等，\
             并将它们添加到旅行计划中。请用中文回答用户的问题。\n\n"
        );

        if let Some(plan_id) = conv.plan_id {
            let plan = self.plan_service.get_plan(plan_id, conv.user_id).await;

            if let Ok(plan) = plan {
                preamble.push_str(&format!(
                    "当前旅行计划信息：\n- 标题: {}\n- 目的地: {}\n",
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

                let points = self.point_service.list_points(plan_id, conv.user_id).await;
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
             - 使用 add_point 只会生成地图上的待确认候选标点，不会保存到行程；调用后请提示用户点击地图上的对号或叉号确认，不要说已经添加成功\n\
             - 使用 list_points 查看当前行程安排\n"
        );

        Ok(preamble)
    }
}

fn take_pending_points(pending_points: &PendingAiPoints) -> Result<Vec<PendingAiPoint>, DomainError> {
    let points = pending_points
        .lock()
        .map_err(|_| DomainError::Internal("pending point collector is unavailable".to_string()))?
        .clone();
    Ok(points)
}

fn tool_status_label(name: &str, args: &serde_json::Value) -> String {
    match name {
        "search_places" => match args.get("keyword").and_then(|v| v.as_str()) {
            Some(k) if !k.is_empty() => format!("正在搜索地点：{k}"),
            _ => "正在搜索地点".to_string(),
        },
        "add_point" => match args.get("name").and_then(|v| v.as_str()) {
            Some(n) if !n.is_empty() => format!("正在标记候选地点：{n}"),
            _ => "正在标记候选地点".to_string(),
        },
        "list_points" => "正在查看当前行程".to_string(),
        other => format!("正在调用 {other}"),
    }
}

#[cfg(test)]
mod tests {
    use super::tool_status_label;
    use serde_json::json;

    #[test]
    fn label_for_search_places_uses_keyword() {
        let args = json!({"keyword": "西湖", "city": "杭州"});
        assert_eq!(tool_status_label("search_places", &args), "正在搜索地点：西湖");
    }

    #[test]
    fn label_for_search_places_without_keyword() {
        let args = json!({"city": "杭州"});
        assert_eq!(tool_status_label("search_places", &args), "正在搜索地点");
    }

    #[test]
    fn label_for_add_point_uses_name() {
        let args = json!({"name": "灵隐寺"});
        assert_eq!(tool_status_label("add_point", &args), "正在标记候选地点：灵隐寺");
    }

    #[test]
    fn label_for_list_points_is_fixed() {
        assert_eq!(tool_status_label("list_points", &json!({})), "正在查看当前行程");
    }

    #[test]
    fn label_for_unknown_tool_falls_back() {
        assert_eq!(tool_status_label("foo_bar", &json!({})), "正在调用 foo_bar");
    }
}
