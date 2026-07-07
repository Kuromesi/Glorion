use async_trait::async_trait;
use chrono::{DateTime, Utc};
use sqlx::postgres::PgRow;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use application::ports::CustomModelRepository;
use domain::custom_model::CustomModel;
use domain::error::DomainError;

pub struct PgCustomModelRepository {
    pool: PgPool,
}

impl PgCustomModelRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

fn map_row(row: &PgRow) -> Result<CustomModel, DomainError> {
    Ok(CustomModel {
        id: row.try_get("id").map_err(crate::map_db_err)?,
        user_id: row.try_get("user_id").map_err(crate::map_db_err)?,
        model_id: row.try_get("model_id").map_err(crate::map_db_err)?,
        display_name: row.try_get("display_name").map_err(crate::map_db_err)?,
        api_format: row.try_get("api_format").map_err(crate::map_db_err)?,
        base_url: row.try_get("base_url").map_err(crate::map_db_err)?,
        key_hint: row.try_get("key_hint").map_err(crate::map_db_err)?,
        created_at: row
            .try_get::<DateTime<Utc>, _>("created_at")
            .map_err(crate::map_db_err)?,
        updated_at: row
            .try_get::<DateTime<Utc>, _>("updated_at")
            .map_err(crate::map_db_err)?,
    })
}

#[async_trait]
#[allow(clippy::too_many_arguments)]
impl CustomModelRepository for PgCustomModelRepository {
    async fn list_by_user(&self, user_id: Uuid) -> Result<Vec<CustomModel>, DomainError> {
        let rows =
            sqlx::query("SELECT * FROM custom_models WHERE user_id = $1 ORDER BY created_at")
                .bind(user_id)
                .fetch_all(&self.pool)
                .await
                .map_err(crate::map_db_err)?;
        rows.iter().map(map_row).collect()
    }

    async fn find_by_id(
        &self,
        id: Uuid,
        user_id: Uuid,
    ) -> Result<Option<CustomModel>, DomainError> {
        let row = sqlx::query("SELECT * FROM custom_models WHERE id = $1 AND user_id = $2")
            .bind(id)
            .bind(user_id)
            .fetch_optional(&self.pool)
            .await
            .map_err(crate::map_db_err)?;
        row.as_ref().map(map_row).transpose()
    }

    async fn create(
        &self,
        user_id: Uuid,
        model_id: &str,
        display_name: Option<&str>,
        api_format: &str,
        base_url: Option<&str>,
        encrypted_key: &[u8],
        key_hint: &str,
    ) -> Result<CustomModel, DomainError> {
        let row = sqlx::query(
            "INSERT INTO custom_models (user_id, model_id, display_name, api_format, base_url, api_key, key_hint)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             RETURNING *",
        )
        .bind(user_id)
        .bind(model_id)
        .bind(display_name)
        .bind(api_format)
        .bind(base_url)
        .bind(encrypted_key)
        .bind(key_hint)
        .fetch_one(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        map_row(&row)
    }

    async fn update(
        &self,
        id: Uuid,
        user_id: Uuid,
        model_id: Option<&str>,
        display_name: Option<Option<&str>>,
        api_format: Option<&str>,
        base_url: Option<Option<&str>>,
        encrypted_key: Option<&[u8]>,
        key_hint: Option<&str>,
    ) -> Result<CustomModel, DomainError> {
        let row = sqlx::query(
            "UPDATE custom_models SET
                model_id = COALESCE($3, model_id),
                display_name = COALESCE($4, display_name),
                api_format = COALESCE($5, api_format),
                base_url = COALESCE($6, base_url),
                api_key = COALESCE($7, api_key),
                key_hint = COALESCE($8, key_hint),
                updated_at = NOW()
             WHERE id = $1 AND user_id = $2
             RETURNING *",
        )
        .bind(id)
        .bind(user_id)
        .bind(model_id)
        .bind(display_name.flatten())
        .bind(api_format)
        .bind(base_url.flatten())
        .bind(encrypted_key)
        .bind(key_hint)
        .fetch_one(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        map_row(&row)
    }

    async fn delete(&self, id: Uuid, user_id: Uuid) -> Result<(), DomainError> {
        sqlx::query("DELETE FROM custom_models WHERE id = $1 AND user_id = $2")
            .bind(id)
            .bind(user_id)
            .execute(&self.pool)
            .await
            .map_err(crate::map_db_err)?;
        Ok(())
    }

    async fn find_encrypted_key(
        &self,
        id: Uuid,
        user_id: Uuid,
    ) -> Result<Option<Vec<u8>>, DomainError> {
        let row = sqlx::query("SELECT api_key FROM custom_models WHERE id = $1 AND user_id = $2")
            .bind(id)
            .bind(user_id)
            .fetch_optional(&self.pool)
            .await
            .map_err(crate::map_db_err)?;
        Ok(row.map(|r| r.try_get::<Vec<u8>, _>("api_key").unwrap_or_default()))
    }
}
