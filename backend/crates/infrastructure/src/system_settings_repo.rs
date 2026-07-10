use async_trait::async_trait;
use sqlx::{PgPool, Row};

use application::ports::SystemSettingsRepository;
use domain::error::DomainError;

pub struct PgSystemSettingsRepository {
    pool: PgPool,
}

impl PgSystemSettingsRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl SystemSettingsRepository for PgSystemSettingsRepository {
    async fn get_bool(&self, key: &str, default: bool) -> Result<bool, DomainError> {
        let row = sqlx::query("SELECT value FROM system_settings WHERE key = $1")
            .bind(key)
            .fetch_optional(&self.pool)
            .await
            .map_err(crate::map_db_err)?;
        match row {
            Some(r) => {
                let value: String = r.try_get("value").map_err(crate::map_db_err)?;
                Ok(value == "true")
            }
            None => Ok(default),
        }
    }

    async fn set_bool(&self, key: &str, value: bool) -> Result<(), DomainError> {
        let v = if value { "true" } else { "false" };
        sqlx::query(
            "INSERT INTO system_settings (key, value, updated_at) VALUES ($1, $2, NOW()) \
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()",
        )
        .bind(key)
        .bind(v)
        .execute(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        Ok(())
    }
}
