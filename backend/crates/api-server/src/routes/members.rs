use crate::error::ApiError;
use crate::extractors::AuthUser;
use crate::response::{ApiCreated, ApiResponse};
use application::member_service::MemberService;
use axum::{
    Json,
    extract::{Path, State},
};
use domain::plan_member::{InviteMemberRequest, UpdateMemberRequest};
use std::sync::Arc;
use uuid::Uuid;

pub async fn invite_member(
    State(svc): State<Arc<MemberService>>,
    AuthUser(user_id): AuthUser,
    Path(plan_id): Path<Uuid>,
    Json(req): Json<InviteMemberRequest>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let member = svc.invite_member(plan_id, user_id, req).await?;
    Ok(ApiCreated(member))
}

pub async fn list_members(
    State(svc): State<Arc<MemberService>>,
    AuthUser(user_id): AuthUser,
    Path(plan_id): Path<Uuid>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let members = svc.list_members(plan_id, user_id).await?;
    Ok(ApiResponse(members))
}

pub async fn update_member(
    State(svc): State<Arc<MemberService>>,
    AuthUser(user_id): AuthUser,
    Path((plan_id, member_id)): Path<(Uuid, Uuid)>,
    Json(req): Json<UpdateMemberRequest>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    // plan_id is in the path for URL structure but member_id identifies the member
    let _ = plan_id;
    let member = svc.update_member(member_id, user_id, req).await?;
    Ok(ApiResponse(member))
}

pub async fn remove_member(
    State(svc): State<Arc<MemberService>>,
    AuthUser(user_id): AuthUser,
    Path((plan_id, member_id)): Path<(Uuid, Uuid)>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    svc.remove_member(plan_id, member_id, user_id).await?;
    Ok(ApiResponse(serde_json::json!({"deleted": true})))
}
