use async_trait::async_trait;
use sqlx::{PgPool, Row};

use application::ports::{AuditLogEntry, AuditLogRepository};
use domain::error::DomainError;

pub struct PgAuditLogRepository {
    pool: PgPool,
}

impl PgAuditLogRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

fn map_row(row: &sqlx::postgres::PgRow) -> Result<AuditLogEntry, DomainError> {
    Ok(AuditLogEntry {
        id: row.try_get("id").map_err(crate::map_db_err)?,
        actor_user_id: row.try_get("actor_user_id").map_err(crate::map_db_err)?,
        actor_type: row
            .try_get::<String, _>("actor_type")
            .map_err(crate::map_db_err)?,
        actor_name: row
            .try_get::<Option<String>, _>("actor_name")
            .map_err(crate::map_db_err)?
            .unwrap_or_default(),
        action: row.try_get("action").map_err(crate::map_db_err)?,
        target_type: row.try_get("target_type").map_err(crate::map_db_err)?,
        target_id: row
            .try_get::<Option<String>, _>("target_id")
            .map_err(crate::map_db_err)?,
        target_name: row
            .try_get::<Option<String>, _>("target_name")
            .map_err(crate::map_db_err)?,
        metadata: row.try_get("metadata").map_err(crate::map_db_err)?,
        created_at: row.try_get("created_at").map_err(crate::map_db_err)?,
    })
}

#[async_trait]
impl AuditLogRepository for PgAuditLogRepository {
    async fn list(
        &self,
        search: Option<&str>,
        action: Option<&str>,
        limit: i64,
        offset: i64,
    ) -> Result<Vec<AuditLogEntry>, DomainError> {
        // Build dynamic query. We join with users to get actor display_name.
        let base = "SELECT al.id, al.actor_user_id, al.actor_type::text, \
                     COALESCE(u.display_name, 'System') as actor_name, \
                     al.action, al.target_type, al.target_id, al.target_name, \
                     al.metadata, al.created_at \
                     FROM audit_logs al \
                     LEFT JOIN users u ON al.actor_user_id = u.id";

        let mut conditions = Vec::new();
        let mut param_idx = 0u8;

        if search.filter(|s| !s.trim().is_empty()).is_some() {
            param_idx += 1;
            conditions.push(format!(
                "(al.action ILIKE ${} OR al.target_type ILIKE ${} OR al.target_name ILIKE ${} OR u.display_name ILIKE ${})",
                param_idx, param_idx, param_idx, param_idx
            ));
        }
        if action.filter(|s| !s.trim().is_empty()).is_some() {
            param_idx += 1;
            conditions.push(format!("al.action = ${}", param_idx));
        }

        let where_clause = if conditions.is_empty() {
            String::new()
        } else {
            format!(" WHERE {}", conditions.join(" AND "))
        };

        param_idx += 1;
        let limit_param = param_idx;
        param_idx += 1;
        let offset_param = param_idx;

        let sql = format!(
            "{}{} ORDER BY al.created_at DESC LIMIT ${} OFFSET ${}",
            base, where_clause, limit_param, offset_param
        );

        let mut query = sqlx::query(&sql);

        if let Some(term) = search.filter(|s| !s.trim().is_empty()) {
            let pattern = format!("%{}%", term.trim());
            query = query.bind(pattern);
        }
        if let Some(act) = action.filter(|s| !s.trim().is_empty()) {
            query = query.bind(act);
        }
        query = query.bind(limit).bind(offset);

        let rows = query
            .fetch_all(&self.pool)
            .await
            .map_err(crate::map_db_err)?;
        rows.iter().map(map_row).collect()
    }

    async fn count(&self, search: Option<&str>, action: Option<&str>) -> Result<i64, DomainError> {
        let base = "SELECT COUNT(*)::bigint FROM audit_logs al LEFT JOIN users u ON al.actor_user_id = u.id";

        let mut conditions = Vec::new();
        let mut param_idx = 0u8;

        if search.filter(|s| !s.trim().is_empty()).is_some() {
            param_idx += 1;
            conditions.push(format!(
                "(al.action ILIKE ${} OR al.target_type ILIKE ${} OR al.target_name ILIKE ${} OR u.display_name ILIKE ${})",
                param_idx, param_idx, param_idx, param_idx
            ));
        }
        if action.filter(|s| !s.trim().is_empty()).is_some() {
            param_idx += 1;
            conditions.push(format!("al.action = ${}", param_idx));
        }

        let where_clause = if conditions.is_empty() {
            String::new()
        } else {
            format!(" WHERE {}", conditions.join(" AND "))
        };

        let sql = format!("{}{}", base, where_clause);
        let mut query = sqlx::query(&sql);

        if let Some(term) = search.filter(|s| !s.trim().is_empty()) {
            let pattern = format!("%{}%", term.trim());
            query = query.bind(pattern);
        }
        if let Some(act) = action.filter(|s| !s.trim().is_empty()) {
            query = query.bind(act);
        }

        let row = query
            .fetch_one(&self.pool)
            .await
            .map_err(crate::map_db_err)?;
        row.try_get::<i64, _>(0).map_err(crate::map_db_err)
    }

    async fn insert(&self, entry: &AuditLogEntry) -> Result<(), DomainError> {
        sqlx::query(
            "INSERT INTO audit_logs (id, actor_user_id, actor_type, action, target_type, target_id, target_name, metadata, created_at) \
             VALUES ($1, $2, $3::actor_type, $4, $5, $6, $7, $8, $9)",
        )
        .bind(entry.id)
        .bind(entry.actor_user_id)
        .bind(&entry.actor_type)
        .bind(&entry.action)
        .bind(&entry.target_type)
        .bind(&entry.target_id)
        .bind(&entry.target_name)
        .bind(&entry.metadata)
        .bind(entry.created_at)
        .execute(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        Ok(())
    }
}
