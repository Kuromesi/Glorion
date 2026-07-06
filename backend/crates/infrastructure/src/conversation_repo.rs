use async_trait::async_trait;
use chrono::{DateTime, Utc};
use sqlx::postgres::PgRow;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use domain::ai_conversation::AiConversation;
use domain::error::DomainError;

use application::ports::ConversationRepository;

pub struct PgConversationRepository {
    pool: PgPool,
}

impl PgConversationRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

fn map_conversation(row: &PgRow) -> Result<AiConversation, DomainError> {
    Ok(AiConversation {
        id: row.try_get("id").map_err(crate::map_db_err)?,
        user_id: row.try_get("user_id").map_err(crate::map_db_err)?,
        plan_id: row
            .try_get::<Option<Uuid>, _>("plan_id")
            .map_err(crate::map_db_err)?,
        conv_type: row.try_get("conv_type").map_err(crate::map_db_err)?,
        title: row
            .try_get::<Option<String>, _>("title")
            .map_err(crate::map_db_err)?,
        status: row.try_get("status").map_err(crate::map_db_err)?,
        model: row.try_get("model").map_err(crate::map_db_err)?,
        summary: row
            .try_get::<Option<String>, _>("summary")
            .map_err(crate::map_db_err)?,
        message_count: row.try_get("message_count").map_err(crate::map_db_err)?,
        created_at: row
            .try_get::<DateTime<Utc>, _>("created_at")
            .map_err(crate::map_db_err)?,
        updated_at: row
            .try_get::<DateTime<Utc>, _>("updated_at")
            .map_err(crate::map_db_err)?,
    })
}

#[async_trait]
impl ConversationRepository for PgConversationRepository {
    async fn create(
        &self,
        user_id: Uuid,
        plan_id: Option<Uuid>,
        conv_type: &str,
        model: &str,
    ) -> Result<AiConversation, DomainError> {
        let row = if plan_id.is_some() {
            sqlx::query(
                "INSERT INTO ai_conversations (user_id, plan_id, conv_type, model) \
                 VALUES ($1, $2, $3, $4) \
                 ON CONFLICT (user_id, plan_id, conv_type) WHERE plan_id IS NOT NULL \
                 DO UPDATE SET updated_at = ai_conversations.updated_at \
                 RETURNING *",
            )
            .bind(user_id)
            .bind(plan_id)
            .bind(conv_type)
            .bind(model)
            .fetch_one(&self.pool)
            .await
            .map_err(crate::map_db_err)?
        } else {
            sqlx::query(
                "INSERT INTO ai_conversations (user_id, plan_id, conv_type, model) \
                 VALUES ($1, $2, $3, $4) RETURNING *",
            )
            .bind(user_id)
            .bind(plan_id)
            .bind(conv_type)
            .bind(model)
            .fetch_one(&self.pool)
            .await
            .map_err(crate::map_db_err)?
        };
        map_conversation(&row)
    }

    async fn find_by_id(&self, id: Uuid) -> Result<Option<AiConversation>, DomainError> {
        let row = sqlx::query("SELECT * FROM ai_conversations WHERE id = $1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(crate::map_db_err)?;
        match row {
            Some(r) => Ok(Some(map_conversation(&r)?)),
            None => Ok(None),
        }
    }

    async fn list_by_user(
        &self,
        user_id: Uuid,
        limit: i64,
    ) -> Result<Vec<AiConversation>, DomainError> {
        let rows = sqlx::query(
            "SELECT * FROM ai_conversations WHERE user_id = $1 \
             ORDER BY created_at DESC LIMIT $2",
        )
        .bind(user_id)
        .bind(limit)
        .fetch_all(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        rows.iter().map(map_conversation).collect()
    }

    async fn find_by_plan(
        &self,
        user_id: Uuid,
        plan_id: Uuid,
        conv_type: &str,
    ) -> Result<Option<AiConversation>, DomainError> {
        let row = sqlx::query(
            "SELECT * FROM ai_conversations \
             WHERE user_id = $1 AND plan_id = $2 AND conv_type = $3 \
             ORDER BY updated_at DESC LIMIT 1",
        )
        .bind(user_id)
        .bind(plan_id)
        .bind(conv_type)
        .fetch_optional(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        match row {
            Some(r) => Ok(Some(map_conversation(&r)?)),
            None => Ok(None),
        }
    }

    async fn delete(&self, id: Uuid) -> Result<(), DomainError> {
        sqlx::query("DELETE FROM ai_conversations WHERE id = $1")
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(crate::map_db_err)?;
        Ok(())
    }

    async fn update_summary(&self, id: Uuid, summary: Option<&str>) -> Result<(), DomainError> {
        sqlx::query("UPDATE ai_conversations SET summary = $2, updated_at = NOW() WHERE id = $1")
            .bind(id)
            .bind(summary)
            .execute(&self.pool)
            .await
            .map_err(crate::map_db_err)?;
        Ok(())
    }
}
