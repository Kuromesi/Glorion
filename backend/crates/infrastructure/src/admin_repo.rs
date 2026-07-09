use async_trait::async_trait;
use sqlx::postgres::PgRow;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use application::ports::{AdminRepository, AdminStats};
use domain::error::DomainError;
use domain::user::User;

pub struct PgAdminRepository {
    pool: PgPool,
}

impl PgAdminRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

fn scalar_i64(pool_result: Result<PgRow, sqlx::Error>) -> Result<i64, DomainError> {
    let row = pool_result.map_err(crate::map_db_err)?;
    row.try_get::<i64, _>(0).map_err(crate::map_db_err)
}

#[async_trait]
impl AdminRepository for PgAdminRepository {
    async fn stats(&self) -> Result<AdminStats, DomainError> {
        let total_users = scalar_i64(
            sqlx::query("SELECT COUNT(*)::bigint FROM users")
                .fetch_one(&self.pool)
                .await,
        )?;
        let new_users_this_week = scalar_i64(
            sqlx::query(
                "SELECT COUNT(*)::bigint FROM users WHERE created_at > NOW() - INTERVAL '7 days'",
            )
            .fetch_one(&self.pool)
            .await,
        )?;
        let total_plans = scalar_i64(
            sqlx::query("SELECT COUNT(*)::bigint FROM trip_plans WHERE deleted_at IS NULL")
                .fetch_one(&self.pool)
                .await,
        )?;
        let public_plans = scalar_i64(
            sqlx::query(
                "SELECT COUNT(*)::bigint FROM trip_plans \
                 WHERE deleted_at IS NULL AND visibility = 'public'",
            )
            .fetch_one(&self.pool)
            .await,
        )?;
        // ai_usage stores per-user/day counts; sum today's rows. Adjust column
        // names to match 019_ai_usage.sql if they differ (e.g. `day`/`count`).
        let ai_calls_today = scalar_i64(
            sqlx::query(
                "SELECT COALESCE(SUM(count), 0)::bigint FROM ai_usage WHERE day = CURRENT_DATE",
            )
            .fetch_one(&self.pool)
            .await,
        )?;
        let custom_models = scalar_i64(
            sqlx::query("SELECT COUNT(*)::bigint FROM custom_models")
                .fetch_one(&self.pool)
                .await,
        )?;

        Ok(AdminStats {
            total_users,
            new_users_this_week,
            total_plans,
            public_plans,
            ai_calls_today,
            custom_models,
        })
    }

    async fn list_users(
        &self,
        search: Option<&str>,
        limit: i64,
        offset: i64,
    ) -> Result<Vec<User>, DomainError> {
        let rows = match search.filter(|s| !s.trim().is_empty()) {
            Some(term) => {
                let pattern = format!("%{}%", term.trim());
                sqlx::query(
                    "SELECT * FROM users \
                     WHERE display_name ILIKE $1 OR email ILIKE $1 OR phone ILIKE $1 \
                     ORDER BY created_at DESC LIMIT $2 OFFSET $3",
                )
                .bind(pattern)
                .bind(limit)
                .bind(offset)
                .fetch_all(&self.pool)
                .await
            }
            None => {
                sqlx::query("SELECT * FROM users ORDER BY created_at DESC LIMIT $1 OFFSET $2")
                    .bind(limit)
                    .bind(offset)
                    .fetch_all(&self.pool)
                    .await
            }
        }
        .map_err(crate::map_db_err)?;

        rows.iter().map(crate::user_repo::map_row_to_user).collect()
    }

    async fn count_users(&self, search: Option<&str>) -> Result<i64, DomainError> {
        match search.filter(|s| !s.trim().is_empty()) {
            Some(term) => {
                let pattern = format!("%{}%", term.trim());
                scalar_i64(
                    sqlx::query(
                        "SELECT COUNT(*)::bigint FROM users \
                         WHERE display_name ILIKE $1 OR email ILIKE $1 OR phone ILIKE $1",
                    )
                    .bind(pattern)
                    .fetch_one(&self.pool)
                    .await,
                )
            }
            None => scalar_i64(
                sqlx::query("SELECT COUNT(*)::bigint FROM users")
                    .fetch_one(&self.pool)
                    .await,
            ),
        }
    }

    async fn update_user_role_status(
        &self,
        id: Uuid,
        role: Option<&str>,
        status: Option<&str>,
    ) -> Result<User, DomainError> {
        // COALESCE keeps the existing value when a field is not being changed.
        let row = sqlx::query(
            "UPDATE users SET role = COALESCE($2, role), status = COALESCE($3, status), \
             updated_at = NOW() WHERE id = $1 RETURNING *",
        )
        .bind(id)
        .bind(role)
        .bind(status)
        .fetch_optional(&self.pool)
        .await
        .map_err(crate::map_db_err)?
        .ok_or(DomainError::NotFound("user not found".into()))?;

        crate::user_repo::map_row_to_user(&row)
    }
}
