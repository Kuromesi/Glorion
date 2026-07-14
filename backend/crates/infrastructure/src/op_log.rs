use sqlx::{Postgres, Transaction};

use domain::error::DomainError;
use domain::plan_operation::NewOperation;

/// Append one operation-log row inside the caller's transaction. MUST be called
/// in the same `tx` as the entity mutation it describes so state and history
/// commit atomically.
///
/// # Side effect: clears the actor's redo stack
///
/// After inserting the new forward-edit row, this function also marks every
/// currently-undone operation by the same actor on the same plan as `obsolete`.
/// This enforces the global invariant that any new forward edit invalidates the
/// redo stack (you cannot redo an action whose timeline was forked).
///
/// **Why here:** `insert_operation` is the single choke point that every recorded
/// forward mutation passes through — regardless of transport (WebSocket, REST,
/// MCP tool, AI assistant). The non-recording restore paths used by undo/redo
/// (`restore_point`, `restore_connection`, `remove_*_for_undo`) do NOT call this
/// helper, so the UPDATE never fires during undo/redo replay.
///
/// **Idempotency:** multi-row actions call this once per row; the UPDATE is
/// idempotent (re-marking already-obsolete rows is a no-op).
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

    // Clear the actor's redo stack: any previously-undone operations are now
    // obsolete because this new forward edit forks their timeline. Runs in the
    // same transaction for atomicity. Undo/redo restore paths bypass this helper
    // entirely, so this only fires on genuine forward edits.
    sqlx::query(
        "UPDATE plan_operations SET status = 'obsolete' \
         WHERE plan_id = $1 AND actor_user_id = $2 AND status = 'undone'",
    )
    .bind(op.plan_id)
    .bind(op.actor_user_id)
    .execute(&mut **tx)
    .await
    .map_err(crate::map_db_err)?;

    Ok(())
}
