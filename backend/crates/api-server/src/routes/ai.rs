use axum::Json;
use axum::extract::{Path, Query, State};
use axum::response::IntoResponse;
use axum::response::sse::{Event, KeepAlive, Sse};
use futures::StreamExt;
use serde::Deserialize;
use std::convert::Infallible;
use std::sync::Arc;
use uuid::Uuid;

use application::ai_service::{AiService, SseEvent};
use domain::ai_conversation::{CreateConversationRequest, SendMessageRequest};

use crate::error::ApiError;
use crate::extractors::AuthUser;
use crate::response::{ApiCreated, ApiResponse};

#[derive(Deserialize)]
pub struct ListConversationsQuery {
    #[serde(default = "default_limit")]
    pub limit: i64,
}

fn default_limit() -> i64 {
    50
}

#[derive(Deserialize)]
pub struct GeneratePlanTitleRequest {
    pub prompt: String,
}

// POST /api/v1/ai/conversations
pub async fn create_conversation(
    State(service): State<Arc<AiService>>,
    AuthUser(user_id): AuthUser,
    Json(req): Json<CreateConversationRequest>,
) -> Result<ApiCreated<serde_json::Value>, ApiError> {
    let conv = service.create_conversation(user_id, req).await?;
    Ok(ApiCreated(serde_json::json!(conv)))
}

// POST /api/v1/ai/plan-title
pub async fn generate_plan_title(
    State(service): State<Arc<AiService>>,
    AuthUser(user_id): AuthUser,
    Json(req): Json<GeneratePlanTitleRequest>,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    let title = service.generate_plan_title(user_id, &req.prompt).await?;
    Ok(ApiResponse(serde_json::json!({ "title": title })))
}

// GET /api/v1/ai/conversations
pub async fn list_conversations(
    State(service): State<Arc<AiService>>,
    AuthUser(user_id): AuthUser,
    Query(query): Query<ListConversationsQuery>,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    let convs = service.list_conversations(user_id, query.limit).await?;
    Ok(ApiResponse(serde_json::json!(convs)))
}

// GET /api/v1/ai/conversations/{conversation_id}
pub async fn get_conversation(
    State(service): State<Arc<AiService>>,
    AuthUser(user_id): AuthUser,
    Path(conversation_id): Path<Uuid>,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    let (conv, messages) = service.get_conversation(conversation_id, user_id).await?;
    Ok(ApiResponse(serde_json::json!({
        "conversation": conv,
        "messages": messages
    })))
}

fn to_sse_event(ev: SseEvent) -> Event {
    let (name, payload) = match ev {
        SseEvent::Status { phase, label } => (
            "status",
            serde_json::json!({ "phase": phase, "label": label }),
        ),
        SseEvent::Delta(text) => ("delta", serde_json::json!({ "text": text })),
        SseEvent::Tool { name, label } => {
            ("tool", serde_json::json!({ "name": name, "label": label }))
        }
        SseEvent::Question(question) => ("question", serde_json::json!(question)),
        SseEvent::PlanOptions(options) => {
            ("plan_options", serde_json::json!({ "options": options }))
        }
        SseEvent::PendingPoints(points) => {
            ("pending_points", serde_json::json!({ "points": points }))
        }
        SseEvent::Done(content) => ("done", serde_json::json!({ "content": content })),
        SseEvent::Error(message) => ("error", serde_json::json!({ "message": message })),
    };
    Event::default()
        .event(name)
        .json_data(payload)
        .unwrap_or_else(|_| {
            Event::default()
                .event("error")
                .data("{\"message\":\"serialize failed\"}")
        })
}

// POST /api/v1/ai/conversations/{conversation_id}/messages/stream
pub async fn send_message_stream(
    State(service): State<Arc<AiService>>,
    AuthUser(user_id): AuthUser,
    Path(conversation_id): Path<Uuid>,
    Json(req): Json<SendMessageRequest>,
) -> axum::response::Response {
    if let Err(e) = service
        .check_quota_for_send(conversation_id, user_id, req.model_override.as_deref())
        .await
    {
        return ApiError(e).into_response();
    }
    let stream = service
        .send_message_stream(conversation_id, user_id, req)
        .await
        .map(|ev| Ok::<Event, Infallible>(to_sse_event(ev)));
    Sse::new(stream)
        .keep_alive(KeepAlive::default())
        .into_response()
}

// DELETE /api/v1/ai/conversations/{conversation_id}
pub async fn delete_conversation(
    State(service): State<Arc<AiService>>,
    AuthUser(user_id): AuthUser,
    Path(conversation_id): Path<Uuid>,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    service
        .delete_conversation(conversation_id, user_id)
        .await?;
    Ok(ApiResponse(serde_json::json!({"deleted": true})))
}
