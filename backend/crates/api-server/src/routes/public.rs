use crate::error::ApiError;
use crate::extractors::AuthUser;
use crate::response::{ApiCreated, ApiPaginated, ApiResponse};
use application::public_service::PublicService;
use axum::{
    Json,
    extract::{Path, Query, State},
};
use domain::comment::CreateCommentRequest;
use domain::pagination::PaginationParams;
use domain::rating::CreateRatingRequest;
use serde::Deserialize;
use std::sync::Arc;
use uuid::Uuid;

#[derive(Deserialize)]
pub struct PublicPlansQuery {
    #[serde(default = "default_page")]
    pub page: i64,
    #[serde(default = "default_page_size")]
    pub page_size: i64,
    pub city: Option<String>,
}

fn default_page() -> i64 {
    1
}
fn default_page_size() -> i64 {
    20
}

pub async fn list_public_plans(
    State(svc): State<Arc<PublicService>>,
    Query(q): Query<PublicPlansQuery>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let params = PaginationParams {
        page: q.page,
        page_size: q.page_size,
    };
    let result = svc.list_public_plans(params, q.city).await?;
    Ok(ApiPaginated {
        items: result.items,
        pagination: result.pagination,
    })
}

/// Requires an authenticated viewer (AuthUser) — the visibility gate needs the viewer identity.
/// NOTE: if the anonymous /explore square is re-enabled for logged-out browsing, switch these to
/// an OptionalAuthUser extractor (viewer: Option<Uuid>, treat None as stranger) so public plans
/// stay readable without a token.
pub async fn get_public_plan(
    State(svc): State<Arc<PublicService>>,
    AuthUser(viewer): AuthUser,
    Path(plan_id): Path<Uuid>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let plan = svc.get_public_plan(viewer, plan_id).await?;
    Ok(ApiResponse(plan))
}

pub async fn list_public_plan_points(
    State(svc): State<Arc<PublicService>>,
    AuthUser(viewer): AuthUser,
    Path(plan_id): Path<Uuid>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let points = svc.list_plan_points(viewer, plan_id).await?;
    Ok(ApiResponse(points))
}

/// Requires an authenticated viewer (AuthUser) — the visibility gate needs the viewer identity.
/// NOTE: if the anonymous /explore square is re-enabled for logged-out browsing, switch these to
/// an OptionalAuthUser extractor (viewer: Option<Uuid>, treat None as stranger) so public plans
/// stay readable without a token.
pub async fn list_comments(
    State(svc): State<Arc<PublicService>>,
    AuthUser(viewer): AuthUser,
    Path(plan_id): Path<Uuid>,
    Query(params): Query<PaginationParams>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let result = svc.list_comments(viewer, plan_id, params).await?;
    Ok(ApiPaginated {
        items: result.items,
        pagination: result.pagination,
    })
}

pub async fn rate_plan(
    State(svc): State<Arc<PublicService>>,
    AuthUser(user_id): AuthUser,
    Path(plan_id): Path<Uuid>,
    Json(req): Json<CreateRatingRequest>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let rating = svc.rate_plan(plan_id, user_id, req).await?;
    Ok(ApiCreated(rating))
}

pub async fn add_comment(
    State(svc): State<Arc<PublicService>>,
    AuthUser(user_id): AuthUser,
    Path(plan_id): Path<Uuid>,
    Json(req): Json<CreateCommentRequest>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let comment = svc.add_comment(plan_id, user_id, req).await?;
    Ok(ApiCreated(comment))
}

pub async fn delete_comment(
    State(svc): State<Arc<PublicService>>,
    AuthUser(user_id): AuthUser,
    Path((plan_id, comment_id)): Path<(Uuid, Uuid)>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let _ = plan_id;
    svc.delete_comment(comment_id, user_id).await?;
    Ok(ApiResponse(serde_json::json!({"deleted": true})))
}
