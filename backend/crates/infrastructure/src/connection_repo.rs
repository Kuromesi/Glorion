use async_trait::async_trait;
use chrono::{DateTime, Utc};
use sqlx::postgres::PgRow;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use domain::error::DomainError;
use domain::plan_connection::{CreateConnectionRequest, PlanConnection};

use application::ports::ConnectionRepository;

pub struct PgConnectionRepository {
    pool: PgPool,
}

impl PgConnectionRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

fn map_row(row: &PgRow) -> Result<PlanConnection, DomainError> {
    Ok(PlanConnection {
        id: row
            .try_get("id")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        plan_id: row
            .try_get("plan_id")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        from_point_id: row
            .try_get("from_point_id")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        to_point_id: row
            .try_get("to_point_id")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        mode: row
            .try_get("mode")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        created_by: row
            .try_get("created_by")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        created_at: row
            .try_get::<DateTime<Utc>, _>("created_at")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        updated_at: row
            .try_get::<DateTime<Utc>, _>("updated_at")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        deleted_at: row
            .try_get::<Option<DateTime<Utc>>, _>("deleted_at")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
    })
}

#[async_trait]
impl ConnectionRepository for PgConnectionRepository {
    async fn create(
        &self,
        plan_id: Uuid,
        created_by: Uuid,
        req: &CreateConnectionRequest,
    ) -> Result<PlanConnection, DomainError> {
        let mode = req.mode.as_deref().unwrap_or("walking");
        let row = sqlx::query(
            "INSERT INTO plan_connections (plan_id, from_point_id, to_point_id, mode, created_by)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (plan_id, from_point_id, to_point_id)
             DO UPDATE SET mode = $4, deleted_at = NULL, updated_at = NOW()
             RETURNING *",
        )
        .bind(plan_id)
        .bind(req.from_point_id)
        .bind(req.to_point_id)
        .bind(mode)
        .bind(created_by)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Internal(e.to_string()))?;

        map_row(&row)
    }

    async fn list_by_plan(&self, plan_id: Uuid) -> Result<Vec<PlanConnection>, DomainError> {
        let rows = sqlx::query(
            "SELECT * FROM plan_connections WHERE plan_id = $1 AND deleted_at IS NULL ORDER BY created_at",
        )
        .bind(plan_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Internal(e.to_string()))?;

        rows.iter().map(map_row).collect()
    }

    async fn update_mode(&self, id: Uuid, mode: &str) -> Result<PlanConnection, DomainError> {
        let row = sqlx::query(
            "UPDATE plan_connections SET mode = $1, updated_at = NOW() WHERE id = $2 AND deleted_at IS NULL RETURNING *",
        )
        .bind(mode)
        .bind(id)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Internal(e.to_string()))?;

        map_row(&row)
    }

    async fn delete(&self, id: Uuid) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE plan_connections SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL",
        )
        .bind(id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Internal(e.to_string()))?;

        Ok(())
    }
}
