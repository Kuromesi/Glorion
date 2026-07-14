use async_trait::async_trait;
use sqlx::PgPool;
use uuid::Uuid;

use application::ports::{UndoTxApply, UndoTxOp, UndoTxRepository};
use domain::error::DomainError;
use domain::plan_operation::{EntityChange, EntityChangeKind, EntityType};

pub struct PgUndoTxRepository {
    pool: PgPool,
}

impl PgUndoTxRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    /// After undoing an entity, re-stamp the highest-seq PREVIOUS applied op for
    /// the same entity so the next legitimate undo expects the post-restore
    /// resource_version. Without this, action A's expected_version still points at
    /// the pre-undo version and the next undo hits Conflict("stale_undo").
    async fn rebase_predecessor_expected_version(
        tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
        plan_id: Uuid,
        entity_type: &str,
        entity_id: Uuid,
        current_action_id: Uuid,
        new_rv: i32,
    ) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE plan_operations SET expected_version = $1 \
             WHERE id = ( \
               SELECT id FROM plan_operations \
               WHERE plan_id = $2 AND entity_type = $3 AND entity_id = $4 \
                 AND status = 'applied' AND action_id <> $5 \
               ORDER BY seq DESC LIMIT 1 \
             )",
        )
        .bind(new_rv)
        .bind(plan_id)
        .bind(entity_type)
        .bind(entity_id)
        .bind(current_action_id)
        .execute(&mut **tx)
        .await
        .map_err(crate::map_db_err)?;
        Ok(())
    }
}

