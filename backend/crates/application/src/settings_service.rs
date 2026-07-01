use std::sync::Arc;

use uuid::Uuid;
use validator::Validate;

use domain::error::DomainError;
use domain::user_settings::{AvailableModel, UpdateSettingsRequest, UserSettings};

use crate::ports::SettingsRepository;

pub struct SettingsService {
    settings_repo: Arc<dyn SettingsRepository>,
    available_models: Vec<AvailableModel>,
    platform_default_model: String,
}

impl SettingsService {
    pub fn new(
        settings_repo: Arc<dyn SettingsRepository>,
        platform_default_model: String,
    ) -> Self {
        let available_models = vec![
            AvailableModel {
                id: "claude-sonnet-4".into(),
                name: "Claude Sonnet".into(),
                provider: "Anthropic".into(),
                icon: "\u{1f9ed}".into(),
                description: "细致周全的规划者。擅长理解复杂意图，生成结构清晰的行程。".into(),
                tags: vec!["推荐".into(), "深度规划".into(), "多日行程".into()],
                is_default: false,
            },
            AvailableModel {
                id: "gpt-4o".into(),
                name: "GPT-4o".into(),
                provider: "OpenAI".into(),
                icon: "\u{26a1}".into(),
                description: "反应敏捷的快手。响应快，适合简短问答和快速调整。".into(),
                tags: vec!["快速响应".into(), "轻量调整".into()],
                is_default: false,
            },
            AvailableModel {
                id: "deepseek-v3".into(),
                name: "DeepSeek V3".into(),
                provider: "DeepSeek".into(),
                icon: "\u{1f50d}".into(),
                description: "性价比之选。中文理解力强，适合国内目的地规划。".into(),
                tags: vec!["中文优化".into(), "国内游".into()],
                is_default: false,
            },
        ];

        Self {
            settings_repo,
            available_models,
            platform_default_model,
        }
    }

    pub fn list_models(&self) -> Vec<AvailableModel> {
        self.available_models
            .iter()
            .map(|m| AvailableModel {
                is_default: m.id == self.platform_default_model,
                ..m.clone()
            })
            .collect()
    }

    pub fn is_valid_model(&self, model_id: &str) -> bool {
        self.available_models.iter().any(|m| m.id == model_id)
    }

    pub async fn get_settings(&self, user_id: Uuid) -> Result<UserSettings, DomainError> {
        match self.settings_repo.get(user_id).await? {
            Some(s) => Ok(s),
            None => Ok(UserSettings {
                user_id,
                default_model: self.platform_default_model.clone(),
                updated_at: chrono::Utc::now(),
            }),
        }
    }

    pub async fn update_settings(
        &self,
        user_id: Uuid,
        req: UpdateSettingsRequest,
    ) -> Result<UserSettings, DomainError> {
        req.validate()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        if !self.is_valid_model(&req.default_model) {
            return Err(DomainError::Validation(format!(
                "unknown model: {}",
                req.default_model
            )));
        }

        self.settings_repo
            .upsert(user_id, &req.default_model)
            .await
    }
}
