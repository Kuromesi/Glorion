use async_trait::async_trait;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use domain::error::DomainError;
use domain::plan_operation::{ActionGroup, EntityType, OpKind, OperationRow};

use application::ports::OperationLogRepository;

pub struct PgOperationLogRepository {
    pool: PgPool,
}

impl PgOperationLogRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

/// Map a `plan_operations` row into an `OperationRow`. `entity_type` and
/// `op_kind` are stored as text; parse failures become `DomainError::Internal`
/// because they indicate corrupted history rather than user error.
fn map_op_row(row: &sqlx::postgres::PgRow) -> Result<OperationRow, DomainError> {
    let entity_type_str: String = row.try_get("entity_type").map_err(crate::map_db_err)?;
    let op_kind_str: String = row.try_get("op_kind").map_err(crate::map_db_err)?;
    let entity_type = EntityType::parse(&entity_type_str).ok_or_else(|| {
        DomainError::Internal(format!("unknown entity_type in plan_operations: {entity_type_str}"))
    })?;
    let op_kind = OpKind::parse(&op_kind_str).ok_or_else(|| {
        DomainError::Internal(format!("unknown op_kind in plan_operations: {op_kind_str}"))
    })?;
    Ok(OperationRow {
        id: row.try_get("id").map_err(crate::map_db_err)?,
        action_id: row.try_get("action_id").map_err(crate::map_db_err)?,
        seq: row.try_get("seq").map_err(crate::map_db_err)?,
        actor_user_id: row.try_get("actor_user_id").map_err(crate::map_db_err)?,
        entity_type,
        entity_id: row.try_get("entity_id").map_err(crate::map_db_err)?,
        op_kind,
        before: row.try_get("before").map_err(crate::map_db_err)?,
        after: row.try_get("after").map_err(crate::map_db_err)?,
        expected_version: row.try_get("expected_version").map_err(crate::map_db_err)?,
    })
}

#[async_trait]
impl OperationLogRepository for PgOperationLogRepository {
    async fn undo_target(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
    ) -> Result<Option<ActionGroup>, DomainError> {
        // Pick the most recent action_id whose rows are all 'applied' and whose
        // actor matches the requesting user. Exclude plan-delete actions so the
        // user cannot accidentally un-delete a plan through the regular undo
        // stack (that path is intentionally separate).
        let action_id: Option<Uuid> = sqlx::query_scalar(
            "SELECT action_id FROM plan_operations \
             WHERE plan_id = $1 AND actor_user_id = $2 AND status = 'applied' \
               AND NOT (entity_type = 'plan' AND op_kind = 'delete') \
             GROUP BY action_id \
             ORDER BY MAX(seq) DESC \
             LIMIT 1",
        )
        .bind(plan_id)
        .bind(user_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        let action_id = match action_id {
            Some(id) => id,
            None => return Ok(None),
        };

        let rows = sqlx::query(
            "SELECT id, action_id, seq, actor_user_id, entity_type, entity_id, \
                    op_kind, before, after, expected_version \
             FROM plan_operations \
             WHERE action_id = $1 \
             ORDER BY seq ASC",
        )
        .bind(action_id)
        .fetch_all(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        let mut mapped = Vec::with_capacity(rows.len());
        for r in &rows {
            mapped.push(map_op_row(r)?);
        }
        let actor_user_id = mapped
            .first()
            .map(|r| r.actor_user_id)
            .unwrap_or(user_id);
        Ok(Some(ActionGroup {
            action_id,
            actor_user_id,
            rows: mapped,
        }))
    }

    async fn redo_target(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
    ) -> Result<Option<ActionGroup>, DomainError> {
        // Most recently undone action by this user on this plan, picked by
        // highest undo_seq. All rows of that action share the same undo_seq.
        let action_id: Option<Uuid> = sqlx::query_scalar(
            "SELECT action_id FROM plan_operations \
             WHERE plan_id = $1 AND actor_user_id = $2 AND status = 'undone' \
             ORDER BY undo_seq DESC \
             LIMIT 1",
        )
        .bind(plan_id)
        .bind(user_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        let action_id = match action_id {
            Some(id) => id,
            None => return Ok(None),
        };

        let rows = sqlx::query(
            "SELECT id, action_id, seq, actor_user_id, entity_type, entity_id, \
                    op_kind, before, after, expected_version \
             FROM plan_operations \
             WHERE action_id = $1 \
             ORDER BY seq ASC",
        )
        .bind(action_id)
        .fetch_all(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        let mut mapped = Vec::with_capacity(rows.len());
        for r in &rows {
            mapped.push(map_op_row(r)?);
        }
        let actor_user_id = mapped
            .first()
            .map(|r| r.actor_user_id)
            .unwrap_or(user_id);
        Ok(Some(ActionGroup {
            action_id,
            actor_user_id,
            rows: mapped,
        }))
    }

    async fn mark_undone(&self, action_id: Uuid, undo_seq: i64) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE plan_operations SET status = 'undone', undo_seq = $2 \
             WHERE action_id = $1",
        )
        .bind(action_id)
        .bind(undo_seq)
        .execute(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        Ok(())
    }

    async fn mark_applied(&self, action_id: Uuid) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE plan_operations SET status = 'applied', undo_seq = NULL \
             WHERE action_id = $1",
        )
        .bind(action_id)
        .execute(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        Ok(())
    }

    async fn mark_user_undone_obsolete(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
    ) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE plan_operations SET status = 'obsolete' \
             WHERE plan_id = $1 AND actor_user_id = $2 AND status = 'undone'",
        )
        .bind(plan_id)
        .bind(user_id)
        .execute(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        Ok(())
    }

    async fn can_undo(&self, plan_id: Uuid, user_id: Uuid) -> Result<bool, DomainError> {
        let exists: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM plan_operations \
                           WHERE plan_id = $1 AND actor_user_id = $2 AND status = 'applied' \
                             AND NOT (entity_type = 'plan' AND op_kind = 'delete'))",
        )
        .bind(plan_id)
        .bind(user_id)
        .fetch_one(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        Ok(exists)
    }

    async fn can_redo(&self, plan_id: Uuid, user_id: Uuid) -> Result<bool, DomainError> {
        let exists: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM plan_operations \
                           WHERE plan_id = $1 AND actor_user_id = $2 AND status = 'undone')",
        )
        .bind(plan_id)
        .bind(user_id)
        .fetch_one(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        Ok(exists)
    }

    async fn next_undo_seq(&self, plan_id: Uuid) -> Result<i64, DomainError> {
        let next: i64 = sqlx::query_scalar(
            "SELECT COALESCE(MAX(undo_seq), 0) + 1 FROM plan_operations WHERE plan_id = $1",
        )
        .bind(plan_id)
        .fetch_one(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        Ok(next)
    }

    async fn set_expected_version(
        &self,
        op_row_id: Uuid,
        version: i32,
    ) -> Result<(), DomainError> {
        sqlx::query("UPDATE plan_operations SET expected_version = $2 WHERE id = $1")
            .bind(op_row_id)
            .bind(version)
            .execute(&self.pool)
            .await
            .map_err(crate::map_db_err)?;
        Ok(())
    }
}
