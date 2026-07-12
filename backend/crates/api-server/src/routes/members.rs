use crate::collab::room::RoomManager;
use crate::error::ApiError;
use crate::extractors::AuthUser;
use crate::response::{ApiCreated, ApiResponse};
use application::member_service::MemberService;
use axum::{
    Json,
    extract::{Path, State},
};
use domain::plan_member::{InviteMemberRequest, MemberRole, MemberStatus, UpdateMemberRequest};
use std::sync::Arc;
use uuid::Uuid;

pub struct MemberRouteState {
    pub service: Arc<MemberService>,
    pub room_manager: Arc<RoomManager>,
}

pub async fn invite_member(
    State(state): State<Arc<MemberRouteState>>,
    AuthUser(user_id): AuthUser,
    Path(plan_id): Path<Uuid>,
    Json(req): Json<InviteMemberRequest>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let member = state.service.invite_member(plan_id, user_id, req).await?;
    Ok(ApiCreated(member))
}

pub async fn list_members(
    State(state): State<Arc<MemberRouteState>>,
    AuthUser(user_id): AuthUser,
    Path(plan_id): Path<Uuid>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let members = state.service.list_members(plan_id, user_id).await?;
    Ok(ApiResponse(members))
}

pub async fn list_collaborators(
    State(state): State<Arc<MemberRouteState>>,
    AuthUser(user_id): AuthUser,
    Path(plan_id): Path<Uuid>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let collaborators = state.service.list_collaborators(plan_id, user_id).await?;
    Ok(ApiResponse(collaborators))
}

pub async fn update_member(
    State(state): State<Arc<MemberRouteState>>,
    AuthUser(user_id): AuthUser,
    Path((plan_id, member_id)): Path<(Uuid, Uuid)>,
    Json(req): Json<UpdateMemberRequest>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    // plan_id is in the path for URL structure but member_id identifies the member
    let _ = plan_id;
    let member = state.service.update_member(member_id, user_id, req).await?;
    if member.status != MemberStatus::Accepted || member.role != MemberRole::Editor {
        state
            .room_manager
            .evict_user(member.plan_id, member.user_id)
            .await;
    }
    Ok(ApiResponse(member))
}

pub async fn remove_member(
    State(state): State<Arc<MemberRouteState>>,
    AuthUser(user_id): AuthUser,
    Path((plan_id, member_id)): Path<(Uuid, Uuid)>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let removed_user_id = state
        .service
        .remove_member(plan_id, member_id, user_id)
        .await?;
    state
        .room_manager
        .evict_user(plan_id, removed_user_id)
        .await;
    Ok(ApiResponse(serde_json::json!({"deleted": true})))
}
