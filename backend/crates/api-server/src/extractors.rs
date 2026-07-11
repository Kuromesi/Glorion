use crate::{activity::ActivityTracker, error::ApiError};
use application::auth_service::AuthService;
use axum::extract::FromRequestParts;
use axum::http::request::Parts;
use domain::error::DomainError;
use std::sync::Arc;
use uuid::Uuid;

pub struct AuthUser(pub Uuid);

impl<S> FromRequestParts<S> for AuthUser
where
    S: Send + Sync,
{
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        let auth_service = parts
            .extensions
            .get::<Arc<AuthService>>()
            .cloned()
            .ok_or(ApiError(DomainError::Internal(
                "auth service not configured".into(),
            )))?;

        let header = parts
            .headers
            .get("authorization")
            .and_then(|v| v.to_str().ok())
            .ok_or(ApiError(DomainError::Unauthorized))?;

        let token = header
            .strip_prefix("Bearer ")
            .ok_or(ApiError(DomainError::Unauthorized))?;

        let user_id = auth_service.verify_token(token)?;
        if let Some(activity) = parts.extensions.get::<Arc<ActivityTracker>>()
            && let Err(error) = activity.touch(user_id).await
        {
            // Presence is best-effort: an activity write must never turn a valid
            // authenticated request into an outage.
            tracing::warn!(%user_id, %error, "failed to update authenticated user activity");
        }
        Ok(AuthUser(user_id))
    }
}

pub struct AdminUser(pub Uuid);

impl<S> FromRequestParts<S> for AdminUser
where
    S: Send + Sync,
{
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        // Reuse AuthUser to verify the JWT, then check the role.
        let AuthUser(user_id) = AuthUser::from_request_parts(parts, state).await?;

        let auth_service = parts
            .extensions
            .get::<Arc<AuthService>>()
            .cloned()
            .ok_or(ApiError(DomainError::Internal(
                "auth service not configured".into(),
            )))?;

        auth_service.require_admin(user_id).await?;
        Ok(AdminUser(user_id))
    }
}
