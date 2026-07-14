use async_trait::async_trait;
use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use sqlx::postgres::PgRow;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use domain::error::DomainError;
use domain::plan_operation::{EntityType, NewOperation, OpContext, OpKind};
use domain::plan_point::{CreatePointRequest, PlanPoint, UpdatePointRequest};
use application::ports::PointRepository;

pub struct PgPointRepository {
    pool: PgPool,
}

impl PgPointRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

pub(crate) fn map_row_to_plan_point(row: &PgRow) -> Result<PlanPoint, DomainError> {
    let tags: Vec<String> = row.try_get("tags").unwrap_or_default();

    Ok(PlanPoint {
        id: row.try_get("id").map_err(crate::map_db_err)?,
        plan_id: row.try_get("plan_id").map_err(crate::map_db_err)?,
        day_index: row.try_get("day_index").map_err(crate::map_db_err)?,
        sort_order: row.try_get("sort_order").map_err(crate::map_db_err)?,
        name: row.try_get("name").map_err(crate::map_db_err)?,
        address: row.try_get("address").map_err(crate::map_db_err)?,
        amap_poi_id: row.try_get("amap_poi_id").map_err(crate::map_db_err)?,
        city: row.try_get("city").map_err(crate::map_db_err)?,
        point_type: row.try_get("point_type").map_err(crate::map_db_err)?,
        longitude: row
            .try_get::<Decimal, _>("longitude")
            .map_err(crate::map_db_err)?,
        latitude: row
            .try_get::<Decimal, _>("latitude")
            .map_err(crate::map_db_err)?,
        stay_minutes: row.try_get("stay_minutes").map_err(crate::map_db_err)?,
        tags,
        photos: row
            .try_get::<Vec<String>, _>("photos")
            .map_err(crate::map_db_err)?,
        note: row.try_get("note").map_err(crate::map_db_err)?,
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

/// Build a point op-log entry. `before`/`after` are the point snapshots (or None
/// for create/delete). Domain structs derive `Serialize` infallibly, so the
/// `expect` never fires.
fn new_point_op(
    ctx: &OpContext,
    plan_id: Uuid,
    point_id: Uuid,
    op_kind: OpKind,
    before: Option<&PlanPoint>,
    after: Option<&PlanPoint>,
) -> NewOperation {
    let to_val = |p: Option<&PlanPoint>| {
        p.map(|p| serde_json::to_value(p).expect("PlanPoint serializes"))
    };
    let expected_version = after.map(|p| p.resource_version);
    NewOperation {
        plan_id,
        action_id: ctx.action_id,
        actor_user_id: ctx.actor_user_id,
        actor_kind: ctx.actor_kind,
        entity_type: EntityType::Point,
        entity_id: point_id,
        op_kind,
        before: to_val(before),
        after: to_val(after),
        expected_version,
    }
}

/// Read a single point (regardless of deleted_at) inside a transaction, for
/// capturing before-images. Returns None if no such row exists.
async fn fetch_point_in_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    plan_id: Uuid,
    point_id: Uuid,
) -> Result<Option<PlanPoint>, DomainError> {
    let row = sqlx::query(
        "SELECT id, plan_id, day_index, sort_order, name, address, amap_poi_id, \
                city, point_type, longitude, latitude, stay_minutes, tags, photos, note, \
                resource_version, created_by, created_at, updated_at, deleted_at \
         FROM plan_points WHERE id = $1 AND plan_id = $2",
    )
    .bind(point_id)
    .bind(plan_id)
    .fetch_optional(&mut **tx)
    .await
    .map_err(crate::map_db_err)?;
    match row {
        Some(r) => Ok(Some(map_row_to_plan_point(&r)?)),
        None => Ok(None),
    }
}

const INSERT_POINT_SQL: &str = "INSERT INTO plan_points (plan_id, day_index, sort_order, name, address, amap_poi_id, \
     city, point_type, longitude, latitude, stay_minutes, tags, note, created_by) \
     VALUES ($1, $2, \
       (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM plan_points \
        WHERE plan_id = $1 AND day_index = $2 AND deleted_at IS NULL), \
       $3, $4, $5, $6, $7, $8::DECIMAL, $9::DECIMAL, $10, $11::TEXT[], $12, $13) \
     RETURNING id, plan_id, day_index, sort_order, name, address, amap_poi_id, \
               city, point_type, longitude, latitude, stay_minutes, tags, photos, note, resource_version, created_by, \
               created_at, updated_at, deleted_at";

#[async_trait]
impl PointRepository for PgPointRepository {
    async fn create(
        &self,
        plan_id: Uuid,
        created_by: Uuid,
        req: &CreatePointRequest,
        ctx: &OpContext,
    ) -> Result<PlanPoint, DomainError> {
        let tags: Vec<String> = req.tags.clone().unwrap_or_default();
        let mut tx = self.pool.begin().await.map_err(crate::map_db_err)?;

        let row = sqlx::query(INSERT_POINT_SQL)
            .bind(plan_id)
            .bind(req.day_index)
            .bind(&req.name)
            .bind(&req.address)
            .bind(&req.amap_poi_id)
            .bind(&req.city)
            .bind(&req.point_type)
            .bind(req.longitude)
            .bind(req.latitude)
            .bind(req.stay_minutes)
            .bind(&tags)
            .bind(&req.note)
            .bind(created_by)
            .fetch_one(&mut *tx)
            .await
            .map_err(crate::map_db_err)?;
        let point = map_row_to_plan_point(&row)?;

        crate::op_log::insert_operation(
            &mut tx,
            &new_point_op(ctx, plan_id, point.id, OpKind::Create, None, Some(&point)),
        )
        .await?;

        tx.commit().await.map_err(crate::map_db_err)?;
        Ok(point)
    }

    async fn create_many(
        &self,
        plan_id: Uuid,
        created_by: Uuid,
        reqs: &[CreatePointRequest],
        ctx: &OpContext,
    ) -> Result<Vec<PlanPoint>, DomainError> {
        if reqs.is_empty() {
            return Ok(Vec::new());
        }

        let mut tx = self.pool.begin().await.map_err(crate::map_db_err)?;

        let mut created = Vec::with_capacity(reqs.len());
        // Sequential inserts inside one transaction: each INSERT's MAX(sort_order)+1
        // subquery sees rows inserted earlier in this same tx, so per-day sort_order
        // stays sequential across the batch.
        for req in reqs {
            let tags: Vec<String> = req.tags.clone().unwrap_or_default();

            let row = sqlx::query(INSERT_POINT_SQL)
                .bind(plan_id)
                .bind(req.day_index)
                .bind(&req.name)
                .bind(&req.address)
                .bind(&req.amap_poi_id)
                .bind(&req.city)
                .bind(&req.point_type)
                .bind(req.longitude)
                .bind(req.latitude)
                .bind(req.stay_minutes)
                .bind(&tags)
                .bind(&req.note)
                .bind(created_by)
                .fetch_one(&mut *tx)
                .await
                .map_err(crate::map_db_err)?;

            let point = map_row_to_plan_point(&row)?;
            crate::op_log::insert_operation(
                &mut tx,
                &new_point_op(ctx, plan_id, point.id, OpKind::Create, None, Some(&point)),
            )
            .await?;
            created.push(point);
        }

        tx.commit().await.map_err(crate::map_db_err)?;

        Ok(created)
    }

    async fn list_by_plan(&self, plan_id: Uuid) -> Result<Vec<PlanPoint>, DomainError> {
        let rows = sqlx::query(
            "SELECT id, plan_id, day_index, sort_order, name, address, amap_poi_id, \
                    city, point_type, longitude, latitude, stay_minutes, tags, photos, note, resource_version, created_by, \
                    created_at, updated_at, deleted_at \
             FROM plan_points \
             WHERE plan_id = $1 AND deleted_at IS NULL \
             ORDER BY day_index, sort_order",
        )
        .bind(plan_id)
        .fetch_all(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        rows.iter()
            .map(map_row_to_plan_point)
            .collect::<Result<Vec<_>, _>>()
    }

    async fn update(
        &self,
        plan_id: Uuid,
        point_id: Uuid,
        req: &UpdatePointRequest,
        client_version: Option<i32>,
        ctx: &OpContext,
    ) -> Result<PlanPoint, DomainError> {
        let mut tx = self.pool.begin().await.map_err(crate::map_db_err)?;

        // before-image for the op-log; None if the row is already gone.
        let before = fetch_point_in_tx(&mut tx, plan_id, point_id).await?;

        // Optimistic lock: when a client_version is supplied, guard the write with
        // `AND resource_version = $15` so a stale write affects 0 rows. Always bump
        // resource_version on success so collab clients observe monotonic versions.
        let version_predicate = if client_version.is_some() {
            " AND resource_version = $15"
        } else {
            ""
        };
        let sql = format!(
            "UPDATE plan_points SET \
                name = COALESCE($1, name), \
                address = COALESCE($2, address), \
                amap_poi_id = COALESCE($3, amap_poi_id), \
                city = COALESCE($4, city), \
                point_type = COALESCE($5, point_type), \
                longitude = COALESCE($6::DECIMAL, longitude), \
                latitude = COALESCE($7::DECIMAL, latitude), \
                stay_minutes = COALESCE($8, stay_minutes), \
                tags = COALESCE($9::TEXT[], tags), \
                day_index = COALESCE($10, day_index), \
                sort_order = CASE \
                    WHEN $10 IS NOT NULL AND $10 <> day_index \
                    THEN COALESCE((SELECT MAX(p2.sort_order) + 1 FROM plan_points p2 \
                                   WHERE p2.plan_id = $14 AND p2.day_index = $10 \
                                     AND p2.deleted_at IS NULL AND p2.id <> $13), 0) \
                    ELSE sort_order END, \
                note = COALESCE($11, note), \
                photos = COALESCE($12, photos), \
                resource_version = resource_version + 1, \
                updated_at = NOW() \
             WHERE id = $13 AND plan_id = $14 AND deleted_at IS NULL{version_predicate} \
             RETURNING id, plan_id, day_index, sort_order, name, address, amap_poi_id, \
                       city, point_type, longitude, latitude, stay_minutes, tags, photos, note, \
                       resource_version, created_by, created_at, updated_at, deleted_at"
        );

        let mut query = sqlx::query(&sql)
            .bind(&req.name)
            .bind(&req.address)
            .bind(&req.amap_poi_id)
            .bind(&req.city)
            .bind(&req.point_type)
            .bind(req.longitude)
            .bind(req.latitude)
            .bind(req.stay_minutes)
            .bind(&req.tags)
            .bind(req.day_index)
            .bind(&req.note)
            .bind(&req.photos)
            .bind(point_id)
            .bind(plan_id);
        if let Some(v) = client_version {
            query = query.bind(v);
        }

        let row = query
            .fetch_optional(&mut *tx)
            .await
            .map_err(crate::map_db_err)?;

        let updated = match row {
            Some(row) => map_row_to_plan_point(&row)?,
            // A version-checked write that hits 0 rows is a lost optimistic-lock
            // race; an unchecked write that hits 0 rows means the row is gone.
            None if client_version.is_some() => return Err(DomainError::VersionConflict),
            None => return Err(DomainError::NotFound("point not found".into())),
        };

        crate::op_log::insert_operation(
            &mut tx,
            &new_point_op(
                ctx,
                plan_id,
                point_id,
                OpKind::Update,
                before.as_ref(),
                Some(&updated),
            ),
        )
        .await?;

        tx.commit().await.map_err(crate::map_db_err)?;
        Ok(updated)
    }

    async fn append_photos(
        &self,
        plan_id: Uuid,
        point_id: Uuid,
        urls: &[String],
        ctx: &OpContext,
    ) -> Result<PlanPoint, DomainError> {
        let mut tx = self.pool.begin().await.map_err(crate::map_db_err)?;

        let before = fetch_point_in_tx(&mut tx, plan_id, point_id).await?;

        let row = sqlx::query(
            "UPDATE plan_points SET photos = array_cat(photos, $1), \
                    resource_version = resource_version + 1, updated_at = NOW() \
             WHERE id = $2 AND plan_id = $3 AND deleted_at IS NULL \
             RETURNING id, plan_id, day_index, sort_order, name, address, amap_poi_id, \
                       city, point_type, longitude, latitude, stay_minutes, tags, photos, note, \
                       resource_version, created_by, created_at, updated_at, deleted_at",
        )
        .bind(urls)
        .bind(point_id)
        .bind(plan_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(crate::map_db_err)?
        .ok_or_else(|| DomainError::NotFound("point not found".into()))?;

        let updated = map_row_to_plan_point(&row)?;

        crate::op_log::insert_operation(
            &mut tx,
            &new_point_op(
                ctx,
                plan_id,
                point_id,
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
        point_id: Uuid,
        ctx: &OpContext,
    ) -> Result<(), DomainError> {
        // Soft delete does NOT trigger the FK `ON DELETE CASCADE` (no row is
        // actually removed), so we must soft-delete the referencing connections
        // ourselves. Do both in one transaction so a point can never survive with
        // orphaned live connections (or vice versa) on a partial failure.
        let mut tx = self.pool.begin().await.map_err(crate::map_db_err)?;

        let before_point = fetch_point_in_tx(&mut tx, plan_id, point_id).await?;

        // Scope by plan_id so a caller authorized on one plan cannot delete another
        // plan's point by supplying a foreign point_id.
        let result = sqlx::query(
            "UPDATE plan_points SET deleted_at = NOW() \
             WHERE id = $1 AND plan_id = $2 AND deleted_at IS NULL",
        )
        .bind(point_id)
        .bind(plan_id)
        .execute(&mut *tx)
        .await
        .map_err(crate::map_db_err)?;

        if result.rows_affected() == 0 {
            return Err(DomainError::NotFound("point not found".into()));
        }

        // Capture FULL snapshots of live connections referencing this point BEFORE
        // cascading, so each op-log `before` image reflects the true pre-delete
        // state (deleted_at = NULL). Reading after the cascade would record
        // deleted_at = <timestamp>, defeating undo.
        let conn_id_rows = sqlx::query(
            "SELECT id FROM plan_connections \
             WHERE plan_id = $1 AND deleted_at IS NULL \
               AND (from_point_id = $2 OR to_point_id = $2)",
        )
        .bind(plan_id)
        .bind(point_id)
        .fetch_all(&mut *tx)
        .await
        .map_err(crate::map_db_err)?;

        let mut before_conns: Vec<domain::plan_connection::PlanConnection> =
            Vec::with_capacity(conn_id_rows.len());
        for cr in &conn_id_rows {
            let conn_id: Uuid = cr.try_get("id").map_err(crate::map_db_err)?;
            if let Some(conn) =
                crate::connection_repo::fetch_connection_in_tx(&mut tx, plan_id, conn_id).await?
            {
                before_conns.push(conn);
            }
        }

        // Soft-delete every live connection that references this point on either
        // endpoint, mirroring the CASCADE the collab handler assumes so reconnect
        // init never reloads connections to a deleted point.
        sqlx::query(
            "UPDATE plan_connections SET deleted_at = NOW() \
             WHERE plan_id = $1 AND deleted_at IS NULL \
               AND (from_point_id = $2 OR to_point_id = $2)",
        )
        .bind(plan_id)
        .bind(point_id)
        .execute(&mut *tx)
        .await
        .map_err(crate::map_db_err)?;

        // One delete op per cascaded connection using the pre-cascade snapshot.
        // These get lower seq values than the point-delete op below, so reverse-seq
        // undo restores the point first (making endpoints live) before restoring
        // connections — avoiding the F3 endpoint guard skipping them.
        for bc in &before_conns {
            crate::op_log::insert_operation(
                &mut tx,
                &crate::connection_repo::new_connection_op(
                    ctx,
                    plan_id,
                    bc.id,
                    OpKind::Delete,
                    Some(bc),
                    None,
                ),
            )
            .await?;
        }
        // Point delete op (before = the live point, after = None). Placed after
        // cascade connection ops so it receives a higher seq and is undone first.
        if let Some(bp) = &before_point {
            crate::op_log::insert_operation(
                &mut tx,
                &new_point_op(ctx, plan_id, point_id, OpKind::Delete, Some(bp), None),
            )
            .await?;
        }

        tx.commit().await.map_err(crate::map_db_err)?;

        Ok(())
    }

    async fn reorder(
        &self,
        plan_id: Uuid,
        ordered_ids: &[Uuid],
        ctx: &OpContext,
    ) -> Result<(), DomainError> {
        let mut tx = self.pool.begin().await.map_err(crate::map_db_err)?;

        for (idx, point_id) in ordered_ids.iter().enumerate() {
            let new_order = idx as i32;
            // Read before-image up front; only used if the UPDATE actually fires.
            let before = fetch_point_in_tx(&mut tx, plan_id, *point_id).await?;
            // Only update (and bump resource_version / record op) when sort_order
            // actually changes; points already at the target position are skipped.
            let row = sqlx::query(
                "UPDATE plan_points SET sort_order = $1, resource_version = resource_version + 1, \
                    updated_at = NOW() \
                 WHERE id = $2 AND plan_id = $3 AND deleted_at IS NULL AND sort_order <> $1 \
                 RETURNING id, plan_id, day_index, sort_order, name, address, amap_poi_id, \
                           city, point_type, longitude, latitude, stay_minutes, tags, photos, note, \
                           resource_version, created_by, created_at, updated_at, deleted_at",
            )
            .bind(new_order)
            .bind(point_id)
            .bind(plan_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(crate::map_db_err)?;
            if let (Some(row), Some(before)) = (row, before) {
                let after = map_row_to_plan_point(&row)?;
                crate::op_log::insert_operation(
                    &mut tx,
                    &new_point_op(
                        ctx,
                        plan_id,
                        *point_id,
                        OpKind::Update,
                        Some(&before),
                        Some(&after),
                    ),
                )
                .await?;
            }
        }

        tx.commit().await.map_err(crate::map_db_err)?;

        Ok(())
    }

    async fn restore_point(
        &self,
        plan_id: Uuid,
        point_id: Uuid,
        snapshot: &serde_json::Value,
    ) -> Result<PlanPoint, DomainError> {
        // Deserialize the snapshot into a PlanPoint so we can bind each business
        // column by name. The snapshot was originally produced via
        // `serde_json::to_value(&plan_point)`, so every field is present.
        let snap: PlanPoint = serde_json::from_value(snapshot.clone()).map_err(|e| {
            DomainError::Internal(format!("failed to deserialize point snapshot: {e}"))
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
        .bind(point_id)
        .bind(plan_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(crate::map_db_err)?
        .ok_or_else(|| DomainError::NotFound("point not found for restore".into()))?;

        map_row_to_plan_point(&row)
    }

    async fn remove_point_for_undo(
        &self,
        plan_id: Uuid,
        point_id: Uuid,
    ) -> Result<(), DomainError> {
        let result = sqlx::query(
            "UPDATE plan_points SET deleted_at = NOW(), resource_version = resource_version + 1 \
             WHERE id = $1 AND plan_id = $2",
        )
        .bind(point_id)
        .bind(plan_id)
        .execute(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        if result.rows_affected() == 0 {
            return Err(DomainError::NotFound(
                "point not found for undo removal".into(),
            ));
        }
        Ok(())
    }
}
