use async_trait::async_trait;
use chrono::{DateTime, Utc};
use sqlx::postgres::PgRow;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use domain::error::DomainError;
use domain::rating::Rating;

use application::ports::RatingRepository;

pub struct PgRatingRepository {
    pool: PgPool,
}

impl PgRatingRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

fn map_row_to_rating(row: &PgRow) -> Result<Rating, DomainError> {
    Ok(Rating {
        id: row
            .try_get("id")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        plan_id: row
            .try_get("plan_id")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        user_id: row
            .try_get::<Option<Uuid>, _>("user_id")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        score: row
            .try_get("score")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        created_at: row
            .try_get::<DateTime<Utc>, _>("created_at")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        updated_at: row
            .try_get::<DateTime<Utc>, _>("updated_at")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
    })
}

#[async_trait]
impl RatingRepository for PgRatingRepository {
    async fn upsert(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        score: i32,
    ) -> Result<Rating, DomainError> {
        let row = sqlx::query(
            "INSERT INTO ratings (plan_id, user_id, score) \
             VALUES ($1, $2, $3) \
             ON CONFLICT (plan_id, user_id) WHERE user_id IS NOT NULL \
             DO UPDATE SET score = $3, updated_at = NOW() \
             RETURNING id, plan_id, user_id, score, created_at, updated_at",
        )
        .bind(plan_id)
        .bind(user_id)
        .bind(score)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Internal(e.to_string()))?;

        map_row_to_rating(&row)
    }

    async fn get_average(&self, plan_id: Uuid) -> Result<Option<f64>, DomainError> {
        let avg: Option<f64> =
            sqlx::query_scalar("SELECT AVG(score)::FLOAT8 FROM ratings WHERE plan_id = $1")
                .bind(plan_id)
                .fetch_one(&self.pool)
                .await
                .map_err(|e| DomainError::Internal(e.to_string()))?;

        Ok(avg)
    }
}
