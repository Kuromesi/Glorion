use domain::error::DomainError;
use std::time::Duration;

/// Timeout applied to all outbound HTTP calls to third-party providers, so a hung
/// upstream can never pin a request task indefinitely.
pub const HTTP_TIMEOUT: Duration = Duration::from_secs(10);

/// Shared reqwest client with a request timeout.
pub fn http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(HTTP_TIMEOUT)
        .build()
        .expect("failed to build reqwest client")
}

/// Map a sqlx error to a `DomainError`.
///
/// Unique-constraint violations (SQLSTATE 23505) become `Conflict` so callers can
/// tell "already exists" apart from a genuine failure; everything else is
/// `Internal` (whose detail is logged, not returned to clients).
pub fn map_db_err(e: sqlx::Error) -> DomainError {
    if let sqlx::Error::Database(db) = &e
        && db.code().as_deref() == Some("23505")
    {
        return DomainError::Conflict("resource already exists".into());
    }
    DomainError::Internal(e.to_string())
}

pub mod admin_repo;
pub mod ai_usage_repo;
pub mod amap_provider;
pub mod app_log_buffer;
pub mod audit_log_repo;
pub mod bailian_provider;
pub mod comment_repo;
pub mod connection_repo;
pub mod conversation_repo;
pub mod crypto;
pub mod custom_model_repo;
pub mod db;
pub mod friend_repo;
pub mod member_repo;
pub mod memory_repo;
pub mod memory_search;
pub mod message_repo;
pub mod op_log;
pub mod open_meteo_provider;
pub mod openweathermap_provider;
pub mod operation_log_repo;
pub mod plan_repo;
pub mod point_repo;
pub mod rating_repo;
pub mod route_repo;
pub mod settings_repo;
pub mod system_settings_repo;
pub mod tavily_provider;
pub mod travel_profile_repo;
pub mod undo_tx_repo;
pub mod user_repo;
pub mod weather_support;
