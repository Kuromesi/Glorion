use async_trait::async_trait;
use chrono::{DateTime, Utc};
use sqlx::postgres::PgRow;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use domain::error::DomainError;
use domain::plan_member::{MemberRole, MemberStatus, PlanCollaborator, PlanMember};
use domain::trip_plan::TripPlan;

use application::ports::MemberRepository;

pub struct PgMemberRepository {
    pool: PgPool,
}

impl PgMemberRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

fn str_to_role(s: &str) -> Result<MemberRole, DomainError> {
    MemberRole::parse(s).ok_or_else(|| DomainError::Internal(format!("unknown role value: {s}")))
}

fn str_to_status(s: &str) -> Result<MemberStatus, DomainError> {
    MemberStatus::parse(s)
        .ok_or_else(|| DomainError::Internal(format!("unknown status value: {s}")))
}

fn map_row_to_plan_member(row: &PgRow) -> Result<PlanMember, DomainError> {
    let role_str: String = row.try_get("role").map_err(crate::map_db_err)?;
    let status_str: String = row.try_get("status").map_err(crate::map_db_err)?;

    Ok(PlanMember {
        id: row.try_get("id").map_err(crate::map_db_err)?,
        plan_id: row.try_get("plan_id").map_err(crate::map_db_err)?,
        user_id: row.try_get("user_id").map_err(crate::map_db_err)?,
        role: str_to_role(&role_str)?,
        status: str_to_status(&status_str)?,
        invited_by: row.try_get("invited_by").map_err(crate::map_db_err)?,
        created_at: row
            .try_get::<DateTime<Utc>, _>("created_at")
            .map_err(crate::map_db_err)?,
        updated_at: row
            .try_get::<DateTime<Utc>, _>("updated_at")
            .map_err(crate::map_db_err)?,
        user_display_name: row
            .try_get::<Option<String>, _>("display_name")
            .map_err(crate::map_db_err)?,
        user_email: row
            .try_get::<Option<String>, _>("email")
            .map_err(crate::map_db_err)?,
    })
}

fn map_row_to_collaborator(row: &PgRow) -> Result<PlanCollaborator, DomainError> {
    let role_str: String = row.try_get("role").map_err(crate::map_db_err)?;
    Ok(PlanCollaborator {
        user_id: row.try_get("user_id").map_err(crate::map_db_err)?,
        role: str_to_role(&role_str)?,
        display_name: row.try_get("display_name").map_err(crate::map_db_err)?,
        avatar_url: row
            .try_get::<Option<String>, _>("avatar_url")
            .map_err(crate::map_db_err)?,
    })
}

#[async_trait]
impl MemberRepository for PgMemberRepository {
    async fn invite(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        role: MemberRole,
        invited_by: Uuid,
    ) -> Result<PlanMember, DomainError> {
        // Insert first, then fetch with JOIN for display_name/email
        let insert_row = sqlx::query(
            "INSERT INTO plan_members (plan_id, user_id, role, invited_by) \
             VALUES ($1, $2, $3::member_role, $4) \
             RETURNING id",
        )
        .bind(plan_id)
        .bind(user_id)
        .bind(role.as_str())
        .bind(invited_by)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| match e {
            sqlx::Error::Database(ref db_err)
                if db_err.constraint() == Some("unique_plan_member") =>
            {
                DomainError::Conflict("user is already a member of this plan".into())
            }
            _ => DomainError::Internal(e.to_string()),
        })?;

        let new_id: Uuid = insert_row.try_get("id").map_err(crate::map_db_err)?;

