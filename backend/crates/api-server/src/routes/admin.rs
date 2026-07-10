use std::sync::Arc;

use axum::Json;
use axum::extract::{Path, Query, State};
use serde::Deserialize;
use uuid::Uuid;

use application::admin_service::AdminService;

use crate::error::ApiError;
use crate::extractors::AdminUser;
use crate::response::ApiResponse;

#[derive(Debug, Deserialize)]
pub struct ListUsersQuery {
    pub search: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateUserRequest {
    pub role: Option<String>,
    pub status: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateSettingsRequest {
    pub registration_enabled: Option<bool>,
    pub require_approval: Option<bool>,
}

pub async fn stats(
    State(service): State<Arc<AdminService>>,
    _admin: AdminUser,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    let s = service.stats().await?;
    Ok(ApiResponse(serde_json::json!({
        "total_users": s.total_users,
        "new_users_this_week": s.new_users_this_week,
        "total_plans": s.total_plans,
        "public_plans": s.public_plans,
        "ai_calls_today": s.ai_calls_today,
        "custom_models": s.custom_models,
    })))
}

pub async fn list_users(
    State(service): State<Arc<AdminService>>,
    _admin: AdminUser,
    Query(q): Query<ListUsersQuery>,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    let (users, total) = service
        .list_users(q.search, q.limit.unwrap_or(20), q.offset.unwrap_or(0))
        .await?;
    Ok(ApiResponse(
        serde_json::json!({ "users": users, "total": total }),
    ))
}

pub async fn update_user(
    State(service): State<Arc<AdminService>>,
    _admin: AdminUser,
    Path(id): Path<Uuid>,
    Json(req): Json<UpdateUserRequest>,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    let user = service.update_user(id, req.role, req.status).await?;
    Ok(ApiResponse(serde_json::json!(user)))
}

pub async fn get_settings(
    State(service): State<Arc<AdminService>>,
    _admin: AdminUser,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    let settings = service.get_settings().await?;
    Ok(ApiResponse(serde_json::json!(settings)))
}

pub async fn update_settings(
    State(service): State<Arc<AdminService>>,
    _admin: AdminUser,
    Json(req): Json<UpdateSettingsRequest>,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    if let Some(enabled) = req.registration_enabled {
        service.set_registration(enabled).await?;
    }
    if let Some(approval) = req.require_approval {
        service.set_require_approval(approval).await?;
    }
    let settings = service.get_settings().await?;
    Ok(ApiResponse(serde_json::json!(settings)))
}

pub async fn approve_user(
    State(service): State<Arc<AdminService>>,
    _admin: AdminUser,
    Path(id): Path<Uuid>,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    let user = service.approve_user(id).await?;
    Ok(ApiResponse(serde_json::json!(user)))
}

pub async fn reject_user(
    State(service): State<Arc<AdminService>>,
    _admin: AdminUser,
    Path(id): Path<Uuid>,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    let user = service.reject_user(id).await?;
    Ok(ApiResponse(serde_json::json!(user)))
}

// ── Logs ──

#[derive(Debug, Deserialize)]
pub struct AuditLogsQuery {
    pub search: Option<String>,
    pub action: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct AppLogsQuery {
    pub level: Option<String>,
    pub search: Option<String>,
    pub limit: Option<usize>,
}

pub async fn list_audit_logs(
    State(service): State<Arc<AdminService>>,
    _admin: AdminUser,
    Query(q): Query<AuditLogsQuery>,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    let (entries, total) = service
        .list_audit_logs(
            q.search,
            q.action,
            q.limit.unwrap_or(30),
            q.offset.unwrap_or(0),
        )
        .await?;
    Ok(ApiResponse(
        serde_json::json!({ "entries": entries, "total": total }),
    ))
}

pub async fn list_app_logs(
    State(service): State<Arc<AdminService>>,
    _admin: AdminUser,
    Query(q): Query<AppLogsQuery>,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    let (entries, stats) = service.list_app_logs(q.level, q.search, q.limit.unwrap_or(200));
    Ok(ApiResponse(serde_json::json!({
        "entries": entries,
        "total": entries.len(),
        "stats": stats,
    })))
}

pub async fn flush_app_logs(
    State(service): State<Arc<AdminService>>,
    _admin: AdminUser,
) -> Result<ApiResponse<serde_json::Value>, ApiError> {
    service.flush_app_logs();
    Ok(ApiResponse(
        serde_json::json!({ "message": "logs flushed" }),
    ))
}
