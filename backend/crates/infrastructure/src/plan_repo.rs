use async_trait::async_trait;
use chrono::{DateTime, Utc};
use sqlx::postgres::PgRow;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use domain::error::DomainError;
use domain::pagination::{PaginatedResult, PaginationInfo, PaginationParams};
use domain::plan_operation::{EntityType, NewOperation, OpContext, OpKind};
use domain::trip_plan::{CreatePlanRequest, PlanVisibility, TripPlan, UpdatePlanRequest};

use application::ports::PlanRepository;

pub struct PgPlanRepository {
    pool: PgPool,
}

impl PgPlanRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

pub(crate) fn visibility_to_str(v: PlanVisibility) -> &'static str {
    match v {
        PlanVisibility::Private => "private",
        PlanVisibility::Friends => "friends",
        PlanVisibility::Public => "public",
    }
}

fn str_to_visibility(s: &str) -> Result<PlanVisibility, DomainError> {
    match s {
        "private" => Ok(PlanVisibility::Private),
        "friends" => Ok(PlanVisibility::Friends),
        // 兼容历史脏数据:迁移前的 'shared' 也解析为 Friends
        "shared" => Ok(PlanVisibility::Friends),
        "public" => Ok(PlanVisibility::Public),
        other => Err(DomainError::Internal(format!(
            "unknown visibility value: {other}"
        ))),
    }
}

