use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use validator::Validate;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlanConnection {
    pub id: Uuid,
    pub plan_id: Uuid,
    pub from_point_id: Uuid,
    pub to_point_id: Uuid,
    pub mode: String,
    pub resource_version: i32,
    pub created_by: Uuid,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub deleted_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Validate, Deserialize)]
pub struct CreateConnectionRequest {
    pub from_point_id: Uuid,
    pub to_point_id: Uuid,
    #[validate(custom(function = "validate_mode"))]
    pub mode: Option<String>,
}

#[derive(Debug, Validate, Deserialize)]
pub struct UpdateConnectionRequest {
    #[validate(custom(function = "validate_mode"))]
    pub mode: String,
}

fn validate_mode(mode: &str) -> Result<(), validator::ValidationError> {
    match mode {
        "walking" | "driving" | "transit" | "bicycling" => Ok(()),
        _ => Err(validator::ValidationError::new("invalid_mode")),
    }
}
