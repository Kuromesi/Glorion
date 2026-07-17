use application::ports::MemoryRepository;
use async_trait::async_trait;
use domain::error::DomainError;
use domain::user_memory::{Memory, MemoryCategory};
use sqlx::{PgPool, Row, postgres::PgRow};
use uuid::Uuid;

pub struct PgMemoryRepository {
    pool: PgPool,
}

impl PgMemoryRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

pub(crate) fn map_memory(row: &PgRow) -> Result<Memory, DomainError> {
    Ok(Memory {
        id: row.try_get("id").map_err(crate::map_db_err)?,
        user_id: row.try_get("user_id").map_err(crate::map_db_err)?,
        category: row.try_get("category").map_err(crate::map_db_err)?,
        content: row.try_get("content").map_err(crate::map_db_err)?,
        tags: row.try_get("tags").map_err(crate::map_db_err)?,
        source: row.try_get("source").map_err(crate::map_db_err)?,
        confidence: row.try_get("confidence").map_err(crate::map_db_err)?,
        created_at: row.try_get("created_at").map_err(crate::map_db_err)?,
        updated_at: row.try_get("updated_at").map_err(crate::map_db_err)?,
    })
}

#[async_trait]
impl MemoryRepository for PgMemoryRepository {
    async fn save(
        &self,
        user_id: Uuid,
        category: &str,
        content: &str,
        tags: &[String],
        source: &str,
        confidence: f32,
    ) -> Result<Memory, DomainError> {
        let row = sqlx::query(
            "INSERT INTO user_memories (user_id, category, content, tags, source, confidence) \
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING *",
        )
        .bind(user_id)
        .bind(category)
        .bind(content)
        .bind(tags)
        .bind(source)
        .bind(confidence)
        .fetch_one(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        map_memory(&row)
    }

    async fn list_by_user(
        &self,
        user_id: Uuid,
        category: Option<MemoryCategory>,
    ) -> Result<Vec<Memory>, DomainError> {
        let rows = sqlx::query(
            "SELECT * FROM user_memories \
             WHERE user_id = $1 AND ($2::text IS NULL OR category = $2) \
             ORDER BY created_at DESC",
        )
        .bind(user_id)
        .bind(category.map(|c| c.as_str()))
        .fetch_all(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        rows.iter().map(map_memory).collect()
    }

    async fn count_by_user(&self, user_id: Uuid) -> Result<i64, DomainError> {
        let row = sqlx::query("SELECT COUNT(*) AS n FROM user_memories WHERE user_id = $1")
            .bind(user_id)
            .fetch_one(&self.pool)
            .await
            .map_err(crate::map_db_err)?;
        row.try_get("n").map_err(crate::map_db_err)
    }

    async fn update(
        &self,
        id: Uuid,
        user_id: Uuid,
        content: &str,
        tags: &[String],
    ) -> Result<Memory, DomainError> {
        let row = sqlx::query(
            "UPDATE user_memories SET content = $3, tags = $4, updated_at = NOW() \
             WHERE id = $1 AND user_id = $2 RETURNING *",
        )
        .bind(id)
        .bind(user_id)
        .bind(content)
        .bind(tags)
        .fetch_optional(&self.pool)
        .await
        .map_err(crate::map_db_err)?
        .ok_or_else(|| DomainError::NotFound("memory".into()))?;
        map_memory(&row)
    }

    async fn delete(&self, id: Uuid, user_id: Uuid) -> Result<(), DomainError> {
        let res = sqlx::query("DELETE FROM user_memories WHERE id = $1 AND user_id = $2")
            .bind(id)
            .bind(user_id)
            .execute(&self.pool)
            .await
            .map_err(crate::map_db_err)?;
        if res.rows_affected() == 0 {
            return Err(DomainError::NotFound("memory".into()));
        }
        Ok(())
    }
}
