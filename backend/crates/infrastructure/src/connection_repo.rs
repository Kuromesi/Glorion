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
        id: row.try_get("id").map_err(crate::map_db_err)?,
        plan_id: row.try_get("plan_id").map_err(crate::map_db_err)?,
        from_point_id: row.try_get("from_point_id").map_err(crate::map_db_err)?,
        to_point_id: row.try_get("to_point_id").map_err(crate::map_db_err)?,
        mode: row.try_get("mode").map_err(crate::map_db_err)?,
        resource_version: row.try_get("resource_version").map_err(crate::map_db_err)?,
        created_by: row.try_get("created_by").map_err(crate::map_db_err)?,
        created_at: row
            .try_get::<DateTime<Utc>, _>("created_at")
            .map_err(crate::map_db_err)?,
        updated_at: row
            .try_get::<DateTime<Utc>, _>("updated_at")
            .map_err(crate::map_db_err)?,
        deleted_at: row
            .try_get::<Option<DateTime<Utc>>, _>("deleted_at")
            .map_err(crate::map_db_err)?,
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
        .map_err(crate::map_db_err)?;

        map_row(&row)
    }

    async fn list_by_plan(&self, plan_id: Uuid) -> Result<Vec<PlanConnection>, DomainError> {
        let rows = sqlx::query(
            "SELECT * FROM plan_connections WHERE plan_id = $1 AND deleted_at IS NULL ORDER BY created_at",
        )
        .bind(plan_id)
        .fetch_all(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        rows.iter().map(map_row).collect()
    }

    async fn update_mode(
        &self,
        plan_id: Uuid,
        id: Uuid,
        mode: &str,
        client_version: Option<i32>,
    ) -> Result<PlanConnection, DomainError> {
        // Optimistic lock: guard with `AND resource_version = $4` only when a
        // client_version is supplied. Always bump resource_version on success.
        let version_predicate = if client_version.is_some() {
            " AND resource_version = $4"
        } else {
            ""
        };
        let sql = format!(
            "UPDATE plan_connections SET mode = $1, \
                resource_version = resource_version + 1, updated_at = NOW() \
             WHERE id = $2 AND plan_id = $3 AND deleted_at IS NULL{version_predicate} \
             RETURNING *"
        );

        let mut query = sqlx::query(&sql).bind(mode).bind(id).bind(plan_id);
        if let Some(v) = client_version {
            query = query.bind(v);
        }

        let row = query
            .fetch_optional(&self.pool)
            .await
            .map_err(crate::map_db_err)?;

        match row {
            Some(row) => map_row(&row),
            None if client_version.is_some() => Err(DomainError::VersionConflict),
            None => Err(DomainError::NotFound("connection not found".into())),
        }
    }

    async fn delete(&self, plan_id: Uuid, id: Uuid) -> Result<(), DomainError> {
        let result = sqlx::query(
            "UPDATE plan_connections SET deleted_at = NOW() \
             WHERE id = $1 AND plan_id = $2 AND deleted_at IS NULL",
        )
        .bind(id)
        .bind(plan_id)
        .execute(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        if result.rows_affected() == 0 {
            return Err(DomainError::NotFound("connection not found".into()));
        }

        Ok(())
    }
}
