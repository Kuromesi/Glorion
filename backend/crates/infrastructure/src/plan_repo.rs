use async_trait::async_trait;
use chrono::{DateTime, Utc};
use sqlx::postgres::PgRow;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use domain::error::DomainError;
use domain::pagination::{PaginatedResult, PaginationInfo, PaginationParams};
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

fn visibility_to_str(v: PlanVisibility) -> &'static str {
    match v {
        PlanVisibility::Private => "private",
        PlanVisibility::Shared => "shared",
        PlanVisibility::Public => "public",
    }
}

fn str_to_visibility(s: &str) -> Result<PlanVisibility, DomainError> {
    match s {
        "private" => Ok(PlanVisibility::Private),
        "shared" => Ok(PlanVisibility::Shared),
        "public" => Ok(PlanVisibility::Public),
        other => Err(DomainError::Internal(format!(
            "unknown visibility value: {other}"
        ))),
    }
}

fn map_row_to_trip_plan(row: &PgRow) -> Result<TripPlan, DomainError> {
    let vis_str: String = row
        .try_get("visibility")
        .map_err(|e| DomainError::Internal(e.to_string()))?;
    let visibility = str_to_visibility(&vis_str)?;

    Ok(TripPlan {
        id: row
            .try_get("id")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        owner_id: row
            .try_get("owner_id")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        title: row
            .try_get("title")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        destination_city: row
            .try_get("destination_city")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        start_date: row
            .try_get("start_date")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        end_date: row
            .try_get("end_date")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        description: row
            .try_get("description")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        visibility,
        cover_image_url: row
            .try_get("cover_image_url")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        day_count: row
            .try_get("day_count")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        version: row
            .try_get("version")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        published_at: row
            .try_get::<Option<DateTime<Utc>>, _>("published_at")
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
impl PlanRepository for PgPlanRepository {
    async fn create(
        &self,
        owner_id: Uuid,
        req: &CreatePlanRequest,
    ) -> Result<TripPlan, DomainError> {
        let row = sqlx::query(
            "INSERT INTO trip_plans (owner_id, title, destination_city, start_date, end_date, description, day_count) \
             VALUES ($1, $2, $3, $4, $5, $6, $7) \
             RETURNING id, owner_id, title, destination_city, start_date, end_date, description, \
                       visibility::TEXT as visibility, cover_image_url, day_count, version, published_at, \
                       created_at, updated_at, deleted_at",
        )
        .bind(owner_id)
        .bind(&req.title)
        .bind(&req.destination_city)
        .bind(req.start_date)
        .bind(req.end_date)
        .bind(&req.description)
        .bind(req.day_count.unwrap_or(1))
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Internal(e.to_string()))?;

        map_row_to_trip_plan(&row)
    }

    async fn find_by_id(&self, id: Uuid) -> Result<Option<TripPlan>, DomainError> {
        let row = sqlx::query(
            "SELECT id, owner_id, title, destination_city, start_date, end_date, description, \
                    visibility::TEXT as visibility, cover_image_url, day_count, version, published_at, \
                    created_at, updated_at, deleted_at \
             FROM trip_plans WHERE id = $1",
        )
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(|e| DomainError::Internal(e.to_string()))?;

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
        .map_err(|e| DomainError::Internal(e.to_string()))?;

        let rows = sqlx::query(
            "SELECT id, owner_id, title, destination_city, start_date, end_date, description, \
                    visibility::TEXT as visibility, cover_image_url, day_count, version, published_at, \
                    created_at, updated_at, deleted_at \
             FROM trip_plans WHERE owner_id = $1 AND deleted_at IS NULL \
             ORDER BY created_at DESC LIMIT $2 OFFSET $3",
        )
        .bind(owner_id)
        .bind(params.limit())
        .bind(params.offset())
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Internal(e.to_string()))?;

        let items: Vec<TripPlan> = rows
            .iter()
            .map(map_row_to_trip_plan)
            .collect::<Result<Vec<_>, _>>()?;

        Ok(PaginatedResult {
            items,
            pagination: PaginationInfo::new(params.page, params.limit(), total),
        })
    }

    async fn update(
        &self,
        id: Uuid,
        req: &UpdatePlanRequest,
    ) -> Result<TripPlan, DomainError> {
        // Build dynamic update query
        let mut sets: Vec<String> = vec!["updated_at = NOW()".to_string()];
        let mut param_idx = 2u32; // $1 is id

        if req.title.is_some() {
            sets.push(format!("title = ${param_idx}"));
            param_idx += 1;
        }
        if req.destination_city.is_some() {
            sets.push(format!("destination_city = ${param_idx}"));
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
        // Always bump version
        sets.push(format!("version = version + 1"));

        let set_clause = sets.join(", ");
        let sql = format!(
            "UPDATE trip_plans SET {set_clause} WHERE id = $1 AND version = ${param_idx} \
             RETURNING id, owner_id, title, destination_city, start_date, end_date, description, \
                       visibility::TEXT as visibility, cover_image_url, day_count, version, published_at, \
                       created_at, updated_at, deleted_at"
        );

        let mut query = sqlx::query(&sql).bind(id);

        if let Some(ref title) = req.title {
            query = query.bind(title);
        }
        if let Some(ref city) = req.destination_city {
            query = query.bind(city);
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
        query = query.bind(req.version);

        let row = query
            .fetch_optional(&self.pool)
            .await
            .map_err(|e| DomainError::Internal(e.to_string()))?
            .ok_or(DomainError::VersionConflict)?;

        map_row_to_trip_plan(&row)
    }

    async fn list_public(
        &self,
        params: &PaginationParams,
        city: Option<&str>,
    ) -> Result<PaginatedResult<TripPlan>, DomainError> {
        let (count_sql, query_sql) = if city.is_some() {
            (
                "SELECT COUNT(*) FROM trip_plans WHERE visibility::TEXT = 'public' AND deleted_at IS NULL AND destination_city = $1",
                "SELECT id, owner_id, title, destination_city, start_date, end_date, description, \
                        visibility::TEXT as visibility, cover_image_url, day_count, version, published_at, \
                        created_at, updated_at, deleted_at \
                 FROM trip_plans WHERE visibility::TEXT = 'public' AND deleted_at IS NULL AND destination_city = $1 \
                 ORDER BY published_at DESC NULLS LAST LIMIT $2 OFFSET $3",
            )
        } else {
            (
                "SELECT COUNT(*) FROM trip_plans WHERE visibility::TEXT = 'public' AND deleted_at IS NULL",
                "SELECT id, owner_id, title, destination_city, start_date, end_date, description, \
                        visibility::TEXT as visibility, cover_image_url, day_count, version, published_at, \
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
                .map_err(|e| DomainError::Internal(e.to_string()))?
        } else {
            sqlx::query_scalar(count_sql)
                .fetch_one(&self.pool)
                .await
                .map_err(|e| DomainError::Internal(e.to_string()))?
        };

        let rows = if let Some(city_val) = city {
            sqlx::query(query_sql)
                .bind(city_val)
                .bind(params.limit())
                .bind(params.offset())
                .fetch_all(&self.pool)
                .await
                .map_err(|e| DomainError::Internal(e.to_string()))?
        } else {
            sqlx::query(query_sql)
                .bind(params.limit())
                .bind(params.offset())
                .fetch_all(&self.pool)
                .await
                .map_err(|e| DomainError::Internal(e.to_string()))?
        };

        let items: Vec<TripPlan> = rows
            .iter()
            .map(map_row_to_trip_plan)
            .collect::<Result<Vec<_>, _>>()?;

        Ok(PaginatedResult {
            items,
            pagination: PaginationInfo::new(params.page, params.limit(), total),
        })
    }

    async fn soft_delete(&self, id: Uuid) -> Result<(), DomainError> {
        sqlx::query("UPDATE trip_plans SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL")
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(|e| DomainError::Internal(e.to_string()))?;

        Ok(())
    }
}
