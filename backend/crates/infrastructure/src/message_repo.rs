use async_trait::async_trait;
use chrono::{DateTime, Utc};
use sqlx::postgres::PgRow;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use domain::ai_conversation::AiMessage;
use domain::error::DomainError;

use application::ports::MessageRepository;

pub struct PgMessageRepository {
    pool: PgPool,
}

impl PgMessageRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

fn map_message(row: &PgRow) -> Result<AiMessage, DomainError> {
    Ok(AiMessage {
        id: row
            .try_get("id")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        conversation_id: row
            .try_get("conversation_id")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        role: row
            .try_get("role")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        content: row
            .try_get("content")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        tool_calls: row
            .try_get::<Option<serde_json::Value>, _>("tool_calls")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        tool_results: row
            .try_get::<Option<serde_json::Value>, _>("tool_results")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        created_at: row
            .try_get::<DateTime<Utc>, _>("created_at")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
    })
}

#[async_trait]
impl MessageRepository for PgMessageRepository {
    async fn create(
        &self,
        conversation_id: Uuid,
        role: &str,
        content: &str,
        tool_calls: Option<&serde_json::Value>,
        tool_results: Option<&serde_json::Value>,
    ) -> Result<AiMessage, DomainError> {
        let row = sqlx::query(
            "INSERT INTO ai_messages (conversation_id, role, content, tool_calls, tool_results) \
             VALUES ($1, $2, $3, $4, $5) RETURNING *",
        )
        .bind(conversation_id)
        .bind(role)
        .bind(content)
        .bind(tool_calls)
        .bind(tool_results)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Internal(e.to_string()))?;
        map_message(&row)
    }

    async fn list_by_conversation(
        &self,
        conversation_id: Uuid,
    ) -> Result<Vec<AiMessage>, DomainError> {
        let rows = sqlx::query(
            "SELECT * FROM ai_messages WHERE conversation_id = $1 ORDER BY created_at ASC",
        )
        .bind(conversation_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Internal(e.to_string()))?;
        rows.iter().map(map_message).collect()
    }
}
