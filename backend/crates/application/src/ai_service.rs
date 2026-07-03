use std::sync::Arc;
use std::sync::Mutex;

use uuid::Uuid;

use domain::ai_conversation::{
    AiAssistantResponse, AiConversation, AiMessage, CreateConversationRequest, PendingAiPoint,
    SendMessageRequest,
};
use domain::error::DomainError;

use futures::StreamExt;
use serde::{Deserialize, Serialize};
use tokio_stream::wrappers::ReceiverStream;

use rig_core::agent::{Agent, AgentBuilder, MultiTurnStreamItem, StreamingResult};
use rig_core::client::CompletionClient;
use rig_core::completion::{Chat, CompletionModel, Message};
use rig_core::providers::{anthropic, openai};
use rig_core::streaming::{StreamedAssistantContent, StreamingChat};

use crate::ai_tools::{
    AddPointTool, AskUserTool, CalculateRouteTool, DeletePointTool, GeocodeTool,
    GetPlaceDetailsTool, GetPlanTool, GetWeatherTool, ListPointsTool, MovePointTool,
    OptimizeDayTool, PendingAiPoints, ReverseGeocodeTool, SavePointTool, SearchPlacesTool,
    UpdatePlanTool, UpdatePointTool, ValidatePlanTool,
};
use crate::plan_service::PlanService;
use crate::point_service::PointService;
use crate::ports::{ConversationRepository, MapProvider, MessageRepository, WeatherProvider};
use crate::route_service::RouteService;
use crate::settings_service::SettingsService;

#[derive(Clone, Copy)]
pub enum LlmApiFormat {
    Anthropic,
    OpenAI,
}

