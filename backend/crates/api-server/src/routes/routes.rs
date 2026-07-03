use crate::error::ApiError;
use crate::extractors::AuthUser;
use crate::response::{ApiCreated, ApiResponse};
use application::route_service::RouteService;
use axum::{
    Json,
    extract::{Path, State},
};
use domain::plan_route::CalculateRouteRequest;
use std::sync::Arc;
use uuid::Uuid;

pub async fn calculate_route(
    State(svc): State<Arc<RouteService>>,
    AuthUser(user_id): AuthUser,
    Path(plan_id): Path<Uuid>,
    Json(req): Json<CalculateRouteRequest>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let route = svc.calculate_route(plan_id, user_id, req).await?;
    Ok(ApiCreated(route))
}

pub async fn get_routes(
    State(svc): State<Arc<RouteService>>,
    AuthUser(user_id): AuthUser,
    Path(plan_id): Path<Uuid>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let routes = svc.get_routes(plan_id, user_id).await?;
    Ok(ApiResponse(routes))
}
