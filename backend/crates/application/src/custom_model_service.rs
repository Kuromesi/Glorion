use std::sync::Arc;
use uuid::Uuid;

use domain::custom_model::{CustomModel, UpsertCustomModelRequest};
use domain::error::DomainError;

use crate::ports::CustomModelRepository;

pub struct CustomModelService {
    repo: Arc<dyn CustomModelRepository>,
    encryption_key: [u8; 32],
}

impl CustomModelService {
    pub fn new(repo: Arc<dyn CustomModelRepository>, encryption_key: [u8; 32]) -> Self {
        Self {
            repo,
            encryption_key,
        }
    }

    pub async fn list(&self, user_id: Uuid) -> Result<Vec<CustomModel>, DomainError> {
        self.repo.list_by_user(user_id).await
    }

    pub async fn get(&self, id: Uuid, user_id: Uuid) -> Result<CustomModel, DomainError> {
        self.repo
            .find_by_id(id, user_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("custom model not found".into()))
    }

    pub async fn create(
        &self,
        user_id: Uuid,
        req: UpsertCustomModelRequest,
    ) -> Result<CustomModel, DomainError> {
        Self::validate_format(&req.api_format)?;
        let api_key = req
            .api_key
            .ok_or_else(|| DomainError::Validation("api_key is required".into()))?;
        if let Some(url) = req.base_url.as_deref() {
            domain::net_guard::validate_public_https_url(url)?;
        }
        self.validate_api_key(&req.api_format, req.base_url.as_deref(), &api_key)
            .await?;
        let encrypted = domain::crypto::encrypt(api_key.as_bytes(), &self.encryption_key)?;
        let hint = Self::build_key_hint(&api_key);
        self.repo
            .create(
                user_id,
                &req.model_id,
                req.display_name.as_deref(),
                &req.api_format,
                req.base_url.as_deref(),
                &encrypted,
                &hint,
            )
            .await
    }

    pub async fn update(
        &self,
        id: Uuid,
        user_id: Uuid,
        req: UpsertCustomModelRequest,
    ) -> Result<CustomModel, DomainError> {
        Self::validate_format(&req.api_format)?;
        let enc_owned;
        let (encrypted, hint) = if let Some(ref key) = req.api_key {
            if let Some(url) = req.base_url.as_deref() {
                domain::net_guard::validate_public_https_url(url)?;
            }
            self.validate_api_key(&req.api_format, req.base_url.as_deref(), key)
                .await?;
            enc_owned = domain::crypto::encrypt(key.as_bytes(), &self.encryption_key)?;
            (Some(enc_owned.as_slice()), Some(Self::build_key_hint(key)))
        } else {
            (None, None)
        };
        self.repo
            .update(
                id,
                user_id,
                Some(&req.model_id),
                Some(req.display_name.as_deref()),
                Some(&req.api_format),
                Some(req.base_url.as_deref()),
                encrypted,
                hint.as_deref(),
            )
            .await
    }

    pub async fn delete(&self, id: Uuid, user_id: Uuid) -> Result<(), DomainError> {
        self.repo.delete(id, user_id).await
    }

    /// Decrypt a stored key back to plaintext. Used by AiService at request time.
    pub async fn decrypt_key(&self, id: Uuid, user_id: Uuid) -> Result<String, DomainError> {
        let blob = self
            .repo
            .find_encrypted_key(id, user_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("custom model not found".into()))?;
        let bytes = domain::crypto::decrypt(&blob, &self.encryption_key)?;
        String::from_utf8(bytes)
            .map_err(|e| DomainError::Internal(format!("key is not valid utf8: {e}")))
    }

    fn validate_format(format: &str) -> Result<(), DomainError> {
        match format {
            "openai" | "anthropic" => Ok(()),
            _ => Err(DomainError::Validation(
                "api_format must be 'openai' or 'anthropic'".into(),
            )),
        }
    }

    /// Send a minimal completion request to verify the key works.
    async fn validate_api_key(
        &self,
        api_format: &str,
        base_url: Option<&str>,
        api_key: &str,
    ) -> Result<(), DomainError> {
        if let Some(url) = base_url {
            domain::net_guard::validate_public_https_url(url)?;
        }
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(std::time::Duration::from_secs(15))
            .build()
            .map_err(|e| DomainError::Internal(format!("build http client: {e}")))?;

        match api_format {
            "openai" => {
                let url = format!(
                    "{}/chat/completions",
                    base_url.unwrap_or("https://api.openai.com/v1")
                );
                let resp = client
                    .post(&url)
                    .header("Authorization", format!("Bearer {api_key}"))
                    .header("Content-Type", "application/json")
                    .json(&serde_json::json!({
                        "model": "gpt-3.5-turbo",
                        "messages": [{"role": "user", "content": "hi"}],
                        "max_tokens": 1
                    }))
                    .send()
                    .await
                    .map_err(|e| {
                        DomainError::Validation(format!("API key validation failed: {e}"))
                    })?;
                if !resp.status().is_success() {
                    let status = resp.status().as_u16();
                    let body = resp.text().await.unwrap_or_default();
                    return Err(DomainError::Validation(format!(
                        "API key rejected (HTTP {status}): {body}"
                    )));
                }
            }
            "anthropic" => {
                let url = format!(
                    "{}/v1/messages",
                    base_url.unwrap_or("https://api.anthropic.com")
                );
                let resp = client
                    .post(&url)
                    .header("x-api-key", api_key)
                    .header("anthropic-version", "2023-06-01")
                    .header("Content-Type", "application/json")
                    .json(&serde_json::json!({
                        "model": "claude-3-haiku-20240307",
                        "messages": [{"role": "user", "content": "hi"}],
                        "max_tokens": 1
                    }))
                    .send()
                    .await
                    .map_err(|e| {
                        DomainError::Validation(format!("API key validation failed: {e}"))
                    })?;
                if !resp.status().is_success() {
                    let status = resp.status().as_u16();
                    let body = resp.text().await.unwrap_or_default();
                    return Err(DomainError::Validation(format!(
                        "API key rejected (HTTP {status}): {body}"
                    )));
                }
            }
            _ => unreachable!(),
        }
        Ok(())
    }

    fn build_key_hint(key: &str) -> String {
        if key.len() <= 7 {
            return key.to_string();
        }
        format!("{}...{}", &key[..3], &key[key.len() - 4..])
    }
}