#[async_trait]
impl UndoTxRepository for PgUndoTxRepository {
    async fn commit_action(
        &self,
        plan_id: Uuid,
        action_id: Uuid,
        ops: Vec<UndoTxOp>,
        new_status: &str,
        undo_seq: Option<i64>,
        recompute_cities: bool,
    ) -> Result<Vec<EntityChange>, DomainError> {
        let mut tx = self.pool.begin().await.map_err(crate::map_db_err)?;

        // Step 1: In-tx version re-verify for ops with expected_version=Some(v).
        for op in &ops {
            if let Some(expected) = op.expected_version {
                let current_version: Option<i32> = match op.entity_type {
                    EntityType::Point => {
                        sqlx::query_scalar(
                            "SELECT resource_version FROM plan_points \
                             WHERE id = $1 AND plan_id = $2 AND deleted_at IS NULL \
                             FOR UPDATE",
                        )
                        .bind(op.entity_id)
                        .bind(plan_id)
                        .fetch_optional(&mut *tx)
                        .await
                        .map_err(crate::map_db_err)?
                    }
                    EntityType::Connection => {
                        sqlx::query_scalar(
                            "SELECT resource_version FROM plan_connections \
                             WHERE id = $1 AND plan_id = $2 AND deleted_at IS NULL \
                             FOR UPDATE",
                        )
                        .bind(op.entity_id)
                        .bind(plan_id)
                        .fetch_optional(&mut *tx)
                        .await
                        .map_err(crate::map_db_err)?
                    }
                    EntityType::Plan => {
                        sqlx::query_scalar(
                            "SELECT resource_version FROM trip_plans \
                             WHERE id = $1 AND deleted_at IS NULL \
                             FOR UPDATE",
                        )
                        .bind(op.entity_id)
                        .fetch_optional(&mut *tx)
                        .await
                        .map_err(crate::map_db_err)?
                    }
                };
                match current_version {
                    Some(v) if v == expected => {} // OK
                    _ => {
                        return Err(DomainError::Conflict("stale_undo".into()));
                    }
                }
            }
        }

        // Step 2: Apply each op in order.
        let mut changes: Vec<EntityChange> = Vec::new();

        for op in &ops {
            match &op.apply {
                UndoTxApply::Restore(snapshot) => {
                    match op.entity_type {
                        EntityType::Point => {
                            let snap: domain::plan_point::PlanPoint =
                                serde_json::from_value(snapshot.clone()).map_err(|e| {
                                    DomainError::Internal(format!(
                                        "failed to deserialize point snapshot: {e}"
                                    ))
                                })?;
                            let row = sqlx::query(
                                "UPDATE plan_points SET \
                                    day_index = $1, sort_order = $2, name = $3, address = $4, \
                                    amap_poi_id = $5, city = $6, point_type = $7, \
                                    longitude = $8::DECIMAL, latitude = $9::DECIMAL, \
                                    stay_minutes = $10, tags = $11::TEXT[], photos = $12, note = $13, \
                                    deleted_at = NULL, resource_version = resource_version + 1, updated_at = NOW() \
                                 WHERE id = $14 AND plan_id = $15 \
                                 RETURNING id, plan_id, day_index, sort_order, name, address, amap_poi_id, \
                                           city, point_type, longitude, latitude, stay_minutes, tags, photos, note, \
                                           resource_version, created_by, created_at, updated_at, deleted_at",
                            )
                            .bind(snap.day_index)
                            .bind(snap.sort_order)
                            .bind(&snap.name)
                            .bind(&snap.address)
                            .bind(&snap.amap_poi_id)
                            .bind(&snap.city)
                            .bind(&snap.point_type)
                            .bind(snap.longitude)
                            .bind(snap.latitude)
                            .bind(snap.stay_minutes)
                            .bind(&snap.tags)
                            .bind(&snap.photos)
                            .bind(&snap.note)
                            .bind(op.entity_id)
                            .bind(plan_id)
                            .fetch_optional(&mut *tx)
                            .await
                            .map_err(crate::map_db_err)?
                            .ok_or_else(|| {
                                DomainError::NotFound("point not found for restore".into())
                            })?;
                            let restored = crate::point_repo::map_row_to_plan_point(&row)?;
                            let json = serde_json::to_value(&restored).map_err(|e| {
                                DomainError::Internal(format!(
                                    "failed to serialize restored point: {e}"
                                ))
                            })?;
                            // Update expected_version on the op-log row.
                            sqlx::query(
                                "UPDATE plan_operations SET expected_version = $2 WHERE id = $1",
                            )
                            .bind(op.op_row_id)
                            .bind(restored.resource_version)
                            .execute(&mut *tx)
                            .await
                            .map_err(crate::map_db_err)?;
                            if new_status == "undone" {
                                Self::rebase_predecessor_expected_version(
                                    &mut tx,
                                    plan_id,
                                    "point",
                                    op.entity_id,
                                    action_id,
                                    restored.resource_version,
                                )
                                .await?;
                            }
                            changes.push(EntityChange {
                                entity_type: EntityType::Point,
                                entity_id: op.entity_id,
                                kind: EntityChangeKind::Upsert(json),
                            });
                        }
                        EntityType::Connection => {
                            // F3 guard: verify both endpoints are live points.
                            let from_point_id = snapshot
                                .get("from_point_id")
                                .and_then(|v| v.as_str())
                                .and_then(|s| Uuid::parse_str(s).ok());
                            let to_point_id = snapshot
                                .get("to_point_id")
                                .and_then(|v| v.as_str())
                                .and_then(|s| Uuid::parse_str(s).ok());

                            let endpoints_live = match (from_point_id, to_point_id) {
                                (Some(fid), Some(tid)) => {
                                    let from_live: bool = sqlx::query_scalar(
                                        "SELECT EXISTS(SELECT 1 FROM plan_points WHERE id = $1 AND plan_id = $2 AND deleted_at IS NULL)",
                                    )
                                    .bind(fid)
                                    .bind(plan_id)
                                    .fetch_one(&mut *tx)
                                    .await
                                    .map_err(crate::map_db_err)?;
                                    let to_live: bool = sqlx::query_scalar(
                                        "SELECT EXISTS(SELECT 1 FROM plan_points WHERE id = $1 AND plan_id = $2 AND deleted_at IS NULL)",
                                    )
                                    .bind(tid)
                                    .bind(plan_id)
                                    .fetch_one(&mut *tx)
                                    .await
                                    .map_err(crate::map_db_err)?;
                                    from_live && to_live
                                }
                                _ => false,
                            };

                            if !endpoints_live {
                                tracing::warn!(
                                    %plan_id,
                                    entity_id = %op.entity_id,
                                    "skipping connection restore: one or both endpoints are soft-deleted"
                                );
                                continue;
                            }

                            let snap: domain::plan_connection::PlanConnection =
                                serde_json::from_value(snapshot.clone()).map_err(|e| {
                                    DomainError::Internal(format!(
                                        "failed to deserialize connection snapshot: {e}"
                                    ))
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
                            .bind(op.entity_id)
                            .bind(plan_id)
                            .fetch_optional(&mut *tx)
                            .await
                            .map_err(crate::map_db_err)?
                            .ok_or_else(|| {
                                DomainError::NotFound("connection not found for restore".into())
                            })?;
                            let restored = crate::connection_repo::map_row(&row)?;
                            let json = serde_json::to_value(&restored).map_err(|e| {
                                DomainError::Internal(format!(
                                    "failed to serialize restored connection: {e}"
                                ))
                            })?;
                            sqlx::query(
                                "UPDATE plan_operations SET expected_version = $2 WHERE id = $1",
                            )
                            .bind(op.op_row_id)
                            .bind(restored.resource_version)
                            .execute(&mut *tx)
                            .await
                            .map_err(crate::map_db_err)?;
                            if new_status == "undone" {
                                Self::rebase_predecessor_expected_version(
                                    &mut tx,
                                    plan_id,
                                    "connection",
                                    op.entity_id,
                                    action_id,
                                    restored.resource_version,
                                )
                                .await?;
                            }
                            changes.push(EntityChange {
                                entity_type: EntityType::Connection,
                                entity_id: op.entity_id,
                                kind: EntityChangeKind::Upsert(json),
                            });
                        }
                        EntityType::Plan => {
                            let snap: domain::trip_plan::TripPlan =
                                serde_json::from_value(snapshot.clone()).map_err(|e| {
                                    DomainError::Internal(format!(
                                        "failed to deserialize plan snapshot: {e}"
                                    ))
                                })?;
                            let vis_str = crate::plan_repo::visibility_to_str(snap.visibility);
                            let row = sqlx::query(
                                "UPDATE trip_plans SET \
                                    title = $1, cities = $2, start_date = $3, end_date = $4, \
                                    description = $5, visibility = $6::plan_visibility, \
                                    cover_image_url = $7, day_count = $8, \
                                    deleted_at = NULL, resource_version = resource_version + 1, updated_at = NOW() \
                                 WHERE id = $9 \
                                 RETURNING id, owner_id, title, cities, start_date, end_date, description, \
                                           visibility::TEXT as visibility, cover_image_url, day_count, resource_version, published_at, \
                                           created_at, updated_at, deleted_at",
                            )
                            .bind(&snap.title)
                            .bind(&snap.cities)
                            .bind(snap.start_date)
                            .bind(snap.end_date)
                            .bind(&snap.description)
                            .bind(vis_str)
                            .bind(&snap.cover_image_url)
                            .bind(snap.day_count)
                            .bind(op.entity_id)
                            .fetch_optional(&mut *tx)
                            .await
                            .map_err(crate::map_db_err)?
                            .ok_or_else(|| {
                                DomainError::NotFound("plan not found for restore".into())
                            })?;
                            let restored = crate::plan_repo::map_row_to_trip_plan(&row)?;
                            let json = serde_json::to_value(&restored).map_err(|e| {
                                DomainError::Internal(format!(
                                    "failed to serialize restored plan: {e}"
                                ))
                            })?;
                            sqlx::query(
                                "UPDATE plan_operations SET expected_version = $2 WHERE id = $1",
                            )
                            .bind(op.op_row_id)
                            .bind(restored.resource_version)
                            .execute(&mut *tx)
                            .await
                            .map_err(crate::map_db_err)?;
                            if new_status == "undone" {
                                Self::rebase_predecessor_expected_version(
                                    &mut tx,
                                    plan_id,
                                    "plan",
                                    op.entity_id,
                                    action_id,
                                    restored.resource_version,
                                )
                                .await?;
                            }
                            changes.push(EntityChange {
                                entity_type: EntityType::Plan,
                                entity_id: op.entity_id,
                                kind: EntityChangeKind::Upsert(json),
                            });
                        }
                    }
                }
                UndoTxApply::Remove => {
                    match op.entity_type {
                        EntityType::Point => {
                            // Cascade: soft-delete every live connection referencing this point.
                            let conn_rows = sqlx::query(
                                "SELECT id, plan_id, from_point_id, to_point_id, mode, \
                                        resource_version, created_by, created_at, updated_at, deleted_at \
                                 FROM plan_connections \
                                 WHERE plan_id = $1 AND deleted_at IS NULL \
                                   AND (from_point_id = $2 OR to_point_id = $2)",
                            )
                            .bind(plan_id)
                            .bind(op.entity_id)
                            .fetch_all(&mut *tx)
                            .await
                            .map_err(crate::map_db_err)?;

                            for cr in &conn_rows {
                                let conn = crate::connection_repo::map_row(cr)?;
                                // Soft-delete the connection.
                                sqlx::query(
                                    "UPDATE plan_connections SET deleted_at = NOW(), \
                                            resource_version = resource_version + 1 \
                                     WHERE id = $1 AND plan_id = $2",
                                )
                                .bind(conn.id)
                                .bind(plan_id)
                                .execute(&mut *tx)
                                .await
                                .map_err(crate::map_db_err)?;
                                changes.push(EntityChange {
                                    entity_type: EntityType::Connection,
                                    entity_id: conn.id,
                                    kind: EntityChangeKind::Remove,
                                });
                            }

                            // Soft-delete the point.
                            let result = sqlx::query(
                                "UPDATE plan_points SET deleted_at = NOW(), \
                                        resource_version = resource_version + 1 \
                                 WHERE id = $1 AND plan_id = $2",
                            )
                            .bind(op.entity_id)
                            .bind(plan_id)
                            .execute(&mut *tx)
                            .await
                            .map_err(crate::map_db_err)?;
                            if result.rows_affected() == 0 {
                                return Err(DomainError::NotFound(
                                    "point not found for undo removal".into(),
                                ));
                            }
                            changes.push(EntityChange {
                                entity_type: EntityType::Point,
                                entity_id: op.entity_id,
                                kind: EntityChangeKind::Remove,
                            });
                        }
                        EntityType::Connection => {
                            let result = sqlx::query(
                                "UPDATE plan_connections SET deleted_at = NOW(), \
                                        resource_version = resource_version + 1 \
                                 WHERE id = $1 AND plan_id = $2",
                            )
                            .bind(op.entity_id)
                            .bind(plan_id)
                            .execute(&mut *tx)
                            .await
                            .map_err(crate::map_db_err)?;
                            if result.rows_affected() == 0 {
                                return Err(DomainError::NotFound(
                                    "connection not found for undo removal".into(),
                                ));
                            }
                            changes.push(EntityChange {
                                entity_type: EntityType::Connection,
                                entity_id: op.entity_id,
                                kind: EntityChangeKind::Remove,
                            });
                        }
                        EntityType::Plan => {
                            sqlx::query(
                                "UPDATE trip_plans SET deleted_at = NOW(), \
                                        resource_version = resource_version + 1 \
                                 WHERE id = $1",
                            )
                            .bind(op.entity_id)
                            .execute(&mut *tx)
                            .await
                            .map_err(crate::map_db_err)?;
                            changes.push(EntityChange {
                                entity_type: EntityType::Plan,
                                entity_id: op.entity_id,
                                kind: EntityChangeKind::Remove,
                            });
                        }
                    }
                }
            }
        }

        // Step 4: Recompute cities if needed.
        if recompute_cities {
            let point_rows = sqlx::query(
                "SELECT id, plan_id, day_index, sort_order, name, address, amap_poi_id, \
                        city, point_type, longitude, latitude, stay_minutes, tags, photos, note, \
                        resource_version, created_by, created_at, updated_at, deleted_at \
                 FROM plan_points \
                 WHERE plan_id = $1 AND deleted_at IS NULL \
                 ORDER BY day_index, sort_order",
            )
            .bind(plan_id)
            .fetch_all(&mut *tx)
            .await
            .map_err(crate::map_db_err)?;

            let points: Vec<domain::plan_point::PlanPoint> = point_rows
                .iter()
                .map(crate::point_repo::map_row_to_plan_point)
                .collect::<Result<Vec<_>, _>>()?;

            let cities = domain::cities::derive_cities(&points);

            sqlx::query("UPDATE trip_plans SET cities = $2, updated_at = NOW() WHERE id = $1")
                .bind(plan_id)
                .bind(&cities)
                .execute(&mut *tx)
                .await
                .map_err(crate::map_db_err)?;

            // Push Plan Upsert change.
            let plan_row = sqlx::query(
                "SELECT id, owner_id, title, cities, start_date, end_date, description, \
                        visibility::TEXT as visibility, cover_image_url, day_count, resource_version, published_at, \
                        created_at, updated_at, deleted_at \
                 FROM trip_plans WHERE id = $1",
            )
            .bind(plan_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(crate::map_db_err)?;

            if let Some(pr) = plan_row {
                let plan = crate::plan_repo::map_row_to_trip_plan(&pr)?;
                let plan_json = serde_json::to_value(&plan).map_err(|e| {
                    DomainError::Internal(format!("failed to serialize plan: {e}"))
                })?;
                changes.push(EntityChange {
                    entity_type: EntityType::Plan,
                    entity_id: plan.id,
                    kind: EntityChangeKind::Upsert(plan_json),
                });
            }
        }

        // Step 5: Update op-log status.
        if let Some(seq) = undo_seq {
            sqlx::query(
                "UPDATE plan_operations SET status = $2, undo_seq = $3 WHERE action_id = $1",
            )
            .bind(action_id)
            .bind(new_status)
            .bind(seq)
            .execute(&mut *tx)
            .await
            .map_err(crate::map_db_err)?;
        } else {
            sqlx::query(
                "UPDATE plan_operations SET status = $2, undo_seq = NULL WHERE action_id = $1",
            )
            .bind(action_id)
            .bind(new_status)
            .execute(&mut *tx)
            .await
            .map_err(crate::map_db_err)?;
        }

        // Step 6: Commit.
        tx.commit().await.map_err(crate::map_db_err)?;

        Ok(changes)
    }
}
