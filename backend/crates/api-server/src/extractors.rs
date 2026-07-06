use crate::error::ApiError;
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
        Ok(AuthUser(user_id))
    }
}
