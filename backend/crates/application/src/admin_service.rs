use std::sync::Arc;

use serde::Serialize;
use uuid::Uuid;

use domain::error::DomainError;
use domain::system_setting::{KEY_REGISTRATION_ENABLED, KEY_REQUIRE_APPROVAL};
use domain::user::{ROLE_ADMIN, ROLE_USER, STATUS_ACTIVE, STATUS_DISABLED, UserProfile};

use crate::ports::{AdminRepository, AdminStats, SystemSettingsRepository};

/// Read-only snapshot of tunable system config for the admin UI. Secrets are
/// pre-masked by the caller (main.rs) into `*_hint` fields; full values never
/// enter this struct.
#[derive(Debug, Clone, Serialize)]
pub struct AdminConfigSnapshot {
    pub ai_daily_limit: i32,
    pub default_model: String,
    pub fast_model: String,
    pub api_format: String,
    pub rate_limit_auth_per_sec: u64,
    pub rate_limit_auth_burst: u32,
    pub rate_limit_global_per_sec: u64,
    pub rate_limit_global_burst: u32,
    pub uploads_max_files: usize,
    pub uploads_max_file_bytes: usize,
    pub uploads_max_body_bytes: usize,
    pub auth_access_token_ttl_secs: i64,
    pub models: Vec<AdminModelInfo>,
    pub secret_hints: Vec<AdminSecretHint>,
}

#[derive(Debug, Clone, Serialize)]
pub struct AdminModelInfo {
    pub id: String,
    pub name: String,
    pub provider: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct AdminSecretHint {
    pub label: String,
    pub hint: String,
}

#[derive(Debug, Serialize)]
pub struct AdminSettings {
    pub registration_enabled: bool,
    pub require_approval: bool,
    pub system_config: AdminConfigSnapshot,
}

pub struct AdminService {
    admin_repo: Arc<dyn AdminRepository>,
    settings_repo: Arc<dyn SystemSettingsRepository>,
    config_snapshot: AdminConfigSnapshot,
}

impl AdminService {
    pub fn new(
        admin_repo: Arc<dyn AdminRepository>,
        settings_repo: Arc<dyn SystemSettingsRepository>,
        config_snapshot: AdminConfigSnapshot,
    ) -> Self {
        Self {
            admin_repo,
            settings_repo,
            config_snapshot,
        }
    }

    pub async fn stats(&self) -> Result<AdminStats, DomainError> {
        self.admin_repo.stats().await
    }

    pub async fn list_users(
        &self,
        search: Option<String>,
        limit: i64,
        offset: i64,
    ) -> Result<(Vec<UserProfile>, i64), DomainError> {
        let limit = limit.clamp(1, 100);
        let offset = offset.max(0);
        let users = self
            .admin_repo
            .list_users(search.as_deref(), limit, offset)
            .await?;
        let total = self.admin_repo.count_users(search.as_deref()).await?;
        Ok((users.into_iter().map(UserProfile::from).collect(), total))
    }

    pub async fn update_user(
        &self,
        id: Uuid,
        role: Option<String>,
        status: Option<String>,
    ) -> Result<UserProfile, DomainError> {
        if let Some(r) = role.as_deref() {
            if r != ROLE_USER && r != ROLE_ADMIN {
                return Err(DomainError::Validation(format!("invalid role: {r}")));
            }
        }
        if let Some(s) = status.as_deref() {
            if s != STATUS_ACTIVE && s != STATUS_DISABLED {
                return Err(DomainError::Validation(format!("invalid status: {s}")));
            }
        }
        if role.is_none() && status.is_none() {
            return Err(DomainError::Validation("nothing to update".into()));
        }
        let user = self
            .admin_repo
            .update_user_role_status(id, role.as_deref(), status.as_deref())
            .await?;
        Ok(UserProfile::from(user))
    }

    pub async fn get_settings(&self) -> Result<AdminSettings, DomainError> {
        let registration_enabled = self
            .settings_repo
            .get_bool(KEY_REGISTRATION_ENABLED, true)
            .await?;
        let require_approval = self
            .settings_repo
            .get_bool(KEY_REQUIRE_APPROVAL, false)
            .await?;
        Ok(AdminSettings {
            registration_enabled,
            require_approval,
            system_config: self.config_snapshot.clone(),
        })
    }

    pub async fn set_registration(&self, enabled: bool) -> Result<(), DomainError> {
        self.settings_repo
            .set_bool(KEY_REGISTRATION_ENABLED, enabled)
            .await
    }

    pub async fn set_require_approval(&self, enabled: bool) -> Result<(), DomainError> {
        self.settings_repo
            .set_bool(KEY_REQUIRE_APPROVAL, enabled)
            .await
    }

    pub async fn approve_user(&self, id: Uuid) -> Result<UserProfile, DomainError> {
        let user = self
            .admin_repo
            .update_user_role_status(id, None, Some(STATUS_ACTIVE))
            .await?;
        Ok(UserProfile::from(user))
    }

