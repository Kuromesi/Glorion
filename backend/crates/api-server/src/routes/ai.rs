use std::sync::Arc;
use axum::extract::{Path, Query, State};
use axum::Json;
use serde::Deserialize;
use uuid::Uuid;

use application::ai_service::AiService;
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

// POST /api/v1/ai/conversations
pub async fn create_conversation(
    State(service): State<Arc<AiService>>,
    AuthUser(user_id): AuthUser,
    Json(req): Json<CreateConversationRequest>,
) -> Result<ApiCreated<serde_json::Value>, ApiError> {
    let conv = service.create_conversation(user_id, req).await?;
    Ok(ApiCreated(serde_json::json!(conv)))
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

// POST /api/v1/ai/conversations/{conversation_id}/messages
pub async fn send_message(
    State(service): State<Arc<AiService>>,
    AuthUser(user_id): AuthUser,
    Path(conversation_id): Path<Uuid>,
    Json(req): Json<SendMessageRequest>,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    let response = service.send_message(conversation_id, user_id, req).await?;
    Ok(ApiResponse(serde_json::json!({
        "role": "assistant",
        "content": response.content,
        "pending_points": response.pending_points
    })))
}

// DELETE /api/v1/ai/conversations/{conversation_id}
pub async fn delete_conversation(
    State(service): State<Arc<AiService>>,
    AuthUser(user_id): AuthUser,
    Path(conversation_id): Path<Uuid>,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    service.delete_conversation(conversation_id, user_id).await?;
    Ok(ApiResponse(serde_json::json!({"deleted": true})))
}
