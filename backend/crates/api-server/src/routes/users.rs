use std::sync::Arc;

use axum::extract::{Path, State};
use uuid::Uuid;

use application::profile_service::ProfileService;

use crate::error::ApiError;
use crate::extractors::AuthUser;
use crate::response::ApiResponse;

pub async fn get_user_profile(
    State(svc): State<Arc<ProfileService>>,
    AuthUser(viewer): AuthUser,
    Path(target): Path<Uuid>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    Ok(ApiResponse(svc.get_profile(viewer, target).await?))
}

pub async fn list_user_plans(
    State(svc): State<Arc<ProfileService>>,
    AuthUser(viewer): AuthUser,
    Path(target): Path<Uuid>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    Ok(ApiResponse(svc.list_visible_plans(viewer, target).await?))
}
