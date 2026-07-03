use async_trait::async_trait;
use chrono::{DateTime, Utc};
use sqlx::postgres::PgRow;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use application::ports::RouteRepository;
use domain::error::DomainError;
use domain::plan_route::{PlanRoute, RouteCalculationResult, RouteMode};

pub struct PgRouteRepository {
    pool: PgPool,
}

impl PgRouteRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

fn map_row_to_plan_route(row: &PgRow) -> Result<PlanRoute, DomainError> {
    let mode_str: String = row
        .try_get("mode")
        .map_err(|e| DomainError::Internal(e.to_string()))?;
    let mode = RouteMode::from_str(&mode_str)
        .ok_or_else(|| DomainError::Internal(format!("unknown route mode: {mode_str}")))?;

    Ok(PlanRoute {
        id: row
            .try_get("id")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        plan_id: row
            .try_get("plan_id")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        day_index: row
            .try_get("day_index")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        mode,
        provider: row
            .try_get("provider")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        distance_meters: row
            .try_get("distance_meters")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        duration_seconds: row
            .try_get("duration_seconds")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        polyline: row
            .try_get("polyline")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        steps: row
            .try_get("steps")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        raw_snapshot: row
            .try_get("raw_snapshot")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        created_at: row
            .try_get::<DateTime<Utc>, _>("created_at")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        deleted_at: row
            .try_get::<Option<DateTime<Utc>>, _>("deleted_at")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
    })
}

#[async_trait]
impl RouteRepository for PgRouteRepository {
    async fn save(
        &self,
        plan_id: Uuid,
        day_index: i32,
        mode: RouteMode,
        result: &RouteCalculationResult,
        raw: &serde_json::Value,
    ) -> Result<PlanRoute, DomainError> {
        let polyline_json = serde_json::to_value(&result.polyline)
            .map_err(|e| DomainError::Internal(e.to_string()))?;
        let steps_json = serde_json::to_value(&result.steps)
            .map_err(|e| DomainError::Internal(e.to_string()))?;

        let row = sqlx::query(
            "INSERT INTO plan_routes (plan_id, day_index, mode, distance_meters, duration_seconds, polyline, steps, raw_snapshot) \
             VALUES ($1, $2, $3::route_mode, $4, $5, $6, $7, $8) \
             RETURNING id, plan_id, day_index, mode::TEXT as mode, provider, distance_meters, \
                       duration_seconds, polyline, steps, raw_snapshot, created_at, deleted_at",
        )
        .bind(plan_id)
        .bind(day_index)
        .bind(mode.as_str())
        .bind(result.distance_meters)
        .bind(result.duration_seconds)
        .bind(&polyline_json)
        .bind(&steps_json)
        .bind(raw)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Internal(e.to_string()))?;

        map_row_to_plan_route(&row)
    }

    async fn find_by_plan(&self, plan_id: Uuid) -> Result<Vec<PlanRoute>, DomainError> {
        let rows = sqlx::query(
            "SELECT id, plan_id, day_index, mode::TEXT as mode, provider, distance_meters, \
                    duration_seconds, polyline, steps, raw_snapshot, created_at, deleted_at \
             FROM plan_routes WHERE plan_id = $1 AND deleted_at IS NULL \
             ORDER BY day_index",
        )
        .bind(plan_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Internal(e.to_string()))?;

        rows.iter().map(map_row_to_plan_route).collect()
    }

    async fn delete_by_plan_day(&self, plan_id: Uuid, day_index: i32) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE plan_routes SET deleted_at = NOW() WHERE plan_id = $1 AND day_index = $2 AND deleted_at IS NULL",
        )
        .bind(plan_id)
        .bind(day_index)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Internal(e.to_string()))?;
        Ok(())
    }
}
