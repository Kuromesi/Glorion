use async_trait::async_trait;
use chrono::{DateTime, Utc};
use sqlx::postgres::PgRow;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use domain::error::DomainError;
use domain::user::User;

use application::ports::{UserActivityRepository, UserRepository};

pub struct PgUserRepository {
    pool: PgPool,
}

impl PgUserRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

pub(crate) fn map_row_to_user(row: &PgRow) -> Result<User, DomainError> {
    Ok(User {
        id: row.try_get("id").map_err(crate::map_db_err)?,
        email: row.try_get("email").map_err(crate::map_db_err)?,
        phone: row.try_get("phone").map_err(crate::map_db_err)?,
        password_hash: row.try_get("password_hash").map_err(crate::map_db_err)?,
        display_name: row.try_get("display_name").map_err(crate::map_db_err)?,
        avatar_url: row.try_get("avatar_url").map_err(crate::map_db_err)?,
        role: row.try_get("role").map_err(crate::map_db_err)?,
        status: row.try_get("status").map_err(crate::map_db_err)?,
        created_at: row
            .try_get::<DateTime<Utc>, _>("created_at")
            .map_err(crate::map_db_err)?,
        updated_at: row
            .try_get::<DateTime<Utc>, _>("updated_at")
            .map_err(crate::map_db_err)?,
        bio: row.try_get("bio").map_err(crate::map_db_err)?,
        home_city: row.try_get("home_city").map_err(crate::map_db_err)?,
    })
}

#[async_trait]
impl UserRepository for PgUserRepository {
    async fn create(
        &self,
        email: &str,
        password_hash: &str,
        display_name: &str,
        status: &str,
    ) -> Result<User, DomainError> {
        let row = sqlx::query(
            "INSERT INTO users (email, password_hash, display_name, status) VALUES ($1, $2, $3, $4) RETURNING *",
        )
        .bind(email)
        .bind(password_hash)
        .bind(display_name)
        .bind(status)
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
            .map_err(crate::map_db_err)?;

        match row {
            Some(r) => Ok(Some(map_row_to_user(&r)?)),
            None => Ok(None),
        }
    }

    async fn find_by_email(&self, email: &str) -> Result<Option<User>, DomainError> {
        let row = sqlx::query("SELECT * FROM users WHERE email = $1 AND status = 'active'")
            .bind(email)
            .fetch_optional(&self.pool)
            .await
            .map_err(crate::map_db_err)?;

        match row {
            Some(r) => Ok(Some(map_row_to_user(&r)?)),
            None => Ok(None),
        }
    }

    async fn find_by_phone(&self, phone: &str) -> Result<Option<User>, DomainError> {
        let row = sqlx::query("SELECT * FROM users WHERE phone = $1 AND status = 'active'")
            .bind(phone)
            .fetch_optional(&self.pool)
            .await
            .map_err(crate::map_db_err)?;
        row.as_ref().map(map_row_to_user).transpose()
    }

    async fn find_by_friend_code(&self, code: &str) -> Result<Option<User>, DomainError> {
        let row = sqlx::query("SELECT * FROM users WHERE friend_code = $1 AND status = 'active'")
            .bind(code)
            .fetch_optional(&self.pool)
            .await
            .map_err(crate::map_db_err)?;
        row.as_ref().map(map_row_to_user).transpose()
    }

