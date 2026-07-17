use std::sync::Arc;

use application::memory_service::MemoryService;
use axum::Json;
use axum::extract::{Path, Query, State};
use domain::error::DomainError;
use domain::user_memory::{
    MemoryCategory, SaveMemoryRequest, UpdateMemoryRequest, UpsertProfileRequest,
};
use serde::Deserialize;
use uuid::Uuid;
use validator::Validate;

use crate::error::ApiError;
use crate::extractors::AuthUser;
use crate::response::{ApiCreated, ApiResponse};

pub async fn get_profile(
    State(service): State<Arc<MemoryService>>,
    AuthUser(user_id): AuthUser,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    let profile = service.get_profile(user_id).await?;
    Ok(ApiResponse(serde_json::json!(profile)))
}

pub async fn put_profile(
    State(service): State<Arc<MemoryService>>,
    AuthUser(user_id): AuthUser,
    Json(req): Json<UpsertProfileRequest>,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    let profile = service.upsert_profile(user_id, &req).await?;
    Ok(ApiResponse(serde_json::json!(profile)))
}

#[derive(Deserialize)]
pub struct ListQuery {
    pub category: Option<String>,
}

pub async fn list_memories(
    State(service): State<Arc<MemoryService>>,
    AuthUser(user_id): AuthUser,
    Query(query): Query<ListQuery>,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    let category = query.category.as_deref().and_then(MemoryCategory::from_str);
    let memories = service.list_memories(user_id, category).await?;
    Ok(ApiResponse(serde_json::json!({ "memories": memories })))
}

pub async fn create_memory(
    State(service): State<Arc<MemoryService>>,
    AuthUser(user_id): AuthUser,
    Json(req): Json<SaveMemoryRequest>,
) -> Result<ApiCreated<serde_json::Value>, ApiError> {
    req.validate()
        .map_err(|e| DomainError::Validation(e.to_string()))?;
    let memory = service.save_memory(user_id, &req, "manual", 1.0).await?;
    Ok(ApiCreated(serde_json::json!(memory)))
}

pub async fn update_memory(
    State(service): State<Arc<MemoryService>>,
    AuthUser(user_id): AuthUser,
    Path(id): Path<Uuid>,
    Json(req): Json<UpdateMemoryRequest>,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    req.validate()
        .map_err(|e| DomainError::Validation(e.to_string()))?;
    let memory = service.update_memory(id, user_id, &req).await?;
    Ok(ApiResponse(serde_json::json!(memory)))
}

pub async fn delete_memory(
    State(service): State<Arc<MemoryService>>,
    AuthUser(user_id): AuthUser,
    Path(id): Path<Uuid>,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    service.delete_memory(id, user_id).await?;
    Ok(ApiResponse(serde_json::json!({ "deleted": true })))
}
