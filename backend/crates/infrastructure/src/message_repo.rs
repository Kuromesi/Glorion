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
    async fn record_turn(
        &self,
        conversation_id: Uuid,
        user_content: &str,
        assistant_content: &str,
        assistant_tool_calls: Option<&serde_json::Value>,
    ) -> Result<(), DomainError> {
        // One transaction so a turn is all-or-nothing: no orphaned user message,
        // no message_count drift. clock_timestamp() (not now(), which is fixed per
        // transaction) guarantees the user row sorts before the assistant row.
        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|e| DomainError::Internal(e.to_string()))?;

        sqlx::query(
            "INSERT INTO ai_messages (conversation_id, role, content, created_at) \
             VALUES ($1, 'user', $2, clock_timestamp())",
        )
        .bind(conversation_id)
        .bind(user_content)
        .execute(&mut *tx)
        .await
        .map_err(|e| DomainError::Internal(e.to_string()))?;

        sqlx::query(
            "INSERT INTO ai_messages (conversation_id, role, content, tool_calls, created_at) \
             VALUES ($1, 'assistant', $2, $3, clock_timestamp())",
        )
        .bind(conversation_id)
        .bind(assistant_content)
        .bind(assistant_tool_calls)
        .execute(&mut *tx)
        .await
        .map_err(|e| DomainError::Internal(e.to_string()))?;

        sqlx::query(
            "UPDATE ai_conversations \
             SET message_count = message_count + 2, updated_at = NOW() WHERE id = $1",
        )
        .bind(conversation_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| DomainError::Internal(e.to_string()))?;

        tx.commit()
            .await
            .map_err(|e| DomainError::Internal(e.to_string()))?;
        Ok(())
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
