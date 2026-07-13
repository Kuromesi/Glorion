use crate::error::ApiError;
use crate::extractors::AuthUser;
use crate::response::{ApiCreated, ApiPaginated, ApiResponse};
use application::plan_service::PlanService;
use axum::{
    Json,
    extract::{Path, Query, State},
};
use domain::pagination::{PaginationInfo, PaginationParams};
use domain::plan_operation::{ActorKind, OpContext};
use domain::trip_plan::{CreatePlanRequest, UpdatePlanRequest};
use std::sync::Arc;
use uuid::Uuid;

pub async fn create_plan(
    State(svc): State<Arc<PlanService>>,
    AuthUser(user_id): AuthUser,
    Json(req): Json<CreatePlanRequest>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let plan = svc.create_plan(user_id, req).await?;
    Ok(ApiCreated(plan))
}

pub async fn list_plans(
    State(svc): State<Arc<PlanService>>,
    AuthUser(user_id): AuthUser,
    Query(params): Query<PaginationParams>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let accessible = svc.list_accessible(user_id).await?;
    let total = accessible.len() as i64;
    let plans = accessible
        .into_iter()
        .skip(params.offset() as usize)
        .take(params.limit() as usize)
        .map(|(plan, _role)| plan)
        .collect::<Vec<_>>();
    Ok(ApiPaginated {
        items: plans,
        pagination: PaginationInfo::new(params.page(), params.limit(), total),
    })
}

pub async fn get_plan(
    State(svc): State<Arc<PlanService>>,
    AuthUser(user_id): AuthUser,
    Path(plan_id): Path<Uuid>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let plan = svc.get_plan(plan_id, user_id).await?;
    Ok(ApiResponse(plan))
}

pub async fn update_plan(
    State(svc): State<Arc<PlanService>>,
    AuthUser(user_id): AuthUser,
    Path(plan_id): Path<Uuid>,
    Json(req): Json<UpdatePlanRequest>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let ctx = OpContext::new(user_id, ActorKind::User);
    let plan = svc.update_plan(plan_id, user_id, req, &ctx).await?;
    Ok(ApiResponse(plan))
}

pub async fn delete_plan(
    State(svc): State<Arc<PlanService>>,
    AuthUser(user_id): AuthUser,
    Path(plan_id): Path<Uuid>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let ctx = OpContext::new(user_id, ActorKind::User);
    svc.delete_plan(plan_id, user_id, &ctx).await?;
    Ok(ApiResponse(serde_json::json!({"deleted": true})))
}
