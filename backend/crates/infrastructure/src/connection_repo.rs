use async_trait::async_trait;
use chrono::{DateTime, Utc};
use sqlx::postgres::PgRow;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use domain::error::DomainError;
use domain::plan_connection::{CreateConnectionRequest, PlanConnection};
use domain::plan_operation::{EntityType, NewOperation, OpContext, OpKind};

use application::ports::ConnectionRepository;

pub struct PgConnectionRepository {
    pool: PgPool,
}

impl PgConnectionRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

pub(crate) fn map_row(row: &PgRow) -> Result<PlanConnection, DomainError> {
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

pub(crate) async fn fetch_connection_in_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    plan_id: Uuid,
    id: Uuid,
) -> Result<Option<PlanConnection>, DomainError> {
    let row = sqlx::query("SELECT * FROM plan_connections WHERE id = $1 AND plan_id = $2")
        .bind(id)
        .bind(plan_id)
        .fetch_optional(&mut **tx)
        .await
        .map_err(crate::map_db_err)?;
    match row {
        Some(r) => Ok(Some(map_row(&r)?)),
        None => Ok(None),
    }
}

pub(crate) fn new_connection_op(
    ctx: &OpContext,
    plan_id: Uuid,
    id: Uuid,
    op_kind: OpKind,
    before: Option<&PlanConnection>,
    after: Option<&PlanConnection>,
) -> NewOperation {
    let to_val = |c: Option<&PlanConnection>| {
        c.map(|c| serde_json::to_value(c).expect("PlanConnection serializes"))
    };
    NewOperation {
        plan_id,
        action_id: ctx.action_id,
        actor_user_id: ctx.actor_user_id,
        actor_kind: ctx.actor_kind,
        entity_type: EntityType::Connection,
        entity_id: id,
        op_kind,
        before: to_val(before),
        after: to_val(after),
        expected_version: after.map(|c| c.resource_version),
    }
}

#[async_trait]
impl ConnectionRepository for PgConnectionRepository {
    async fn create(
        &self,
        plan_id: Uuid,
        created_by: Uuid,
        req: &CreateConnectionRequest,
        ctx: &OpContext,
    ) -> Result<PlanConnection, DomainError> {
        let mut tx = self.pool.begin().await.map_err(crate::map_db_err)?;

        // Read the existing (possibly soft-deleted) row so we can tell whether
        // this upsert is a fresh Create or a resurrection/Update.
        let before = sqlx::query("SELECT * FROM plan_connections \
             WHERE plan_id = $1 AND from_point_id = $2 AND to_point_id = $3")
            .bind(plan_id)
            .bind(req.from_point_id)
            .bind(req.to_point_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(crate::map_db_err)?
            .map(|r| map_row(&r))
            .transpose()?;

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
        .fetch_one(&mut *tx)
        .await
        .map_err(crate::map_db_err)?;

        let conn = map_row(&row)?;

        let op_kind = if before.is_some() {
            OpKind::Update
        } else {
            OpKind::Create
        };
        crate::op_log::insert_operation(
            &mut tx,
            &new_connection_op(ctx, plan_id, conn.id, op_kind, before.as_ref(), Some(&conn)),
        )
        .await?;

        tx.commit().await.map_err(crate::map_db_err)?;
        Ok(conn)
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
        ctx: &OpContext,
    ) -> Result<PlanConnection, DomainError> {
        let mut tx = self.pool.begin().await.map_err(crate::map_db_err)?;

        let before = fetch_connection_in_tx(&mut tx, plan_id, id).await?;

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
            .fetch_optional(&mut *tx)
            .await
            .map_err(crate::map_db_err)?;

        let updated = match row {
            Some(row) => map_row(&row)?,
            None if client_version.is_some() => return Err(DomainError::VersionConflict),
            None => return Err(DomainError::NotFound("connection not found".into())),
        };

        crate::op_log::insert_operation(
            &mut tx,
            &new_connection_op(
                ctx,
                plan_id,
                id,
                OpKind::Update,
                before.as_ref(),
                Some(&updated),
            ),
        )
        .await?;

        tx.commit().await.map_err(crate::map_db_err)?;
        Ok(updated)
    }

    async fn delete(
        &self,
        plan_id: Uuid,
        id: Uuid,
        ctx: &OpContext,
    ) -> Result<(), DomainError> {
        let mut tx = self.pool.begin().await.map_err(crate::map_db_err)?;

        let before = fetch_connection_in_tx(&mut tx, plan_id, id).await?;

        let result = sqlx::query(
            "UPDATE plan_connections SET deleted_at = NOW() \
             WHERE id = $1 AND plan_id = $2 AND deleted_at IS NULL",
        )
        .bind(id)
        .bind(plan_id)
        .execute(&mut *tx)
        .await
        .map_err(crate::map_db_err)?;

        if result.rows_affected() == 0 {
            return Err(DomainError::NotFound("connection not found".into()));
        }

        if let Some(bc) = &before {
            crate::op_log::insert_operation(
                &mut tx,
                &new_connection_op(ctx, plan_id, id, OpKind::Delete, Some(bc), None),
            )
            .await?;
        }

        tx.commit().await.map_err(crate::map_db_err)?;
        Ok(())
    }

    async fn restore_connection(
        &self,
        plan_id: Uuid,
        id: Uuid,
        snapshot: &serde_json::Value,
    ) -> Result<PlanConnection, DomainError> {
        let snap: PlanConnection = serde_json::from_value(snapshot.clone()).map_err(|e| {
            DomainError::Internal(format!("failed to deserialize connection snapshot: {e}"))
        })?;

        let row = sqlx::query(
            "UPDATE plan_connections SET \
                from_point_id = $1, to_point_id = $2, mode = $3, \
                deleted_at = NULL, resource_version = resource_version + 1, updated_at = NOW() \
             WHERE id = $4 AND plan_id = $5 \
             RETURNING *",
        )
        .bind(snap.from_point_id)
        .bind(snap.to_point_id)
        .bind(&snap.mode)
        .bind(id)
        .bind(plan_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(crate::map_db_err)?
        .ok_or_else(|| DomainError::NotFound("connection not found for restore".into()))?;

        map_row(&row)
    }

    async fn remove_connection_for_undo(
        &self,
        plan_id: Uuid,
        id: Uuid,
    ) -> Result<(), DomainError> {
        let result = sqlx::query(
            "UPDATE plan_connections SET deleted_at = NOW(), resource_version = resource_version + 1 \
             WHERE id = $1 AND plan_id = $2",
        )
        .bind(id)
        .bind(plan_id)
        .execute(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        if result.rows_affected() == 0 {
            return Err(DomainError::NotFound(
                "connection not found for undo removal".into(),
            ));
        }
        Ok(())
    }
}
