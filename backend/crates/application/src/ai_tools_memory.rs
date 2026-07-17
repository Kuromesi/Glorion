use std::sync::Arc;

use domain::user_memory::{MemoryCategory, SaveMemoryRequest};
use rig_core::completion::ToolDefinition;
use rig_core::tool::Tool;
use serde::Deserialize;
use uuid::Uuid;

use crate::ai_tools::AiToolError;
use crate::memory_service::MemoryService;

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
