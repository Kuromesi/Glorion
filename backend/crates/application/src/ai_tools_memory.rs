use std::sync::Arc;

use domain::user_memory::{MemoryCategory, SaveMemoryRequest, UpsertProfileRequest};
use rig_core::completion::ToolDefinition;
use rig_core::tool::Tool;
use serde::Deserialize;
use uuid::Uuid;

use crate::ai_tools::AiToolError;
use crate::memory_service::MemoryService;

pub struct UpdateProfileTool {
    pub memory_service: Arc<MemoryService>,
    pub user_id: Uuid,
}

#[derive(Debug, Deserialize)]
pub struct UpdateProfileArgs {
    pub budget_level: Option<String>,
    pub travel_pace: Option<String>,
    pub dietary: Option<Vec<String>>,
    pub interests: Option<Vec<String>>,
    pub default_companions: Option<String>,
    pub mobility_notes: Option<String>,
}

impl Tool for UpdateProfileTool {
    const NAME: &'static str = "update_profile";

    type Error = AiToolError;
    type Args = UpdateProfileArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "更新用户稳定的结构化旅行档案（预算、节奏、饮食、兴趣、默认同行人、行动便利需求）。仅在以下情况调用：(1) 当前字段为空时补全；(2) 用户新表述的偏好与现有档案明显不一致时更新；(3) 用户明确要求修改或覆盖时覆盖。情境性、一次性或自由文本事实请用 save_memory，不要写入档案。".to_string(),
            parameters: serde_json::json!({
                "type": "object",
                "properties": {
                    "budget_level": {"type": "string", "enum": ["budget", "moderate", "comfort", "luxury"]},
                    "travel_pace": {"type": "string", "enum": ["relaxed", "balanced", "packed"]},
                    "dietary": {"type": "array", "items": {"type": "string"}},
                    "interests": {"type": "array", "items": {"type": "string"}},
                    "default_companions": {"type": "string"},
                    "mobility_notes": {"type": "string"}
                }
            }),
        }
    }

    async fn call(&self, args: Self::Args) -> Result<Self::Output, Self::Error> {
        let mut extra = serde_json::Map::new();
        if let Some(dietary) = args.dietary {
            extra.insert("dietary".to_string(), serde_json::json!(dietary));
        }
        if let Some(interests) = args.interests {
            extra.insert("interests".to_string(), serde_json::json!(interests));
        }
        if let Some(default_companions) = args.default_companions {
            extra.insert(
                "default_companions".to_string(),
                serde_json::json!(default_companions),
            );
        }
        if let Some(mobility_notes) = args.mobility_notes {
            extra.insert(
                "mobility_notes".to_string(),
                serde_json::json!(mobility_notes),
            );
        }

        let req = UpsertProfileRequest {
            budget_level: args.budget_level,
            travel_pace: args.travel_pace,
            extra: (!extra.is_empty()).then_some(serde_json::Value::Object(extra)),
        };
        self.memory_service
            .upsert_profile(self.user_id, &req)
            .await
            .map_err(|e| AiToolError(e.to_string()))?;
        Ok(serde_json::json!({"status":"updated"}).to_string())
    }
}

pub struct SaveMemoryTool {
    pub memory_service: Arc<MemoryService>,
    pub user_id: Uuid,
}

#[derive(Debug, Deserialize)]
pub struct SaveMemoryArgs {
    pub category: String,
    pub content: String,
    #[serde(default)]
    pub tags: Vec<String>,
}

impl Tool for SaveMemoryTool {
    const NAME: &'static str = "save_memory";

    type Error = AiToolError;
    type Args = SaveMemoryArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "记住关于该用户的长期偏好或事实，供未来规划参考。仅在用户明确表达了值得长期记住的信息时调用。".to_string(),
            parameters: serde_json::json!({
                "type": "object",
                "required": ["category", "content"],
                "properties": {
                    "category": {"type": "string", "enum": ["preference","fact","experience"]},
                    "content": {"type": "string", "description": "一句话，用中文，客观陈述。"},
                    "tags": {"type": "array", "items": {"type": "string"}, "description": "少量关键词，便于日后检索。"}
                }
            }),
        }
    }

    async fn call(&self, args: Self::Args) -> Result<Self::Output, Self::Error> {
        let req = SaveMemoryRequest {
            category: args.category,
            content: args.content,
            tags: args.tags,
        };
        self.memory_service
            .save_memory(self.user_id, &req, "user_stated", 1.0)
            .await
            .map_err(|e| AiToolError(e.to_string()))?;
        Ok(serde_json::json!({"status":"saved"}).to_string())
    }
}

pub struct RecallMemoryTool {
    pub memory_service: Arc<MemoryService>,
    pub user_id: Uuid,
}

#[derive(Debug, Deserialize)]
pub struct RecallMemoryArgs {
    pub query: String,
    #[serde(default)]
    pub categories: Vec<String>,
}

impl Tool for RecallMemoryTool {
    const NAME: &'static str = "recall_memory";

    type Error = AiToolError;
    type Args = RecallMemoryArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "检索关于该用户的历史记忆（偏好/事实/经历）。传入关键词查询。".to_string(),
            parameters: serde_json::json!({
                "type": "object",
                "required": ["query"],
                "properties": {
                    "query": {"type": "string", "description": "关键词，如 '京都 酒店'。"},
                    "categories": {"type": "array", "items": {"type": "string", "enum": ["preference","fact","experience"]}}
                }
            }),
        }
    }

    async fn call(&self, args: Self::Args) -> Result<Self::Output, Self::Error> {
        let cats: Option<Vec<MemoryCategory>> = if args.categories.is_empty() {
            None
        } else {
            Some(
                args.categories
                    .iter()
                    .filter_map(|category| MemoryCategory::from_str(category))
                    .collect(),
            )
        };
        let mems = self
            .memory_service
            .recall(self.user_id, &args.query, cats, 5)
            .await
            .map_err(|e| AiToolError(e.to_string()))?;
        let items: Vec<serde_json::Value> = mems
            .iter()
            .map(|memory| {
                serde_json::json!({
                    "content": memory.content,
                    "category": memory.category,
                    "tags": memory.tags,
                })
            })
            .collect();
        Ok(serde_json::json!({"memories": items}).to_string())
    }
}
