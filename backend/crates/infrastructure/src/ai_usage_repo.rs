use application::ports::AiUsageRepository;
use chrono::NaiveDate;
use domain::error::DomainError;
use sqlx::{PgPool, Row};
use uuid::Uuid;

pub struct PgAiUsageRepository {
    pool: PgPool,
}

impl PgAiUsageRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait::async_trait]
impl AiUsageRepository for PgAiUsageRepository {
    async fn increment_and_get(
        &self,
        user_id: Uuid,
        day: NaiveDate,
    ) -> Result<i32, DomainError> {
        let row = sqlx::query(
            "INSERT INTO ai_usage (user_id, day, count) VALUES ($1, $2, 1) \
             ON CONFLICT (user_id, day) DO UPDATE SET count = ai_usage.count + 1 RETURNING count",
        )
        .bind(user_id)
        .bind(day)
        .fetch_one(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        let count: i32 = row.try_get("count").map_err(crate::map_db_err)?;
        Ok(count)
    }
}
