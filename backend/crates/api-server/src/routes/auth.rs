use crate::error::ApiError;
use crate::extractors::AuthUser;
use crate::response::{ApiCreated, ApiResponse};
use application::auth_service::AuthService;
use axum::{Json, extract::State};
use domain::user::{LoginRequest, RegisterRequest, UserProfile};
use std::sync::Arc;

#[derive(serde::Deserialize)]
pub struct McpTokenRequest {
    pub scopes: Vec<String>,
}

pub async fn register(
    State(auth): State<Arc<AuthService>>,
    Json(req): Json<RegisterRequest>,
) -> Result<ApiCreated<UserProfile>, ApiError> {
    let profile = auth.register(req).await?;
    Ok(ApiCreated(profile))
}

pub async fn login(
    State(auth): State<Arc<AuthService>>,
    Json(req): Json<LoginRequest>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let tokens = auth.login(req).await?;
    Ok(ApiResponse(tokens))
}

pub async fn issue_mcp_token(
    State(auth): State<Arc<AuthService>>,
    AuthUser(user_id): AuthUser,
    Json(req): Json<McpTokenRequest>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let tokens = auth.issue_mcp_token(user_id, req.scopes).await?;
    Ok(ApiResponse(tokens))
}

pub async fn me(
    State(auth): State<Arc<AuthService>>,
    AuthUser(user_id): AuthUser,
) -> Result<ApiResponse<UserProfile>, ApiError> {
    let profile = auth.get_profile(user_id).await?;
    Ok(ApiResponse(profile))
}

#[derive(serde::Deserialize)]
pub struct UpdateProfileReq {
    pub display_name: Option<String>,
    pub bio: Option<String>,
    pub home_city: Option<String>,
}

pub async fn update_me(
    State(auth): State<Arc<AuthService>>,
    AuthUser(user_id): AuthUser,
    Json(req): Json<UpdateProfileReq>,
) -> Result<ApiResponse<UserProfile>, ApiError> {
    let profile = auth
        .update_profile(user_id, req.display_name, req.bio, req.home_city)
        .await?;
    Ok(ApiResponse(profile))
}
