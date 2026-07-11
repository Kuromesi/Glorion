use std::sync::Arc;

use application::friend_service::FriendService;
use axum::{
    Json,
    extract::{Path, Query, State},
};
use domain::error::DomainError;
use domain::friend::{RespondFriendRequest, SendFriendRequest};
use serde::Deserialize;
use uuid::Uuid;

use crate::error::ApiError;
use crate::extractors::AuthUser;
use crate::response::{ApiCreated, ApiResponse};

pub struct FriendRouteState {
    pub service: Arc<FriendService>,
}

#[derive(Deserialize)]
pub struct SearchQuery {
    q: String,
}

pub async fn list_friends(
    State(state): State<Arc<FriendRouteState>>,
    AuthUser(user_id): AuthUser,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    Ok(ApiResponse(state.service.list_friends(user_id).await?))
}

pub async fn list_requests(
    State(state): State<Arc<FriendRouteState>>,
    AuthUser(user_id): AuthUser,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    Ok(ApiResponse(state.service.list_requests(user_id).await?))
}

pub async fn send_request(
    State(state): State<Arc<FriendRouteState>>,
    AuthUser(user_id): AuthUser,
    Json(req): Json<SendFriendRequest>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    Ok(ApiCreated(state.service.send_request(user_id, req).await?))
}

pub async fn respond(
    State(state): State<Arc<FriendRouteState>>,
    AuthUser(user_id): AuthUser,
    Path(id): Path<Uuid>,
    Json(req): Json<RespondFriendRequest>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    Ok(ApiResponse(state.service.respond(user_id, id, req).await?))
}

pub async fn remove(
    State(state): State<Arc<FriendRouteState>>,
    AuthUser(user_id): AuthUser,
    Path(id): Path<Uuid>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    state.service.remove(user_id, id).await?;
    Ok(ApiResponse(serde_json::json!({ "deleted": true })))
}

pub async fn suggestions(
    State(state): State<Arc<FriendRouteState>>,
    AuthUser(user_id): AuthUser,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    Ok(ApiResponse(state.service.suggestions(user_id).await?))
}

pub async fn feed(
    State(state): State<Arc<FriendRouteState>>,
    AuthUser(user_id): AuthUser,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    Ok(ApiResponse(state.service.feed(user_id).await?))
}

pub async fn search_users(
    State(state): State<Arc<FriendRouteState>>,
    AuthUser(user_id): AuthUser,
    Query(query): Query<SearchQuery>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    Ok(ApiResponse(
        state.service.search_users(user_id, &query.q).await?,
    ))
}

pub async fn friend_code(
    State(state): State<Arc<FriendRouteState>>,
    AuthUser(user_id): AuthUser,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    Ok(ApiResponse(state.service.friend_code(user_id).await?))
}

pub async fn rotate_friend_code(
    State(state): State<Arc<FriendRouteState>>,
    AuthUser(user_id): AuthUser,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    Ok(ApiResponse(
        state.service.rotate_friend_code(user_id).await?,
    ))
}

#[allow(dead_code)]
fn validation(message: &str) -> ApiError {
    ApiError(DomainError::Validation(message.into()))
}
