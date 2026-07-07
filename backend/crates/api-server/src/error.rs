use axum::{Json, http::StatusCode, response::IntoResponse};
use domain::error::DomainError;
use serde_json::json;

pub struct ApiError(pub DomainError);

impl From<DomainError> for ApiError {
    fn from(e: DomainError) -> Self {
        Self(e)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> axum::response::Response {
        // Internal errors carry implementation detail (sqlx / upstream text) that must
        // not reach clients. Log the real cause and return an opaque message instead.
        let (status, code, message) = match &self.0 {
            DomainError::NotFound(_) => (StatusCode::NOT_FOUND, "NOT_FOUND", self.0.to_string()),
            DomainError::Unauthorized => {
                (StatusCode::UNAUTHORIZED, "UNAUTHORIZED", self.0.to_string())
            }
            DomainError::Forbidden(_) => (StatusCode::FORBIDDEN, "FORBIDDEN", self.0.to_string()),
            DomainError::Conflict(_) => (StatusCode::CONFLICT, "CONFLICT", self.0.to_string()),
            DomainError::Validation(_) => (
                StatusCode::UNPROCESSABLE_ENTITY,
                "VALIDATION_ERROR",
                self.0.to_string(),
            ),
            DomainError::VersionConflict => (
                StatusCode::CONFLICT,
                "PLAN_VERSION_CONFLICT",
                self.0.to_string(),
            ),
            DomainError::RateLimited(_) => (
                StatusCode::TOO_MANY_REQUESTS,
                "RATE_LIMITED",
                self.0.to_string(),
            ),
            DomainError::Internal(detail) => {
                tracing::error!(error = %detail, "internal error");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "INTERNAL_ERROR",
                    "internal server error".to_string(),
                )
            }
        };

        let body = json!({
            "success": false,
            "data": null,
            "error": {
                "code": code,
                "message": message
            },
            "pagination": null
        });

        (status, Json(body)).into_response()
    }
}