        // Fetch back with JOIN to get display_name/email
        self.find_by_id(new_id)
            .await?
            .ok_or_else(|| DomainError::Internal("failed to fetch newly created member".into()))
    }

    async fn find_by_id(&self, id: Uuid) -> Result<Option<PlanMember>, DomainError> {
        let row = sqlx::query(
            "SELECT pm.id, pm.plan_id, pm.user_id, pm.role::TEXT as role, \
                    pm.status::TEXT as status, pm.invited_by, pm.created_at, pm.updated_at, \
                    u.display_name, u.email \
             FROM plan_members pm \
             LEFT JOIN users u ON pm.user_id = u.id \
             WHERE pm.id = $1",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        match row {
            Some(r) => Ok(Some(map_row_to_plan_member(&r)?)),
            None => Ok(None),
        }
    }

    async fn list_by_plan(&self, plan_id: Uuid) -> Result<Vec<PlanMember>, DomainError> {
        let rows = sqlx::query(
            "SELECT pm.id, pm.plan_id, pm.user_id, pm.role::TEXT as role, \
                    pm.status::TEXT as status, pm.invited_by, pm.created_at, pm.updated_at, \
                    u.display_name, u.email \
             FROM plan_members pm \
             LEFT JOIN users u ON pm.user_id = u.id \
             WHERE pm.plan_id = $1 \
             ORDER BY pm.created_at",
        )
        .bind(plan_id)
        .fetch_all(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        rows.iter()
            .map(map_row_to_plan_member)
            .collect::<Result<Vec<_>, _>>()
    }

    async fn list_accepted_collaborators(
        &self,
        plan_id: Uuid,
    ) -> Result<Vec<PlanCollaborator>, DomainError> {
        let rows = sqlx::query(
            "SELECT pm.user_id, pm.role::TEXT as role, u.display_name, u.avatar_url \
             FROM plan_members pm \
             JOIN users u ON pm.user_id = u.id \
             WHERE pm.plan_id = $1 AND pm.status = 'accepted' \
             ORDER BY pm.created_at",
        )
        .bind(plan_id)
        .fetch_all(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        rows.iter()
            .map(map_row_to_collaborator)
            .collect::<Result<Vec<_>, _>>()
    }

    async fn update_status(&self, id: Uuid, status: MemberStatus) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE plan_members SET status = $2::member_status, updated_at = NOW() WHERE id = $1",
        )
        .bind(id)
        .bind(status.as_str())
        .execute(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        Ok(())
    }

    async fn update_role_status(
        &self,
        id: Uuid,
        role: Option<MemberRole>,
        status: Option<MemberStatus>,
    ) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE plan_members SET \
                role = COALESCE($2::member_role, role), \
                status = COALESCE($3::member_status, status), \
                updated_at = NOW() \
             WHERE id = $1",
        )
        .bind(id)
        .bind(role.map(|r| r.as_str()))
        .bind(status.map(|s| s.as_str()))
        .execute(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        Ok(())
    }

    async fn delete(&self, id: Uuid) -> Result<(), DomainError> {
        sqlx::query("DELETE FROM plan_members WHERE id = $1")
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(crate::map_db_err)?;

        Ok(())
    }

    async fn find_membership(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
    ) -> Result<Option<PlanMember>, DomainError> {
        let row = sqlx::query(
            "SELECT pm.id, pm.plan_id, pm.user_id, pm.role::TEXT as role, \
                    pm.status::TEXT as status, pm.invited_by, pm.created_at, pm.updated_at, \
                    u.display_name, u.email \
             FROM plan_members pm \
             LEFT JOIN users u ON pm.user_id = u.id \
             WHERE pm.plan_id = $1 AND pm.user_id = $2",
        )
        .bind(plan_id)
        .bind(user_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        match row {
            Some(r) => Ok(Some(map_row_to_plan_member(&r)?)),
            None => Ok(None),
        }
    }

    async fn list_plans_for_user(
        &self,
        user_id: Uuid,
    ) -> Result<Vec<(TripPlan, MemberRole)>, DomainError> {
        let rows = sqlx::query(
            "SELECT tp.id, tp.owner_id, tp.title, tp.destination_city, tp.start_date, \
                    tp.end_date, tp.description, tp.visibility::TEXT as visibility, \
                    tp.cover_image_url, tp.day_count, tp.resource_version, tp.published_at, \
                    tp.created_at, tp.updated_at, tp.deleted_at, pm.role::TEXT as role \
             FROM plan_members pm \
             JOIN trip_plans tp ON tp.id = pm.plan_id \
             WHERE pm.user_id = $1 AND pm.status = 'accepted' AND pm.role = 'editor' \
               AND tp.deleted_at IS NULL \
             ORDER BY tp.created_at DESC",
        )
        .bind(user_id)
        .fetch_all(&self.pool)
        .await
        .map_err(crate::map_db_err)?;

        rows.iter()
            .map(|row| {
                let plan = crate::plan_repo::map_row_to_trip_plan(row)?;
                let role_str: String = row.try_get("role").map_err(crate::map_db_err)?;
                Ok((plan, str_to_role(&role_str)?))
            })
            .collect()
    }
}