    async fn friend_code(&self, id: Uuid) -> Result<Option<String>, DomainError> {
        let row = sqlx::query("SELECT friend_code FROM users WHERE id = $1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(crate::map_db_err)?;
        row.map(|row| row.try_get("friend_code").map_err(crate::map_db_err))
            .transpose()
    }

    async fn rotate_friend_code(&self, id: Uuid) -> Result<Option<String>, DomainError> {
        for attempt in 0..3 {
            let result = sqlx::query(
                "UPDATE users SET friend_code = generate_friend_code(), updated_at = NOW() \
                 WHERE id = $1 AND status = 'active' RETURNING friend_code",
            )
            .bind(id)
            .fetch_optional(&self.pool)
            .await;
            match result {
                Ok(row) => {
                    return row
                        .map(|row| row.try_get("friend_code").map_err(crate::map_db_err))
                        .transpose();
                }
                Err(sqlx::Error::Database(error))
                    if error.constraint() == Some("uq_users_friend_code") && attempt < 2 => {}
                Err(error) => return Err(crate::map_db_err(error)),
            }
        }
        Err(DomainError::Internal(
            "failed to generate a unique friend code".into(),
        ))
    }

    async fn search(&self, term: &str, limit: i64, offset: i64) -> Result<Vec<User>, DomainError> {
        let pattern = format!("%{}%", escape_like_pattern(term.trim()));
        let rows = sqlx::query(
            "SELECT * FROM users \
             WHERE status = 'active' AND display_name ILIKE $1 ESCAPE '\\' \
             ORDER BY display_name, id LIMIT $2 OFFSET $3",
        )
        .bind(pattern)
        .bind(limit.clamp(1, 20))
        .bind(offset.max(0))
        .fetch_all(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        rows.iter().map(map_row_to_user).collect()
    }

    async fn update_profile(
        &self,
        id: Uuid,
        display_name: Option<&str>,
        bio: Option<&str>,
        home_city: Option<&str>,
    ) -> Result<User, DomainError> {
        let row = sqlx::query(
            "UPDATE users SET \
               display_name = COALESCE($2, display_name), \
               bio = COALESCE($3, bio), \
               home_city = COALESCE($4, home_city), \
               updated_at = NOW() \
             WHERE id = $1 RETURNING *",
        )
        .bind(id)
        .bind(display_name)
        .bind(bio)
        .bind(home_city)
        .fetch_one(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        map_row_to_user(&row)
    }

    async fn update_avatar(
        &self,
        id: Uuid,
        avatar_url: &str,
    ) -> Result<(User, Option<String>), DomainError> {
        let mut transaction = self.pool.begin().await.map_err(crate::map_db_err)?;
        let previous = sqlx::query(
            "SELECT avatar_url FROM users WHERE id = $1 AND status = 'active' FOR UPDATE",
        )
        .bind(id)
        .fetch_optional(&mut *transaction)
        .await
        .map_err(crate::map_db_err)?
        .ok_or_else(|| DomainError::Forbidden("active account required".into()))?;
        let previous_avatar_url = previous.try_get("avatar_url").map_err(crate::map_db_err)?;
        let row = sqlx::query(
            "UPDATE users SET avatar_url = $2, updated_at = NOW() \
             WHERE id = $1 AND status = 'active' RETURNING *",
        )
        .bind(id)
        .bind(avatar_url)
        .fetch_optional(&mut *transaction)
        .await
        .map_err(crate::map_db_err)?
        .ok_or_else(|| DomainError::Forbidden("active account required".into()))?;
        let user = map_row_to_user(&row)?;
        transaction.commit().await.map_err(crate::map_db_err)?;
        Ok((user, previous_avatar_url))
    }
}

fn escape_like_pattern(term: &str) -> String {
    term.replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}

#[async_trait]
impl UserActivityRepository for PgUserRepository {
    async fn touch_last_seen(&self, user_id: Uuid) -> Result<(), DomainError> {
        // The in-process tracker avoids issuing this query for every request. The
        // predicate also protects against duplicate writes across API replicas.
        sqlx::query(
            "UPDATE users SET last_seen_at = NOW() \
             WHERE id = $1 AND (last_seen_at IS NULL \
                 OR last_seen_at < NOW() - INTERVAL '30 seconds')",
        )
        .bind(user_id)
        .execute(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        Ok(())
    }
}

#[cfg(test)]
mod search_security_tests {
    use super::escape_like_pattern;

    #[test]
    fn escapes_like_wildcards_and_escape_character() {
        assert_eq!(
            escape_like_pattern(r"50%_off\\today"),
            r"50\%\_off\\\\today"
        );
    }
}