pub(crate) fn map_row_to_trip_plan(row: &PgRow) -> Result<TripPlan, DomainError> {
    let vis_str: String = row.try_get("visibility").map_err(crate::map_db_err)?;
    let visibility = str_to_visibility(&vis_str)?;

    Ok(TripPlan {
        id: row.try_get("id").map_err(crate::map_db_err)?,
        owner_id: row.try_get("owner_id").map_err(crate::map_db_err)?,
        title: row.try_get("title").map_err(crate::map_db_err)?,
        cities: row.try_get("cities").map_err(crate::map_db_err)?,
        start_date: row.try_get("start_date").map_err(crate::map_db_err)?,
        end_date: row.try_get("end_date").map_err(crate::map_db_err)?,
        description: row.try_get("description").map_err(crate::map_db_err)?,
        visibility,
        cover_image_url: row.try_get("cover_image_url").map_err(crate::map_db_err)?,
        day_count: row.try_get("day_count").map_err(crate::map_db_err)?,
        resource_version: row.try_get("resource_version").map_err(crate::map_db_err)?,
        published_at: row
            .try_get::<Option<DateTime<Utc>>, _>("published_at")
            .map_err(crate::map_db_err)?,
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

fn new_plan_op(
    ctx: &OpContext,
    plan_id: Uuid,
    op_kind: OpKind,
    before: Option<&TripPlan>,
    after: Option<&TripPlan>,
) -> NewOperation {
    let to_val = |p: Option<&TripPlan>| {
        p.map(|p| serde_json::to_value(p).expect("TripPlan serializes"))
    };
    NewOperation {
        plan_id,
        action_id: ctx.action_id,
        actor_user_id: ctx.actor_user_id,
        actor_kind: ctx.actor_kind,
        entity_type: EntityType::Plan,
        entity_id: plan_id,
        op_kind,
        before: to_val(before),
        after: to_val(after),
        expected_version: after.map(|p| p.resource_version),
    }
}

async fn fetch_plan_in_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    id: Uuid,
) -> Result<Option<TripPlan>, DomainError> {
    let row = sqlx::query(
        "SELECT id, owner_id, title, cities, start_date, end_date, description, \
                visibility::TEXT as visibility, cover_image_url, day_count, resource_version, published_at, \
                created_at, updated_at, deleted_at \
         FROM trip_plans WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(&mut **tx)
    .await
    .map_err(crate::map_db_err)?;
    match row {
        Some(r) => Ok(Some(map_row_to_trip_plan(&r)?)),
        None => Ok(None),
    }
}

#[async_trait]
impl PlanRepository for PgPlanRepository {
    async fn create(
        &self,
        owner_id: Uuid,
        req: &CreatePlanRequest,
    ) -> Result<TripPlan, DomainError> {
        let row = sqlx::query(
            "INSERT INTO trip_plans (owner_id, title, start_date, end_date, description, day_count) \
             VALUES ($1, $2, $3, $4, $5, $6) \
             RETURNING id, owner_id, title, cities, start_date, end_date, description, \
                       visibility::TEXT as visibility, cover_image_url, day_count, resource_version, published_at, \
                       created_at, updated_at, deleted_at",
        )
        .bind(owner_id)
        .bind(&req.title)
        .bind(req.start_date)
        .bind(req.end_date)
        .bind(&req.description)
        .bind(req.day_count.unwrap_or(1))
        .fetch_one(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        map_row_to_trip_plan(&row)
    }

    async fn find_by_id(&self, id: Uuid) -> Result<Option<TripPlan>, DomainError> {
        let row = sqlx::query(
            "SELECT id, owner_id, title, cities, start_date, end_date, description, \
                    visibility::TEXT as visibility, cover_image_url, day_count, resource_version, published_at, \
                    created_at, updated_at, deleted_at \
             FROM trip_plans WHERE id = $1",
        )
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(crate::map_db_err)?;

        match row {
            Some(r) => Ok(Some(map_row_to_trip_plan(&r)?)),
            None => Ok(None),
        }
    }

    async fn list_by_owner(
        &self,
        owner_id: Uuid,
        params: &PaginationParams,
    ) -> Result<PaginatedResult<TripPlan>, DomainError> {
        let total: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM trip_plans WHERE owner_id = $1 AND deleted_at IS NULL",
        )
        .bind(owner_id)
        .fetch_one(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        let rows = sqlx::query(
            "SELECT id, owner_id, title, cities, start_date, end_date, description, \
                    visibility::TEXT as visibility, cover_image_url, day_count, resource_version, published_at, \
                    created_at, updated_at, deleted_at \
             FROM trip_plans WHERE owner_id = $1 AND deleted_at IS NULL \
             ORDER BY created_at DESC LIMIT $2 OFFSET $3",
        )
        .bind(owner_id)
        .bind(params.limit())
        .bind(params.offset())
        .fetch_all(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        let items: Vec<TripPlan> = rows
            .iter()
            .map(map_row_to_trip_plan)
            .collect::<Result<Vec<_>, _>>()?;

        Ok(PaginatedResult {
            items,
            pagination: PaginationInfo::new(params.page(), params.limit(), total),
        })
    }

    async fn update(
        &self,
        id: Uuid,
        req: &UpdatePlanRequest,
        ctx: &OpContext,
    ) -> Result<TripPlan, DomainError> {
        let mut tx = self.pool.begin().await.map_err(crate::map_db_err)?;

        let before = fetch_plan_in_tx(&mut tx, id).await?;

        // Build dynamic update query
        let mut sets: Vec<String> = vec!["updated_at = NOW()".to_string()];
        let mut param_idx = 2u32; // $1 is id

        if req.title.is_some() {
            sets.push(format!("title = ${param_idx}"));
            param_idx += 1;
        }
        if req.start_date.is_some() {
            sets.push(format!("start_date = ${param_idx}"));
            param_idx += 1;
        }
        if req.end_date.is_some() {
            sets.push(format!("end_date = ${param_idx}"));
            param_idx += 1;
        }
        if req.description.is_some() {
            sets.push(format!("description = ${param_idx}"));
            param_idx += 1;
        }
        if req.visibility.is_some() {
            sets.push(format!("visibility = ${param_idx}::plan_visibility"));
            param_idx += 1;
        }
        if req.day_count.is_some() {
            sets.push(format!("day_count = ${param_idx}"));
            param_idx += 1;
        }
        // Always bump resource_version
        sets.push("resource_version = resource_version + 1".to_string());

        let set_clause = sets.join(", ");
        let sql = format!(
            "UPDATE trip_plans SET {set_clause} WHERE id = $1 AND resource_version = ${param_idx} \
             RETURNING id, owner_id, title, cities, start_date, end_date, description, \
                       visibility::TEXT as visibility, cover_image_url, day_count, resource_version, published_at, \
                       created_at, updated_at, deleted_at"
        );

        let mut query = sqlx::query(&sql).bind(id);

        if let Some(ref title) = req.title {
            query = query.bind(title);
        }
        if let Some(ref sd) = req.start_date {
            query = query.bind(*sd);
        }
        if let Some(ref ed) = req.end_date {
            query = query.bind(*ed);
        }
        if let Some(ref desc) = req.description {
            query = query.bind(desc.as_deref());
        }
        if let Some(vis) = req.visibility {
            query = query.bind(visibility_to_str(vis));
        }
        if let Some(dc) = req.day_count {
            query = query.bind(dc);
        }
        query = query.bind(req.resource_version);

        let row = query
            .fetch_optional(&mut *tx)
            .await
            .map_err(crate::map_db_err)?
            .ok_or(DomainError::VersionConflict)?;

        let updated = map_row_to_trip_plan(&row)?;

        crate::op_log::insert_operation(
            &mut tx,
            &new_plan_op(ctx, id, OpKind::Update, before.as_ref(), Some(&updated)),
        )
        .await?;

        tx.commit().await.map_err(crate::map_db_err)?;
        Ok(updated)
    }

    async fn list_public(
        &self,
        params: &PaginationParams,
        city: Option<&str>,
    ) -> Result<PaginatedResult<TripPlan>, DomainError> {
        let (count_sql, query_sql) = if city.is_some() {
            (
                "SELECT COUNT(*) FROM trip_plans WHERE visibility = 'public' AND deleted_at IS NULL AND cities @> ARRAY[$1]",
                "SELECT id, owner_id, title, cities, start_date, end_date, description, \
                        visibility::TEXT as visibility, cover_image_url, day_count, resource_version, published_at, \
                        created_at, updated_at, deleted_at \
                 FROM trip_plans WHERE visibility = 'public' AND deleted_at IS NULL AND cities @> ARRAY[$1] \
                 ORDER BY published_at DESC NULLS LAST LIMIT $2 OFFSET $3",
            )
        } else {
            (
                "SELECT COUNT(*) FROM trip_plans WHERE visibility::TEXT = 'public' AND deleted_at IS NULL",
                "SELECT id, owner_id, title, cities, start_date, end_date, description, \
                        visibility::TEXT as visibility, cover_image_url, day_count, resource_version, published_at, \
                        created_at, updated_at, deleted_at \
                 FROM trip_plans WHERE visibility::TEXT = 'public' AND deleted_at IS NULL \
                 ORDER BY published_at DESC NULLS LAST LIMIT $1 OFFSET $2",
            )
        };

        let total: i64 = if let Some(city_val) = city {
            sqlx::query_scalar(count_sql)
                .bind(city_val)
                .fetch_one(&self.pool)
                .await
                .map_err(crate::map_db_err)?
        } else {
            sqlx::query_scalar(count_sql)
                .fetch_one(&self.pool)
                .await
                .map_err(crate::map_db_err)?
        };

        let rows = if let Some(city_val) = city {
            sqlx::query(query_sql)
                .bind(city_val)
                .bind(params.limit())
                .bind(params.offset())
                .fetch_all(&self.pool)
                .await
                .map_err(crate::map_db_err)?
        } else {
            sqlx::query(query_sql)
                .bind(params.limit())
                .bind(params.offset())
                .fetch_all(&self.pool)
                .await
                .map_err(crate::map_db_err)?
        };

        let items: Vec<TripPlan> = rows
            .iter()
            .map(map_row_to_trip_plan)
            .collect::<Result<Vec<_>, _>>()?;

        Ok(PaginatedResult {
            items,
            pagination: PaginationInfo::new(params.page(), params.limit(), total),
        })
    }

    async fn update_cities(&self, plan_id: Uuid, cities: &[String]) -> Result<(), DomainError> {
        sqlx::query("UPDATE trip_plans SET cities = $2, updated_at = NOW() WHERE id = $1")
            .bind(plan_id)
            .bind(cities)
            .execute(&self.pool)
            .await
            .map_err(crate::map_db_err)?;
        Ok(())
    }

    async fn soft_delete(&self, id: Uuid, ctx: &OpContext) -> Result<(), DomainError> {
        let mut tx = self.pool.begin().await.map_err(crate::map_db_err)?;

        let before = fetch_plan_in_tx(&mut tx, id).await?;

        sqlx::query(
            "UPDATE trip_plans SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL",
        )
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(crate::map_db_err)?;

        if let Some(bp) = &before {
            crate::op_log::insert_operation(
                &mut tx,
                &new_plan_op(ctx, id, OpKind::Delete, Some(bp), None),
            )
            .await?;
        }

        tx.commit().await.map_err(crate::map_db_err)?;
        Ok(())
    }

    async fn list_by_owner_visibility(
        &self,
        owner_id: Uuid,
        visibilities: &[PlanVisibility],
    ) -> Result<Vec<TripPlan>, DomainError> {
        let vis: Vec<String> = visibilities
            .iter()
            .map(|v| visibility_to_str(*v).to_string())
            .collect();
        let rows = sqlx::query(
            "SELECT id, owner_id, title, cities, start_date, end_date, description, \
                    visibility::TEXT as visibility, cover_image_url, day_count, resource_version, \
                    published_at, created_at, updated_at, deleted_at \
             FROM trip_plans \
             WHERE owner_id = $1 AND deleted_at IS NULL AND visibility::TEXT = ANY($2) \
             ORDER BY published_at DESC NULLS LAST, created_at DESC",
        )
        .bind(owner_id)
        .bind(&vis)
        .fetch_all(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        rows.iter().map(map_row_to_trip_plan).collect()
    }

    async fn restore_plan(
        &self,
        plan_id: Uuid,
        snapshot: &serde_json::Value,
    ) -> Result<TripPlan, DomainError> {
        let snap: TripPlan = serde_json::from_value(snapshot.clone()).map_err(|e| {
            DomainError::Internal(format!("failed to deserialize plan snapshot: {e}"))
        })?;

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
        .bind(visibility_to_str(snap.visibility))
        .bind(&snap.cover_image_url)
        .bind(snap.day_count)
        .bind(plan_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(crate::map_db_err)?
        .ok_or_else(|| DomainError::NotFound("plan not found for restore".into()))?;

        map_row_to_trip_plan(&row)
    }
}
