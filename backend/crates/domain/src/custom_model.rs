use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
pub struct CustomModel {
    pub id: Uuid,
    pub user_id: Uuid,
    pub model_id: String,
    pub display_name: Option<String>,
    pub api_format: String,
    pub base_url: Option<String>,
    pub key_hint: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

/// Sent by the frontend when creating or updating a custom model.
/// `api_key` is `None` on PATCH when the user doesn't change the key.
#[derive(Debug, Deserialize)]
pub struct UpsertCustomModelRequest {
    pub model_id: String,
    pub display_name: Option<String>,
    pub api_format: String,
    pub base_url: Option<String>,
    pub api_key: Option<String>,
}
