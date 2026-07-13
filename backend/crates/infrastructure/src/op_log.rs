use sqlx::{Postgres, Transaction};

use domain::error::DomainError;
use domain::plan_operation::NewOperation;

/// Append one operation-log row inside the caller's transaction. MUST be called
/// in the same `tx` as the entity mutation it describes so state and history
/// commit atomically.
pub async fn insert_operation(
    tx: &mut Transaction<'_, Postgres>,
    op: &NewOperation,
) -> Result<(), DomainError> {
    sqlx::query(
        "INSERT INTO plan_operations \
            (plan_id, action_id, actor_user_id, actor_kind, entity_type, entity_id, \
             op_kind, before, after, expected_version) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
    )
    .bind(op.plan_id)
    .bind(op.action_id)
    .bind(op.actor_user_id)
    .bind(op.actor_kind.as_str())
    .bind(op.entity_type.as_str())
    .bind(op.entity_id)
    .bind(op.op_kind.as_str())
    .bind(&op.before)
    .bind(&op.after)
    .bind(op.expected_version)
    .execute(&mut **tx)
    .await
    .map_err(crate::map_db_err)?;
    Ok(())
}
