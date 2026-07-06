use std::sync::Arc;

use axum::Json;
use axum::extract::State;

use application::settings_service::SettingsService;

use crate::error::ApiError;
use crate::extractors::AuthUser;
use crate::response::ApiResponse;

use domain::user_settings::UpdateSettingsRequest;

pub async fn list_models(
    State(service): State<Arc<SettingsService>>,
    AuthUser(user_id): AuthUser,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    let models = service.list_models(user_id).await;
    Ok(ApiResponse(serde_json::json!({ "models": models })))
}

pub async fn get_settings(
    State(service): State<Arc<SettingsService>>,
    AuthUser(user_id): AuthUser,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    let settings = service.get_settings(user_id).await?;
    Ok(ApiResponse(serde_json::json!(settings)))
}

pub async fn update_settings(
    State(service): State<Arc<SettingsService>>,
    AuthUser(user_id): AuthUser,
    Json(req): Json<UpdateSettingsRequest>,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    let settings = service.update_settings(user_id, req).await?;
    Ok(ApiResponse(serde_json::json!(settings)))
}
