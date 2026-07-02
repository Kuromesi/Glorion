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
        available_models: Vec<AvailableModel>,
        platform_default_model: String,
    ) -> Self {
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
