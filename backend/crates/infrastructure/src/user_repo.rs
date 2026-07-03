use async_trait::async_trait;
use chrono::{DateTime, Utc};
use sqlx::postgres::PgRow;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use domain::error::DomainError;
use domain::user::User;

use application::ports::UserRepository;

pub struct PgUserRepository {
    pool: PgPool,
}

impl PgUserRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

fn map_row_to_user(row: &PgRow) -> Result<User, DomainError> {
    Ok(User {
        id: row
            .try_get("id")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        email: row
            .try_get("email")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        phone: row
            .try_get("phone")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        password_hash: row
            .try_get("password_hash")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        display_name: row
            .try_get("display_name")
            .map_err(|e| DomainError::Internal(e.to_string()))?,
        avatar_url: row
            .try_get("avatar_url")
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
impl UserRepository for PgUserRepository {
    async fn create(
        &self,
        email: &str,
        password_hash: &str,
        display_name: &str,
    ) -> Result<User, DomainError> {
        let row = sqlx::query(
            "INSERT INTO users (email, password_hash, display_name) VALUES ($1, $2, $3) RETURNING *",
        )
        .bind(email)
        .bind(password_hash)
        .bind(display_name)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| match e {
            sqlx::Error::Database(ref db_err)
                if db_err.constraint() == Some("idx_users_email") =>
            {
                DomainError::Conflict("email already registered".into())
            }
            _ => DomainError::Internal(e.to_string()),
        })?;

        map_row_to_user(&row)
    }

    async fn find_by_id(&self, id: Uuid) -> Result<Option<User>, DomainError> {
        let row = sqlx::query("SELECT * FROM users WHERE id = $1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(|e| DomainError::Internal(e.to_string()))?;

        match row {
            Some(r) => Ok(Some(map_row_to_user(&r)?)),
            None => Ok(None),
        }
    }

    async fn find_by_email(&self, email: &str) -> Result<Option<User>, DomainError> {
        let row = sqlx::query("SELECT * FROM users WHERE email = $1")
            .bind(email)
            .fetch_optional(&self.pool)
            .await
            .map_err(|e| DomainError::Internal(e.to_string()))?;

        match row {
            Some(r) => Ok(Some(map_row_to_user(&r)?)),
            None => Ok(None),
        }
    }
}
