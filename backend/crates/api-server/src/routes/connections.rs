use crate::error::ApiError;
use crate::extractors::AuthUser;
use crate::response::{ApiCreated, ApiResponse};
use application::connection_service::ConnectionService;
use axum::{
    Json,
    extract::{Path, State},
};
use domain::plan_connection::{CreateConnectionRequest, UpdateConnectionRequest};
use domain::plan_operation::{ActorKind, OpContext};
use std::sync::Arc;
use uuid::Uuid;

pub async fn add_connection(
    State(svc): State<Arc<ConnectionService>>,
    AuthUser(user_id): AuthUser,
    Path(plan_id): Path<Uuid>,
    Json(req): Json<CreateConnectionRequest>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let ctx = OpContext::new(user_id, ActorKind::User);
    let conn = svc.add_connection(plan_id, user_id, req, &ctx).await?;
    Ok(ApiCreated(conn))
}

pub async fn list_connections(
    State(svc): State<Arc<ConnectionService>>,
    AuthUser(user_id): AuthUser,
    Path(plan_id): Path<Uuid>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let conns = svc.list_connections(plan_id, user_id).await?;
    Ok(ApiResponse(conns))
}

pub async fn update_connection(
    State(svc): State<Arc<ConnectionService>>,
    AuthUser(user_id): AuthUser,
    Path((plan_id, connection_id)): Path<(Uuid, Uuid)>,
    Json(req): Json<UpdateConnectionRequest>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    // REST is a single-writer path with no client-supplied version, so skip the
    // optimistic-lock predicate (None); the repo still bumps resource_version.
    let ctx = OpContext::new(user_id, ActorKind::User);
    let conn = svc
        .update_connection(plan_id, connection_id, user_id, req, None, &ctx)
        .await?;
    Ok(ApiResponse(conn))
}

pub async fn delete_connection(
    State(svc): State<Arc<ConnectionService>>,
    AuthUser(user_id): AuthUser,
    Path((plan_id, connection_id)): Path<(Uuid, Uuid)>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let ctx = OpContext::new(user_id, ActorKind::User);
    svc.delete_connection(plan_id, connection_id, user_id, &ctx)
        .await?;
    Ok(ApiResponse(serde_json::json!({"deleted": true})))
}