    pub async fn reject_user(&self, id: Uuid) -> Result<UserProfile, DomainError> {
        let user = self
            .admin_repo
            .update_user_role_status(id, None, Some(STATUS_DISABLED))
            .await?;
        Ok(UserProfile::from(user))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use async_trait::async_trait;
    use chrono::Utc;
    use domain::user::User;
    use std::sync::Mutex;

    fn snapshot() -> AdminConfigSnapshot {
        AdminConfigSnapshot {
            ai_daily_limit: 50,
            default_model: "claude-sonnet-4".into(),
            fast_model: "claude-haiku".into(),
            api_format: "openai".into(),
            rate_limit_auth_per_sec: 1,
            rate_limit_auth_burst: 5,
            rate_limit_global_per_sec: 20,
            rate_limit_global_burst: 60,
            uploads_max_files: 9,
            uploads_max_file_bytes: 5242880,
            uploads_max_body_bytes: 20971520,
            auth_access_token_ttl_secs: 900,
            models: vec![],
            secret_hints: vec![],
        }
    }

    fn a_user(role: &str, status: &str) -> User {
        User {
            id: Uuid::new_v4(),
            email: Some("a@b.com".into()),
            phone: None,
            password_hash: None,
            display_name: "A".into(),
            avatar_url: None,
            role: role.into(),
            status: status.into(),
            created_at: Utc::now(),
            updated_at: Utc::now(),
        }
    }

    struct MockAdmin {
        users: Vec<User>,
    }

    #[async_trait]
    impl AdminRepository for MockAdmin {
        async fn stats(&self) -> Result<AdminStats, DomainError> {
            Ok(AdminStats {
                total_users: self.users.len() as i64,
                new_users_this_week: 0,
                total_plans: 0,
                public_plans: 0,
                ai_calls_today: 0,
                custom_models: 0,
            })
        }
        async fn list_users(
            &self,
            _search: Option<&str>,
            _limit: i64,
            _offset: i64,
        ) -> Result<Vec<User>, DomainError> {
            Ok(self.users.clone())
        }
        async fn count_users(&self, _search: Option<&str>) -> Result<i64, DomainError> {
            Ok(self.users.len() as i64)
        }
        async fn update_user_role_status(
            &self,
            id: Uuid,
            role: Option<&str>,
            status: Option<&str>,
        ) -> Result<User, DomainError> {
            let mut u = a_user(ROLE_USER, STATUS_ACTIVE);
            u.id = id;
            if let Some(r) = role {
                u.role = r.into();
            }
            if let Some(s) = status {
                u.status = s.into();
            }
            Ok(u)
        }
    }

    struct MockSettings {
        value: Mutex<bool>,
    }

    #[async_trait]
    impl SystemSettingsRepository for MockSettings {
        async fn get_bool(&self, _key: &str, _default: bool) -> Result<bool, DomainError> {
            Ok(*self.value.lock().unwrap())
        }
        async fn set_bool(&self, _key: &str, value: bool) -> Result<(), DomainError> {
            *self.value.lock().unwrap() = value;
            Ok(())
        }
    }

    fn service(users: Vec<User>, registration: bool) -> AdminService {
        AdminService::new(
            Arc::new(MockAdmin { users }),
            Arc::new(MockSettings {
                value: Mutex::new(registration),
            }),
            snapshot(),
        )
    }

    #[tokio::test]
    async fn list_users_returns_profiles_and_total() {
        let svc = service(vec![a_user(ROLE_USER, STATUS_ACTIVE)], true);
        let (users, total) = svc.list_users(None, 20, 0).await.unwrap();
        assert_eq!(users.len(), 1);
        assert_eq!(total, 1);
    }

    #[tokio::test]
    async fn update_user_rejects_bad_role() {
        let svc = service(vec![], true);
        let err = svc
            .update_user(Uuid::new_v4(), Some("superuser".into()), None)
            .await
            .unwrap_err();
        assert!(matches!(err, DomainError::Validation(_)));
    }

    #[tokio::test]
    async fn update_user_rejects_empty_update() {
        let svc = service(vec![], true);
        assert!(matches!(
            svc.update_user(Uuid::new_v4(), None, None).await.unwrap_err(),
            DomainError::Validation(_)
        ));
    }

    #[tokio::test]
    async fn update_user_promotes() {
        let svc = service(vec![], true);
        let p = svc
            .update_user(Uuid::new_v4(), Some(ROLE_ADMIN.into()), None)
            .await
            .unwrap();
        assert_eq!(p.role, "admin");
    }

    #[tokio::test]
    async fn set_registration_roundtrips() {
        let svc = service(vec![], true);
        svc.set_registration(false).await.unwrap();
        let settings = svc.get_settings().await.unwrap();
        assert!(!settings.registration_enabled);
    }
}
