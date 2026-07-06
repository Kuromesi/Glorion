use std::sync::Arc;

use axum::Json;
use axum::extract::{Path, State};
use uuid::Uuid;

use application::custom_model_service::CustomModelService;
use domain::custom_model::UpsertCustomModelRequest;

use crate::error::ApiError;
use crate::extractors::AuthUser;
use crate::response::{ApiCreated, ApiResponse};

pub async fn list_custom_models(
    State(service): State<Arc<CustomModelService>>,
    AuthUser(user_id): AuthUser,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    let models = service.list(user_id).await?;
    Ok(ApiResponse(serde_json::json!({ "models": models })))
}

pub async fn create_custom_model(
    State(service): State<Arc<CustomModelService>>,
    AuthUser(user_id): AuthUser,
    Json(req): Json<UpsertCustomModelRequest>,
) -> Result<ApiCreated<serde_json::Value>, ApiError> {
    let model = service.create(user_id, req).await?;
    Ok(ApiCreated(serde_json::json!(model)))
}

pub async fn update_custom_model(
    State(service): State<Arc<CustomModelService>>,
    AuthUser(user_id): AuthUser,
    Path(id): Path<Uuid>,
    Json(req): Json<UpsertCustomModelRequest>,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    let model = service.update(id, user_id, req).await?;
    Ok(ApiResponse(serde_json::json!(model)))
}

pub async fn delete_custom_model(
    State(service): State<Arc<CustomModelService>>,
    AuthUser(user_id): AuthUser,
    Path(id): Path<Uuid>,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    service.delete(id, user_id).await?;
    Ok(ApiResponse(serde_json::json!({ "deleted": true })))
}
