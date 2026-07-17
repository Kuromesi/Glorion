use application::ports::TravelProfileRepository;
use async_trait::async_trait;
use chrono::{DateTime, Utc};
use domain::error::DomainError;
use domain::user_memory::{TravelProfile, UpsertProfileRequest};
use sqlx::{PgPool, Row, postgres::PgRow};
use uuid::Uuid;

pub struct PgTravelProfileRepository {
    pool: PgPool,
}

impl PgTravelProfileRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

fn map_row(row: &PgRow) -> Result<TravelProfile, DomainError> {
    Ok(TravelProfile {
        user_id: row.try_get("user_id").map_err(crate::map_db_err)?,
        budget_level: row.try_get("budget_level").map_err(crate::map_db_err)?,
        travel_pace: row.try_get("travel_pace").map_err(crate::map_db_err)?,
        extra: row.try_get("extra").map_err(crate::map_db_err)?,
        updated_at: row
            .try_get::<DateTime<Utc>, _>("updated_at")
            .map_err(crate::map_db_err)?,
    })
}

#[async_trait]
impl TravelProfileRepository for PgTravelProfileRepository {
    async fn get(&self, user_id: Uuid) -> Result<Option<TravelProfile>, DomainError> {
        let row = sqlx::query("SELECT * FROM user_travel_profile WHERE user_id = $1")
            .bind(user_id)
            .fetch_optional(&self.pool)
            .await
            .map_err(crate::map_db_err)?;
        row.as_ref().map(map_row).transpose()
    }

    async fn upsert(
        &self,
        user_id: Uuid,
        patch: &UpsertProfileRequest,
    ) -> Result<TravelProfile, DomainError> {
        // extra 用 COALESCE + || 做顶层键合并（部分 patch，不整体覆盖）。
        let extra_patch = patch.extra.clone().unwrap_or_else(|| serde_json::json!({}));
        let row = sqlx::query(
            "INSERT INTO user_travel_profile (user_id, budget_level, travel_pace, extra, updated_at) \
             VALUES ($1, $2, $3, $4, NOW()) \
             ON CONFLICT (user_id) DO UPDATE SET \
               budget_level = COALESCE($2, user_travel_profile.budget_level), \
               travel_pace  = COALESCE($3, user_travel_profile.travel_pace), \
               extra        = user_travel_profile.extra || $4, \
               updated_at   = NOW() \
             RETURNING *",
        )
        .bind(user_id)
        .bind(&patch.budget_level)
        .bind(&patch.travel_pace)
        .bind(&extra_patch)
        .fetch_one(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        map_row(&row)
    }
}

#[cfg(test)]
mod it {
    use super::*;
    use application::ports::TravelProfileRepository;

    async fn pool() -> PgPool {
        let url = std::env::var("DATABASE_URL").unwrap();
        PgPool::connect(&url).await.unwrap()
    }

    #[sqlx::test]
    #[ignore = "requires DATABASE_URL"]
    async fn extra_patch_merges_top_level_keys() {
        let repo = PgTravelProfileRepository::new(pool().await);
        // 前置：需要一个存在的 user_id；此处假设测试库有 seed 用户，替换为实际 UUID。
        let uid = Uuid::parse_str(&std::env::var("TEST_USER_ID").unwrap()).unwrap();
        repo.upsert(
            uid,
            &UpsertProfileRequest {
                budget_level: Some("comfort".into()),
                travel_pace: None,
                extra: Some(serde_json::json!({"dietary": ["vegetarian"]})),
            },
        )
        .await
        .unwrap();
        let p = repo
            .upsert(
                uid,
                &UpsertProfileRequest {
                    budget_level: None,
                    travel_pace: Some("relaxed".into()),
                    extra: Some(serde_json::json!({"interests": ["food"]})),
                },
            )
            .await
            .unwrap();
        assert_eq!(p.budget_level.as_deref(), Some("comfort")); // 第一次的值保留
        assert_eq!(p.travel_pace.as_deref(), Some("relaxed"));
        assert_eq!(p.extra["dietary"][0], "vegetarian"); // extra 顶层键合并，未丢
        assert_eq!(p.extra["interests"][0], "food");
    }
}
