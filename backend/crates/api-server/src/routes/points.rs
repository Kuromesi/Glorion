use crate::error::ApiError;
use crate::extractors::AuthUser;
use crate::response::{ApiCreated, ApiResponse};
use application::point_service::PointService;
use axum::{
    Json,
    extract::{Path, State},
};
use domain::plan_point::{
    BatchCreatePointsRequest, CreatePointRequest, ReorderPointsRequest, UpdatePointRequest,
};
use std::sync::Arc;
use uuid::Uuid;

pub async fn add_point(
    State(svc): State<Arc<PointService>>,
    AuthUser(user_id): AuthUser,
    Path(plan_id): Path<Uuid>,
    Json(req): Json<CreatePointRequest>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let point = svc.add_point(plan_id, user_id, req).await?;
    Ok(ApiCreated(point))
}

pub async fn add_points(
    State(svc): State<Arc<PointService>>,
    AuthUser(user_id): AuthUser,
    Path(plan_id): Path<Uuid>,
    Json(req): Json<BatchCreatePointsRequest>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let result = svc.add_points(plan_id, user_id, req).await?;
    Ok(ApiCreated(result))
}

pub async fn list_points(
    State(svc): State<Arc<PointService>>,
    AuthUser(user_id): AuthUser,
    Path(plan_id): Path<Uuid>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let points = svc.list_points(plan_id, user_id).await?;
    Ok(ApiResponse(points))
}

pub async fn delete_point(
    State(svc): State<Arc<PointService>>,
    AuthUser(user_id): AuthUser,
    Path((plan_id, point_id)): Path<(Uuid, Uuid)>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    svc.delete_point(plan_id, point_id, user_id).await?;
    Ok(ApiResponse(serde_json::json!({"deleted": true})))
}

pub async fn update_point(
    State(svc): State<Arc<PointService>>,
    AuthUser(user_id): AuthUser,
    Path((plan_id, point_id)): Path<(Uuid, Uuid)>,
    Json(req): Json<UpdatePointRequest>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    // REST is a single-writer path with no client-supplied version, so skip the
    // optimistic-lock predicate (None); the repo still bumps resource_version.
    let point = svc
        .update_point(plan_id, point_id, user_id, req, None)
        .await?;
    Ok(ApiResponse(point))
}

pub async fn reorder_points(
    State(svc): State<Arc<PointService>>,
    AuthUser(user_id): AuthUser,
    Path(plan_id): Path<Uuid>,
    Json(req): Json<ReorderPointsRequest>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    svc.reorder_points(plan_id, user_id, req.ordered_point_ids)
        .await?;
    Ok(ApiResponse(serde_json::json!({"reordered": true})))
}