/// Streaming events produced by AiService and converted to axum SSE events by api-server.
#[derive(Debug, Clone)]
pub enum SseEvent {
    Delta(String),
    Tool { name: String, label: String },
    Question(SseQuestion),
    PendingPoints(Vec<PendingAiPoint>),
    Done(String),
    Error(String),
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SseQuestion {
    pub question: String,
    pub options: Vec<SseQuestionOption>,
    pub allow_free_text: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SseQuestionOption {
    pub label: String,
    pub value: String,
}

#[derive(Clone)]
pub struct AiService {
    conversation_repo: Arc<dyn ConversationRepository>,
    message_repo: Arc<dyn MessageRepository>,
    point_service: Arc<PointService>,
    route_service: Arc<RouteService>,
    map_provider: Arc<dyn MapProvider>,
    weather_provider: Arc<dyn WeatherProvider>,
    settings_service: Arc<SettingsService>,
    plan_service: Arc<PlanService>,
    llm_api_key: String,
    llm_base_url: Option<String>,
    api_format: LlmApiFormat,
}

const LLM_TOOL_MAX_TURNS: usize = 20;

impl AiService {
    pub fn new(
        conversation_repo: Arc<dyn ConversationRepository>,
        message_repo: Arc<dyn MessageRepository>,
        point_service: Arc<PointService>,
        route_service: Arc<RouteService>,
        map_provider: Arc<dyn MapProvider>,
        weather_provider: Arc<dyn WeatherProvider>,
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
            route_service,
            map_provider,
            weather_provider,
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

        let model = req.model_override.as_deref().unwrap_or(conv.model.as_str());
        if !self.settings_service.is_valid_model(model) {
            return Err(DomainError::Validation(format!("unknown model: {}", model)));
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

        let response = match self.api_format {
            LlmApiFormat::Anthropic => {
                let client = self.build_anthropic_client()?;
                let agent = self.build_agent(
                    client.agent(model),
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
                let agent = self.build_agent(
                    client.agent(model),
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

    pub async fn send_message_stream(
        &self,
        conversation_id: Uuid,
        user_id: Uuid,
        req: SendMessageRequest,
    ) -> ReceiverStream<SseEvent> {
        let (tx, rx) = tokio::sync::mpsc::channel::<SseEvent>(64);
        let svc = self.clone();

        tokio::spawn(async move {
            // ── Validation ──
            let conv = match svc.conversation_repo.find_by_id(conversation_id).await {
                Ok(Some(c)) => c,
                Ok(None) => {
                    let _ = tx
                        .send(SseEvent::Error("conversation not found".into()))
                        .await;
                    return;
                }
                Err(e) => {
                    let _ = tx.send(SseEvent::Error(format!("{e}"))).await;
                    return;
                }
            };
            if conv.user_id != user_id {
                let _ = tx
                    .send(SseEvent::Error("not conversation owner".into()))
                    .await;
                return;
            }
            let model = req
                .model_override
                .clone()
                .unwrap_or_else(|| conv.model.clone());
            if !svc.settings_service.is_valid_model(&model) {
                let _ = tx
                    .send(SseEvent::Error(format!("unknown model: {model}")))
                    .await;
                return;
            }

            // ── Context preparation ──
            let db_messages = match svc.message_repo.list_by_conversation(conversation_id).await {
                Ok(m) => m,
                Err(e) => {
                    let _ = tx.send(SseEvent::Error(format!("{e}"))).await;
                    return;
                }
            };
            let preamble = match svc.build_preamble(&conv).await {
                Ok(p) => p,
                Err(e) => {
                    let _ = tx.send(SseEvent::Error(format!("{e}"))).await;
                    return;
                }
            };
            let pending_points: PendingAiPoints = Arc::new(Mutex::new(Vec::new()));
            let chat_history: Vec<Message> = db_messages
                .iter()
                .filter_map(|m| match m.role.as_str() {
                    "user" => Some(Message::user(&m.content)),
                    "assistant" => Some(Message::assistant(&m.content)),
                    _ => None,
                })
                .collect();

            // ── Stream driving ──
            let result: Result<String, String> = match svc.api_format {
                LlmApiFormat::Anthropic => match svc.build_anthropic_client() {
                    Ok(client) => {
                        let agent = svc.build_agent(
                            client.agent(&model),
                            &conv,
                            &preamble,
                            user_id,
                            pending_points.clone(),
                        );
                        let stream = agent.stream_chat(&req.content, chat_history).await;
                        drive_agent_stream(stream, &tx).await
                    }
                    Err(e) => Err(format!("{e}")),
                },
                LlmApiFormat::OpenAI => match svc.build_openai_client() {
                    Ok(client) => {
                        let agent = svc.build_agent(
                            client.agent(&model),
                            &conv,
                            &preamble,
                            user_id,
                            pending_points.clone(),
                        );
                        let stream = agent.stream_chat(&req.content, chat_history).await;
                        drive_agent_stream(stream, &tx).await
                    }
                    Err(e) => Err(format!("{e}")),
                },
            };

            let content = match result {
                Ok(c) => c,
                Err(e) => {
                    let _ = tx.send(SseEvent::Error(e)).await;
                    return;
                }
            };

            // ── Persistence, only after success to match the non-streaming path ──
            if let Err(e) = svc
                .message_repo
                .create(conversation_id, "user", &req.content, None, None)
                .await
            {
                let _ = tx.send(SseEvent::Error(format!("{e}"))).await;
                return;
            }
            if let Err(e) = svc
                .message_repo
                .create(conversation_id, "assistant", &content, None, None)
                .await
            {
                let _ = tx.send(SseEvent::Error(format!("{e}"))).await;
                return;
            }
            let _ = svc
                .conversation_repo
                .increment_message_count(conversation_id)
                .await;
            let _ = svc
                .conversation_repo
                .increment_message_count(conversation_id)
                .await;

            // ── Pending points and completion ──
            if let Ok(points) = take_pending_points(&pending_points) {
                if !points.is_empty() {
                    let _ = tx.send(SseEvent::PendingPoints(points)).await;
                }
            }
            let _ = tx.send(SseEvent::Done(content)).await;
        });

        ReceiverStream::new(rx)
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

    fn build_agent<M>(
        &self,
        builder: AgentBuilder<M>,
        conv: &AiConversation,
        preamble: &str,
        user_id: Uuid,
        pending_points: PendingAiPoints,
    ) -> Agent<M>
    where
        M: CompletionModel,
    {
        let builder = builder
            .preamble(preamble)
            .max_tokens(4096)
            .default_max_turns(LLM_TOOL_MAX_TURNS)
            .tool(AskUserTool);
        if let Some(plan_id) = conv.plan_id {
            builder
                .tool(SearchPlacesTool {
                    map_provider: self.map_provider.clone(),
                })
                .tool(GetPlaceDetailsTool {
                    map_provider: self.map_provider.clone(),
                })
                .tool(GeocodeTool {
                    map_provider: self.map_provider.clone(),
                })
                .tool(ReverseGeocodeTool {
                    map_provider: self.map_provider.clone(),
                })
                .tool(GetWeatherTool {
                    weather_provider: self.weather_provider.clone(),
                })
                .tool(AddPointTool { pending_points })
                .tool(GetPlanTool {
                    plan_service: self.plan_service.clone(),
                    point_service: self.point_service.clone(),
                    user_id,
                    plan_id,
                })
                .tool(ListPointsTool {
                    point_service: self.point_service.clone(),
                    user_id,
                    plan_id,
                })
                .tool(UpdatePlanTool {
                    plan_service: self.plan_service.clone(),
                    user_id,
                    plan_id,
                })
                .tool(SavePointTool {
                    point_service: self.point_service.clone(),
                    user_id,
                    plan_id,
                })
                .tool(UpdatePointTool {
                    point_service: self.point_service.clone(),
                    user_id,
                    plan_id,
                })
                .tool(DeletePointTool {
                    point_service: self.point_service.clone(),
                    user_id,
                    plan_id,
                })
                .tool(MovePointTool {
                    point_service: self.point_service.clone(),
                    user_id,
                    plan_id,
                })
                .tool(CalculateRouteTool {
                    route_service: self.route_service.clone(),
                    user_id,
                    plan_id,
                })
                .tool(ValidatePlanTool {
                    plan_service: self.plan_service.clone(),
                    point_service: self.point_service.clone(),
                    user_id,
                    plan_id,
                })
                .tool(OptimizeDayTool {
                    point_service: self.point_service.clone(),
                    user_id,
                    plan_id,
                })
                .build()
        } else {
            builder
                .tool(SearchPlacesTool {
                    map_provider: self.map_provider.clone(),
                })
                .tool(GetPlaceDetailsTool {
                    map_provider: self.map_provider.clone(),
                })
                .tool(GeocodeTool {
                    map_provider: self.map_provider.clone(),
                })
                .tool(ReverseGeocodeTool {
                    map_provider: self.map_provider.clone(),
                })
                .tool(GetWeatherTool {
                    weather_provider: self.weather_provider.clone(),
                })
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
             并将它们添加到旅行计划中。请用中文回答用户的问题。\n\n",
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
             - 使用 get_place_details 查询 POI 详情；使用 geocode / reverse_geocode 处理地址和坐标\n\
             - 使用 get_weather 查询坐标天气；如果用户只给城市或地点，先用 geocode 获取坐标\n\
             - 使用 add_point 只会生成地图上的待确认候选标点，不会保存到行程；调用后请提示用户点击地图上的对号或叉号确认，不要说已经添加成功\n\
             - 用户明确要求加入某个地点时，使用 save_point 直接保存到行程\n\
             - 使用 get_plan 查看完整规划，使用 list_points 查看当前标点\n\
             - 使用 update_plan 修改标题、城市、日期、描述、天数等规划信息\n\
             - 使用 update_point / delete_point / move_point 修改、删除、移动或重排已保存地点\n\
             - 使用 validate_plan 检查行程是否过满、空天、缺少停留时长或距离过长\n\
             - 使用 optimize_day 给出某天顺序优化建议，用户确认后再调用 move_point 保存\n\
             - 使用 calculate_route 计算某天路线；如果用户只是要候选建议，请先解释建议，用户确认后再落盘\n\
             - 当缺少一个会显著影响行程的偏好时，使用 ask_user 一次只问一个问题，并提供 2-4 个短选项；问完后停止并等待用户回答，不要一次抛出多段问题\n"
        );

        Ok(preamble)
    }
}

fn take_pending_points(
    pending_points: &PendingAiPoints,
) -> Result<Vec<PendingAiPoint>, DomainError> {
    let points = pending_points
        .lock()
        .map_err(|_| DomainError::Internal("pending point collector is unavailable".to_string()))?
        .clone();
    Ok(points)
}

/// Consumes Rig's multi-turn stream, sends text deltas and tool calls through tx, and returns the final text.
async fn drive_agent_stream<R>(
    mut stream: StreamingResult<R>,
    tx: &tokio::sync::mpsc::Sender<SseEvent>,
) -> Result<String, String>
where
    R: Clone + Unpin + Send,
{
    let mut acc = String::new();
    let mut final_text: Option<String> = None;

    while let Some(item) = stream.next().await {
        match item {
            Ok(MultiTurnStreamItem::StreamAssistantItem(content)) => match content {
                StreamedAssistantContent::Text(t) => {
                    acc.push_str(&t.text);
                    let _ = tx.send(SseEvent::Delta(t.text)).await;
                }
                StreamedAssistantContent::ToolCall { tool_call, .. } => {
                    if tool_call.function.name == "ask_user" {
                        if let Some(question) =
                            question_from_tool_args(&tool_call.function.arguments)
                        {
                            let content = question.question.clone();
                            let _ = tx.send(SseEvent::Question(question)).await;
                            return Ok(content);
                        }
                    }
                    let label =
                        tool_status_label(&tool_call.function.name, &tool_call.function.arguments);
                    let _ = tx
                        .send(SseEvent::Tool {
                            name: tool_call.function.name,
                            label,
                        })
                        .await;
                }
                _ => {}
            },
            Ok(MultiTurnStreamItem::FinalResponse(fin)) => {
                final_text = Some(fin.response().to_string());
            }
            Ok(_) => {}
            Err(e) => return Err(format!("LLM error: {e}")),
        }
    }

    Ok(final_text.filter(|s| !s.is_empty()).unwrap_or(acc))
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
        "save_point" => match args.get("name").and_then(|v| v.as_str()) {
            Some(n) if !n.is_empty() => format!("正在保存地点：{n}"),
            _ => "正在保存地点".to_string(),
        },
        "list_points" => "正在查看当前行程".to_string(),
        "get_plan" => "正在读取完整规划".to_string(),
        "update_plan" => "正在更新规划信息".to_string(),
        "update_point" => "正在更新地点".to_string(),
        "delete_point" => "正在删除地点".to_string(),
        "move_point" => "正在调整地点顺序".to_string(),
        "calculate_route" => match args.get("day_index").and_then(|v| v.as_i64()) {
            Some(day) => format!("正在计算 Day {day} 路线"),
            None => "正在计算路线".to_string(),
        },
        "validate_plan" => "正在检查行程合理性".to_string(),
        "optimize_day" => match args.get("day_index").and_then(|v| v.as_i64()) {
            Some(day) => format!("正在优化 Day {day} 顺序"),
            None => "正在优化当天顺序".to_string(),
        },
        "get_place_details" => "正在查询地点详情".to_string(),
        "geocode" => "正在解析地址".to_string(),
        "reverse_geocode" => "正在反查地址".to_string(),
        "get_weather" => "正在查询天气".to_string(),
        "ask_user" => "正在等待你的选择".to_string(),
        other => format!("正在调用 {other}"),
    }
}

fn question_from_tool_args(args: &serde_json::Value) -> Option<SseQuestion> {
    let question = args.get("question")?.as_str()?.trim();
    if question.is_empty() {
        return None;
    }

    let options = args
        .get("options")
        .and_then(|value| value.as_array())
        .map(|items| {
            items
                .iter()
                .filter_map(|item| {
                    if let Some(label) = item.as_str() {
                        let label = label.trim();
                        if label.is_empty() {
                            return None;
                        }
                        return Some(SseQuestionOption {
                            label: label.to_string(),
                            value: label.to_string(),
                        });
                    }

                    let label = item.get("label")?.as_str()?.trim();
                    if label.is_empty() {
                        return None;
                    }
                    let value = item
                        .get("value")
                        .and_then(|value| value.as_str())
                        .map(str::trim)
                        .filter(|value| !value.is_empty())
                        .unwrap_or(label);
                    Some(SseQuestionOption {
                        label: label.to_string(),
                        value: value.to_string(),
                    })
                })
                .take(4)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    if options.is_empty() {
        return None;
    }

    Some(SseQuestion {
        question: question.to_string(),
        options,
        allow_free_text: true,
    })
}

#[cfg(test)]
mod tests {
    use super::{LLM_TOOL_MAX_TURNS, question_from_tool_args, tool_status_label};
    use serde_json::json;

    #[test]
    fn tool_turn_budget_supports_multi_day_planning() {
        assert!(
            LLM_TOOL_MAX_TURNS >= 16,
            "multi-day planning needs enough tool rounds for search, cleanup, save, and validation"
        );
    }

    #[test]
    fn label_for_search_places_uses_keyword() {
        let args = json!({"keyword": "西湖", "city": "杭州"});
        assert_eq!(
            tool_status_label("search_places", &args),
            "正在搜索地点：西湖"
        );
    }

    #[test]
    fn label_for_search_places_without_keyword() {
        let args = json!({"city": "杭州"});
        assert_eq!(tool_status_label("search_places", &args), "正在搜索地点");
    }

    #[test]
    fn label_for_add_point_uses_name() {
        let args = json!({"name": "灵隐寺"});
        assert_eq!(
            tool_status_label("add_point", &args),
            "正在标记候选地点：灵隐寺"
        );
    }

    #[test]
    fn label_for_list_points_is_fixed() {
        assert_eq!(
            tool_status_label("list_points", &json!({})),
            "正在查看当前行程"
        );
    }

    #[test]
    fn label_for_save_point_uses_name() {
        let args = json!({"name": "西溪湿地"});
        assert_eq!(
            tool_status_label("save_point", &args),
            "正在保存地点：西溪湿地"
        );
    }

    #[test]
    fn label_for_update_plan_is_fixed() {
        assert_eq!(
            tool_status_label("update_plan", &json!({})),
            "正在更新规划信息"
        );
    }

    #[test]
    fn label_for_calculate_route_uses_day_index() {
        let args = json!({"day_index": 2, "mode": "walking"});
        assert_eq!(
            tool_status_label("calculate_route", &args),
            "正在计算 Day 2 路线"
        );
    }

    #[test]
    fn label_for_validate_plan_is_fixed() {
        assert_eq!(
            tool_status_label("validate_plan", &json!({})),
            "正在检查行程合理性"
        );
    }

    #[test]
    fn label_for_optimize_day_uses_day_index() {
        let args = json!({"day_index": 3});
        assert_eq!(
            tool_status_label("optimize_day", &args),
            "正在优化 Day 3 顺序"
        );
    }

    #[test]
    fn label_for_get_weather_is_fixed() {
        assert_eq!(tool_status_label("get_weather", &json!({})), "正在查询天气");
    }

    #[test]
    fn label_for_ask_user_is_fixed() {
        assert_eq!(
            tool_status_label("ask_user", &json!({})),
            "正在等待你的选择"
        );
    }

    #[test]
    fn question_from_tool_args_parses_button_options() {
        let question = question_from_tool_args(&json!({
            "question": "你们更想要哪种节奏？",
            "options": [
                {"label": "轻松", "value": "轻松"},
                {"label": "紧凑", "value": "紧凑"}
            ],
            "allow_free_text": true
        }))
        .expect("question payload");

        assert_eq!(question.question, "你们更想要哪种节奏？");
        assert_eq!(question.options.len(), 2);
        assert_eq!(question.options[0].label, "轻松");
        assert_eq!(question.options[1].value, "紧凑");
        assert!(question.allow_free_text);
    }

    #[test]
    fn question_from_tool_args_defaults_to_free_text() {
        let question = question_from_tool_args(&json!({
            "question": "你们更想要哪种节奏？",
            "options": [
                {"label": "轻松"},
                {"label": "紧凑"}
            ]
        }))
        .expect("question payload");

        assert!(question.allow_free_text);
    }

    #[test]
    fn question_from_tool_args_keeps_free_text_when_disabled_by_model() {
        let question = question_from_tool_args(&json!({
            "question": "你们更想要哪种节奏？",
            "options": [
                {"label": "轻松"},
                {"label": "紧凑"}
            ],
            "allow_free_text": false
        }))
        .expect("question payload");

        assert!(question.allow_free_text);
    }

    #[test]
    fn label_for_unknown_tool_falls_back() {
        assert_eq!(tool_status_label("foo_bar", &json!({})), "正在调用 foo_bar");
    }
}
