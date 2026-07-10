use async_trait::async_trait;
use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use sqlx::postgres::PgRow;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use domain::error::DomainError;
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

fn map_row_to_plan_point(row: &PgRow) -> Result<PlanPoint, DomainError> {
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
    ) -> Result<PlanPoint, DomainError> {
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
            .fetch_one(&self.pool)
            .await
            .map_err(crate::map_db_err)?;

        map_row_to_plan_point(&row)
    }

    async fn create_many(
        &self,
        plan_id: Uuid,
        created_by: Uuid,
        reqs: &[CreatePointRequest],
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

            created.push(map_row_to_plan_point(&row)?);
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
    ) -> Result<PlanPoint, DomainError> {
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
            .fetch_optional(&self.pool)
            .await
            .map_err(crate::map_db_err)?;

        match row {
            Some(row) => map_row_to_plan_point(&row),
            // A version-checked write that hits 0 rows is a lost optimistic-lock
            // race; an unchecked write that hits 0 rows means the row is gone.
            None if client_version.is_some() => Err(DomainError::VersionConflict),
            None => Err(DomainError::NotFound("point not found".into())),
        }
    }

    async fn append_photos(
        &self,
        plan_id: Uuid,
        point_id: Uuid,
        urls: &[String],
    ) -> Result<PlanPoint, DomainError> {
        let row = sqlx::query(
            "UPDATE plan_points SET photos = array_cat(photos, $1), updated_at = NOW() \
             WHERE id = $2 AND plan_id = $3 AND deleted_at IS NULL \
             RETURNING id, plan_id, day_index, sort_order, name, address, amap_poi_id, \
                       city, point_type, longitude, latitude, stay_minutes, tags, photos, note, \
                       resource_version, created_by, created_at, updated_at, deleted_at",
        )
        .bind(urls)
        .bind(point_id)
        .bind(plan_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(crate::map_db_err)?
        .ok_or_else(|| DomainError::NotFound("point not found".into()))?;

        map_row_to_plan_point(&row)
    }

    async fn delete(&self, plan_id: Uuid, point_id: Uuid) -> Result<(), DomainError> {
        // Soft delete does NOT trigger the FK `ON DELETE CASCADE` (no row is
        // actually removed), so we must soft-delete the referencing connections
        // ourselves. Do both in one transaction so a point can never survive with
        // orphaned live connections (or vice versa) on a partial failure.
        let mut tx = self.pool.begin().await.map_err(crate::map_db_err)?;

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

        tx.commit().await.map_err(crate::map_db_err)?;

        Ok(())
    }

    async fn reorder(&self, plan_id: Uuid, ordered_ids: &[Uuid]) -> Result<(), DomainError> {
        let mut tx = self.pool.begin().await.map_err(crate::map_db_err)?;

        for (idx, point_id) in ordered_ids.iter().enumerate() {
            sqlx::query(
                "UPDATE plan_points SET sort_order = $1, \
                    resource_version = resource_version + 1, updated_at = NOW() \
                 WHERE id = $2 AND plan_id = $3 AND deleted_at IS NULL",
            )
            .bind(idx as i32)
            .bind(point_id)
            .bind(plan_id)
            .execute(&mut *tx)
            .await
            .map_err(crate::map_db_err)?;
        }

        tx.commit().await.map_err(crate::map_db_err)?;

        Ok(())
    }
}
