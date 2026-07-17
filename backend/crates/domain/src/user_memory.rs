use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use validator::Validate;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MemoryCategory {
    Preference,
    Fact,
    Experience,
}

impl MemoryCategory {
    pub fn as_str(&self) -> &'static str {
        match self {
            MemoryCategory::Preference => "preference",
            MemoryCategory::Fact => "fact",
            MemoryCategory::Experience => "experience",
        }
    }
    #[allow(clippy::should_implement_trait)]
    pub fn from_str(s: &str) -> Option<Self> {
        match s {
            "preference" => Some(MemoryCategory::Preference),
            "fact" => Some(MemoryCategory::Fact),
            "experience" => Some(MemoryCategory::Experience),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MemorySource {
    UserStated,
    AiExtracted,
    Manual,
}

impl MemorySource {
    pub fn as_str(&self) -> &'static str {
        match self {
            MemorySource::UserStated => "user_stated",
            MemorySource::AiExtracted => "ai_extracted",
            MemorySource::Manual => "manual",
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct TravelProfile {
    pub user_id: Uuid,
    pub budget_level: Option<String>,
    pub travel_pace: Option<String>,
    pub extra: serde_json::Value,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpsertProfileRequest {
    pub budget_level: Option<String>,
    pub travel_pace: Option<String>,
    /// 部分字段 patch：仅合并进 extra 的顶层键，不整体覆盖。
    pub extra: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Memory {
    pub id: Uuid,
    pub user_id: Uuid,
    pub category: String,
    pub content: String,
    pub tags: Vec<String>,
    pub source: String,
    pub confidence: f32,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize, Validate)]
pub struct SaveMemoryRequest {
    pub category: String,
    #[validate(length(min = 1, max = 500))]
    pub content: String,
    #[serde(default)]
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, Validate)]
pub struct UpdateMemoryRequest {
    #[validate(length(min = 1, max = 500))]
    pub content: String,
    #[serde(default)]
    pub tags: Vec<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn category_roundtrips_via_str() {
        assert_eq!(MemoryCategory::Preference.as_str(), "preference");
        assert_eq!(MemoryCategory::from_str("fact"), Some(MemoryCategory::Fact));
        assert_eq!(MemoryCategory::from_str("bogus"), None);
    }
}
