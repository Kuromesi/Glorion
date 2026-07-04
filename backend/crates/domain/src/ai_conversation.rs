use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
pub struct AiConversation {
    pub id: Uuid,
    pub user_id: Uuid,
    pub plan_id: Option<Uuid>,
    pub conv_type: String,
    pub title: Option<String>,
    pub status: String,
    pub model: String,
    pub summary: Option<String>,
    pub message_count: i32,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize)]
pub struct AiMessage {
    pub id: Uuid,
    pub conversation_id: Uuid,
    pub role: String,
    pub content: String,
    pub tool_calls: Option<serde_json::Value>,
    pub tool_results: Option<serde_json::Value>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PendingAiPoint {
    pub day_index: i32,
    pub name: String,
    pub address: Option<String>,
    pub amap_poi_id: Option<String>,
    pub city: Option<String>,
    pub longitude: f64,
    pub latitude: f64,
    pub stay_minutes: Option<i32>,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AiPlanOption {
    pub id: String,
    pub title: String,
    pub summary: Option<String>,
    pub points: Vec<PendingAiPoint>,
}

#[derive(Debug, Clone, Serialize)]
pub struct AiAssistantResponse {
    pub content: String,
    pub pending_points: Vec<PendingAiPoint>,
}

#[derive(Debug, Deserialize)]
pub struct CreateConversationRequest {
    pub conv_type: String,
    pub plan_id: Option<Uuid>,
    pub model: String,
}

#[derive(Debug, Deserialize)]
pub struct SendMessageRequest {
    pub content: String,
    pub model_override: Option<String>,
}
