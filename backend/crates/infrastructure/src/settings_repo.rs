use async_trait::async_trait;
use chrono::{DateTime, Utc};
use sqlx::postgres::PgRow;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use domain::error::DomainError;
use domain::user_settings::UserSettings;

use application::ports::SettingsRepository;

pub struct PgSettingsRepository {
    pool: PgPool,
}

impl PgSettingsRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

fn map_row(row: &PgRow) -> Result<UserSettings, DomainError> {
    Ok(UserSettings {
        user_id: row.try_get("user_id").map_err(crate::map_db_err)?,
        default_model: row.try_get("default_model").map_err(crate::map_db_err)?,
        ai_memory_enabled: row
            .try_get("ai_memory_enabled")
            .map_err(crate::map_db_err)?,
        updated_at: row
            .try_get::<DateTime<Utc>, _>("updated_at")
            .map_err(crate::map_db_err)?,
    })
}

#[async_trait]
impl SettingsRepository for PgSettingsRepository {
    async fn get(&self, user_id: Uuid) -> Result<Option<UserSettings>, DomainError> {
        let row = sqlx::query("SELECT * FROM user_settings WHERE user_id = $1")
            .bind(user_id)
            .fetch_optional(&self.pool)
            .await
            .map_err(crate::map_db_err)?;

        match row {
            Some(r) => Ok(Some(map_row(&r)?)),
            None => Ok(None),
        }
    }

    async fn upsert(
        &self,
        user_id: Uuid,
        default_model: &str,
        ai_memory_enabled: bool,
    ) -> Result<UserSettings, DomainError> {
        let row = sqlx::query(
            "INSERT INTO user_settings (user_id, default_model, ai_memory_enabled, updated_at) \
             VALUES ($1, $2, $3, NOW()) \
             ON CONFLICT (user_id) DO UPDATE SET \
               default_model = $2, ai_memory_enabled = $3, updated_at = NOW() \
             RETURNING *",
        )
        .bind(user_id)
        .bind(default_model)
        .bind(ai_memory_enabled)
        .fetch_one(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        map_row(&row)
    }
}
