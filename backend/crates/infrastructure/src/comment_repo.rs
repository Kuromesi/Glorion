use async_trait::async_trait;
use chrono::{DateTime, Utc};
use sqlx::postgres::PgRow;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use domain::comment::Comment;
use domain::error::DomainError;
use domain::pagination::{PaginatedResult, PaginationInfo, PaginationParams};

use application::ports::CommentRepository;

pub struct PgCommentRepository {
    pool: PgPool,
}

impl PgCommentRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

fn map_row_to_comment(row: &PgRow) -> Result<Comment, DomainError> {
    Ok(Comment {
        id: row.try_get("id").map_err(crate::map_db_err)?,
        plan_id: row.try_get("plan_id").map_err(crate::map_db_err)?,
        user_id: row
            .try_get::<Option<Uuid>, _>("user_id")
            .map_err(crate::map_db_err)?,
        content: row.try_get("content").map_err(crate::map_db_err)?,
        status: row.try_get("status").map_err(crate::map_db_err)?,
        created_at: row
            .try_get::<DateTime<Utc>, _>("created_at")
            .map_err(crate::map_db_err)?,
        updated_at: row
            .try_get::<DateTime<Utc>, _>("updated_at")
            .map_err(crate::map_db_err)?,
        user_display_name: row
            .try_get::<Option<String>, _>("display_name")
            .map_err(crate::map_db_err)?,
    })
}

#[async_trait]
impl CommentRepository for PgCommentRepository {
    async fn create(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        content: &str,
    ) -> Result<Comment, DomainError> {
        // Insert first, then fetch with JOIN for display_name
        let insert_row = sqlx::query(
            "INSERT INTO comments (plan_id, user_id, content) \
             VALUES ($1, $2, $3) \
             RETURNING id",
        )
        .bind(plan_id)
        .bind(user_id)
        .bind(content)
        .fetch_one(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        let new_id: Uuid = insert_row.try_get("id").map_err(crate::map_db_err)?;

        // Fetch back with JOIN to get display_name
        let row = sqlx::query(
            "SELECT c.id, c.plan_id, c.user_id, c.content, c.status, \
                    c.created_at, c.updated_at, u.display_name \
             FROM comments c \
             LEFT JOIN users u ON c.user_id = u.id \
             WHERE c.id = $1 AND c.deleted_at IS NULL",
        )
        .bind(new_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(crate::map_db_err)?
        .ok_or_else(|| DomainError::Internal("failed to fetch newly created comment".into()))?;

        map_row_to_comment(&row)
    }

    async fn find_by_id(&self, id: Uuid) -> Result<Option<Comment>, DomainError> {
        let row = sqlx::query(
            "SELECT c.id, c.plan_id, c.user_id, c.content, c.status, \
                    c.created_at, c.updated_at, u.display_name \
             FROM comments c \
             LEFT JOIN users u ON c.user_id = u.id \
             WHERE c.id = $1 AND c.deleted_at IS NULL",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        match row {
            Some(r) => Ok(Some(map_row_to_comment(&r)?)),
            None => Ok(None),
        }
    }

    async fn list_by_plan(
        &self,
        plan_id: Uuid,
        params: &PaginationParams,
    ) -> Result<PaginatedResult<Comment>, DomainError> {
        let total: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM comments WHERE plan_id = $1 AND deleted_at IS NULL",
        )
        .bind(plan_id)
        .fetch_one(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        let rows = sqlx::query(
            "SELECT c.id, c.plan_id, c.user_id, c.content, c.status, \
                    c.created_at, c.updated_at, u.display_name \
             FROM comments c \
             LEFT JOIN users u ON c.user_id = u.id \
             WHERE c.plan_id = $1 AND c.deleted_at IS NULL \
             ORDER BY c.created_at DESC \
             LIMIT $2 OFFSET $3",
        )
        .bind(plan_id)
        .bind(params.limit())
        .bind(params.offset())
        .fetch_all(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        let items: Vec<Comment> = rows
            .iter()
            .map(map_row_to_comment)
            .collect::<Result<Vec<_>, _>>()?;

        Ok(PaginatedResult {
            items,
            pagination: PaginationInfo::new(params.page(), params.limit(), total),
        })
    }

    async fn delete(&self, id: Uuid) -> Result<(), DomainError> {
        sqlx::query("UPDATE comments SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL")
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(crate::map_db_err)?;

        Ok(())
    }
}
