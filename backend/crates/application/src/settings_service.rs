use std::sync::Arc;

use uuid::Uuid;
use validator::Validate;

use domain::error::DomainError;
use domain::user_settings::{AvailableModel, UpdateSettingsRequest, UserSettings};

use crate::custom_model_service::CustomModelService;
use crate::ports::SettingsRepository;

pub struct SettingsService {
    settings_repo: Arc<dyn SettingsRepository>,
    available_models: Vec<AvailableModel>,
    platform_default_model: String,
    custom_model_service: Arc<CustomModelService>,
}

impl SettingsService {
    pub fn new(
        settings_repo: Arc<dyn SettingsRepository>,
        available_models: Vec<AvailableModel>,
        platform_default_model: String,
        custom_model_service: Arc<CustomModelService>,
    ) -> Self {
        Self {
            settings_repo,
            available_models,
            platform_default_model,
            custom_model_service,
        }
    }

    pub async fn list_models(&self, user_id: Uuid) -> Vec<AvailableModel> {
        let mut models: Vec<AvailableModel> = self
            .available_models
            .iter()
            .map(|m| AvailableModel {
                is_default: m.id == self.platform_default_model,
                ..m.clone()
            })
            .collect();

        if let Ok(custom_models) = self.custom_model_service.list(user_id).await {
            for cm in custom_models {
                let display_name = cm.display_name.unwrap_or_else(|| cm.model_id.clone());
                models.push(AvailableModel {
                    id: cm.model_id,
                    name: display_name,
                    provider: cm.api_format,
                    description: String::new(),
                    tags: vec!["custom".to_string()],
                    is_default: false,
                    is_custom: true,
                });
            }
        }

        models
    }

    pub async fn is_valid_model(&self, model_id: &str, user_id: Uuid) -> bool {
        // Check platform models first (fast path)
        if self.available_models.iter().any(|m| m.id == model_id) {
            return true;
        }
        // Then check custom models
        if let Ok(custom_models) = self.custom_model_service.list(user_id).await {
            return custom_models.iter().any(|cm| cm.model_id == model_id);
        }
        false
    }

    pub async fn get_settings(&self, user_id: Uuid) -> Result<UserSettings, DomainError> {
        match self.settings_repo.get(user_id).await? {
            Some(s) => Ok(s),
            None => Ok(UserSettings {
                user_id,
                default_model: self.platform_default_model.clone(),
                ai_memory_enabled: true,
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

        if !self.is_valid_model(&req.default_model, user_id).await {
            return Err(DomainError::Validation(format!(
                "unknown model: {}",
                req.default_model
            )));
        }

        let existing_value = self
            .settings_repo
            .get(user_id)
            .await?
            .map(|s| s.ai_memory_enabled)
            .unwrap_or(true);
        let memory_enabled = req.ai_memory_enabled.unwrap_or(existing_value);
        self.settings_repo
            .upsert(user_id, &req.default_model, memory_enabled)
            .await
    }
}
