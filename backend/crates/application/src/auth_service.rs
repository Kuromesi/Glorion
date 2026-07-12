use std::sync::Arc;

use argon2::{
    Argon2, PasswordHash, PasswordHasher, PasswordVerifier,
    password_hash::{SaltString, rand_core::OsRng},
};
use chrono::Utc;
use jsonwebtoken::{DecodingKey, EncodingKey, Header, Validation, decode, encode};
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use validator::Validate;

use domain::error::DomainError;
use domain::user::{AuthTokens, LoginRequest, RegisterRequest, UserProfile};

use crate::ports::{SystemSettingsRepository, UserRepository};
use domain::system_setting::{KEY_REGISTRATION_ENABLED, KEY_REQUIRE_APPROVAL};
use domain::user::{ROLE_ADMIN, STATUS_ACTIVE, STATUS_DISABLED, STATUS_PENDING, STATUS_REJECTED};

const JWT_ISSUER: &str = "glorion";
const JWT_AUDIENCE: &str = "glorion-web";

#[derive(Debug, Serialize, Deserialize)]
struct Claims {
    sub: Uuid,
    exp: i64,
    iat: i64,
    iss: String,
    aud: String,
}

/// Mint a JWT for the given user_id. Free function so it can be unit-tested
/// without constructing an `AuthService` (and thus without a `UserRepository`).
fn mint_token(secret: &str, user_id: Uuid, ttl_secs: i64) -> Result<String, DomainError> {
    let now = Utc::now().timestamp();
    let claims = Claims {
        sub: user_id,
        exp: now + ttl_secs,
        iat: now,
        iss: JWT_ISSUER.to_string(),
        aud: JWT_AUDIENCE.to_string(),
    };

    encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(secret.as_bytes()),
    )
    .map_err(|e| DomainError::Internal(format!("JWT encoding failed: {e}")))
}

/// Verify a JWT and extract the user_id. Validates issuer and audience claims.
fn verify_with_secret(secret: &str, token: &str) -> Result<Uuid, DomainError> {
    let mut validation = Validation::default();
    validation.set_issuer(&[JWT_ISSUER]);
    validation.set_audience(&[JWT_AUDIENCE]);

    let token_data = decode::<Claims>(
        token,
        &DecodingKey::from_secret(secret.as_bytes()),
        &validation,
    )
    .map_err(|_| DomainError::Unauthorized)?;

    Ok(token_data.claims.sub)
}

pub struct AuthService {
    user_repo: Arc<dyn UserRepository>,
    settings_repo: Arc<dyn SystemSettingsRepository>,
    jwt_secret: String,
    access_token_ttl: i64,
}

impl AuthService {
    pub fn new(
        user_repo: Arc<dyn UserRepository>,
        settings_repo: Arc<dyn SystemSettingsRepository>,
        jwt_secret: String,
        access_token_ttl: i64,
    ) -> Self {
        Self {
            user_repo,
            settings_repo,
            jwt_secret,
            access_token_ttl,
        }
    }

    pub async fn register(&self, req: RegisterRequest) -> Result<UserProfile, DomainError> {
        if !self
            .settings_repo
            .get_bool(KEY_REGISTRATION_ENABLED, true)
            .await?
        {
            return Err(DomainError::Forbidden("registration is disabled".into()));
        }

        req.validate()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        // Check email uniqueness
        if self.user_repo.find_by_email(&req.email).await?.is_some() {
            return Err(DomainError::Conflict("email already registered".into()));
        }

        // Check if approval is required
        let require_approval = self
            .settings_repo
            .get_bool(KEY_REQUIRE_APPROVAL, false)
            .await?;
        let status = if require_approval {
            STATUS_PENDING
        } else {
            STATUS_ACTIVE
        };

        // Hash password with Argon2
        let salt = SaltString::generate(&mut OsRng);
        let argon2 = Argon2::default();
        let password_hash = argon2
            .hash_password(req.password.as_bytes(), &salt)
            .map_err(|e| DomainError::Internal(format!("password hashing failed: {e}")))?
            .to_string();

        let user = self
            .user_repo
            .create(&req.email, &password_hash, &req.display_name, status)
            .await?;

        Ok(UserProfile::from(user))
    }

    pub async fn login(&self, req: LoginRequest) -> Result<AuthTokens, DomainError> {
        let user = self
            .user_repo
            .find_by_email(&req.email)
            .await?
            .ok_or(DomainError::Unauthorized)?;

        if user.status == STATUS_DISABLED {
            return Err(DomainError::Unauthorized);
        }

        if user.status == STATUS_PENDING {
            return Err(DomainError::Forbidden("账户待审批，请联系管理员".into()));
        }

        if user.status == STATUS_REJECTED {
            return Err(DomainError::Forbidden("账户已被拒绝，请联系管理员".into()));
        }

        let stored_hash = user
            .password_hash
            .as_deref()
            .ok_or(DomainError::Unauthorized)?;

        let parsed_hash = PasswordHash::new(stored_hash)
            .map_err(|e| DomainError::Internal(format!("invalid password hash: {e}")))?;

        Argon2::default()
            .verify_password(req.password.as_bytes(), &parsed_hash)
            .map_err(|_| DomainError::Unauthorized)?;

        let access_token = mint_token(&self.jwt_secret, user.id, self.access_token_ttl)?;

        Ok(AuthTokens {
            access_token,
            expires_in: self.access_token_ttl,
        })
    }

    pub fn verify_token(&self, token: &str) -> Result<Uuid, DomainError> {
        verify_with_secret(&self.jwt_secret, token)
    }

    pub async fn get_profile(&self, user_id: Uuid) -> Result<UserProfile, DomainError> {
        let user = self
            .user_repo
            .find_by_id(user_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("user not found".into()))?;

        Ok(UserProfile::from(user))
    }

    pub async fn update_profile(
        &self,
        user_id: Uuid,
        display_name: Option<String>,
        bio: Option<String>,
        home_city: Option<String>,
    ) -> Result<UserProfile, DomainError> {
        let user = self
            .user_repo
            .update_profile(
                user_id,
                display_name.as_deref(),
                bio.as_deref(),
                home_city.as_deref(),
            )
            .await?;
        Ok(user.into())
    }

    /// Authorize an admin action: the user must exist, be an admin, and be active.
    pub async fn require_admin(&self, user_id: Uuid) -> Result<Uuid, DomainError> {
        let user = self
            .user_repo
            .find_by_id(user_id)
            .await?
            .ok_or(DomainError::Forbidden("admin access required".into()))?;
        if user.role != ROLE_ADMIN || user.status != STATUS_ACTIVE {
            return Err(DomainError::Forbidden("admin access required".into()));
        }
        Ok(user_id)
    }
}

#[cfg(test)]
mod jwt_tests {
    use super::*;

    #[test]
    fn token_roundtrips_with_iss_aud() {
        let secret = "test-secret-at-least-32-chars-long-xx";
        let uid = Uuid::new_v4();
        let token = mint_token(secret, uid, 900).unwrap();
        assert_eq!(verify_with_secret(secret, &token).unwrap(), uid);
    }

    #[test]
    fn garbage_token_rejected() {
        let secret = "test-secret-at-least-32-chars-long-xx";
        assert!(verify_with_secret(secret, "garbage.token.value").is_err());
    }
}

#[cfg(test)]
mod enforcement_tests {
    use super::*;
    use crate::ports::SystemSettingsRepository;
    use async_trait::async_trait;
    use chrono::Utc;
    use domain::user::{ROLE_ADMIN, ROLE_USER, STATUS_ACTIVE, STATUS_DISABLED, User};
    use std::sync::Arc;

    const SECRET: &str = "test-secret-at-least-32-chars-long-xx";

    struct MockUsers {
        existing: Option<User>,
    }

    fn user_with(status: &str, hash: &str) -> User {
        // Argon2 hash of "password123" is precomputed at test time below.
        User {
            id: Uuid::new_v4(),
            email: Some("a@b.com".into()),
            phone: None,
            password_hash: Some(hash.into()),
            display_name: "A".into(),
            avatar_url: None,
            role: ROLE_USER.into(),
            status: status.into(),
            created_at: Utc::now(),
            updated_at: Utc::now(),
            bio: None,
            home_city: None,
        }
    }

    #[async_trait]
    impl UserRepository for MockUsers {
        async fn create(
            &self,
            email: &str,
            password_hash: &str,
            display_name: &str,
            status: &str,
        ) -> Result<User, DomainError> {
            Ok(User {
                id: Uuid::new_v4(),
                email: Some(email.into()),
                phone: None,
                password_hash: Some(password_hash.into()),
                display_name: display_name.into(),
                avatar_url: None,
                role: ROLE_USER.into(),
                status: status.into(),
                created_at: Utc::now(),
                updated_at: Utc::now(),
                bio: None,
                home_city: None,
            })
        }
        async fn find_by_id(&self, _id: Uuid) -> Result<Option<User>, DomainError> {
            Ok(self.existing.clone())
        }
        async fn find_by_email(&self, _email: &str) -> Result<Option<User>, DomainError> {
            Ok(self.existing.clone())
        }
        async fn find_by_phone(&self, _phone: &str) -> Result<Option<User>, DomainError> {
            Ok(self.existing.clone())
        }
        async fn find_by_friend_code(&self, _code: &str) -> Result<Option<User>, DomainError> {
            Ok(self.existing.clone())
        }
        async fn friend_code(&self, _id: Uuid) -> Result<Option<String>, DomainError> {
            Ok(self.existing.as_ref().map(|_| "ABCDEFGH".into()))
        }
        async fn search(
            &self,
            _term: &str,
            _limit: i64,
            _offset: i64,
        ) -> Result<Vec<User>, DomainError> {
            Ok(self.existing.clone().into_iter().collect())
        }
        async fn update_profile(
            &self,
            _id: Uuid,
            _display_name: Option<&str>,
            _bio: Option<&str>,
            _home_city: Option<&str>,
        ) -> Result<User, DomainError> {
            self.existing
                .clone()
                .ok_or_else(|| DomainError::NotFound("user".into()))
        }
    }

    struct MockSettings {
        registration_enabled: bool,
    }

    #[async_trait]
    impl SystemSettingsRepository for MockSettings {
        async fn get_bool(&self, _key: &str, _default: bool) -> Result<bool, DomainError> {
            Ok(self.registration_enabled)
        }
        async fn set_bool(&self, _key: &str, _value: bool) -> Result<(), DomainError> {
            Ok(())
        }
    }

    fn hash_of(pw: &str) -> String {
        let salt = SaltString::generate(&mut OsRng);
        Argon2::default()
            .hash_password(pw.as_bytes(), &salt)
            .unwrap()
            .to_string()
    }

    fn service(users: MockUsers, registration_enabled: bool) -> AuthService {
        AuthService::new(
            Arc::new(users),
            Arc::new(MockSettings {
                registration_enabled,
            }),
            SECRET.to_string(),
            900,
        )
    }

    #[tokio::test]
    async fn register_blocked_when_disabled() {
        let svc = service(MockUsers { existing: None }, false);
        let err = svc
            .register(domain::user::RegisterRequest {
                email: "new@b.com".into(),
                password: "password123".into(),
                display_name: "New".into(),
            })
            .await
            .unwrap_err();
        assert!(matches!(err, DomainError::Forbidden(_)));
    }

    #[tokio::test]
    async fn register_allowed_when_enabled() {
        let svc = service(MockUsers { existing: None }, true);
        let profile = svc
            .register(domain::user::RegisterRequest {
                email: "new@b.com".into(),
                password: "password123".into(),
                display_name: "New".into(),
            })
            .await
            .unwrap();
        assert_eq!(profile.email.as_deref(), Some("new@b.com"));
    }

    #[tokio::test]
    async fn login_blocked_when_disabled() {
        let hash = hash_of("password123");
        let svc = service(
            MockUsers {
                existing: Some(user_with(STATUS_DISABLED, &hash)),
            },
            true,
        );
        let err = svc
            .login(domain::user::LoginRequest {
                email: "a@b.com".into(),
                password: "password123".into(),
            })
            .await
            .unwrap_err();
        assert!(matches!(err, DomainError::Unauthorized));
    }

    #[tokio::test]
    async fn login_ok_when_active() {
        let hash = hash_of("password123");
        let svc = service(
            MockUsers {
                existing: Some(user_with(STATUS_ACTIVE, &hash)),
            },
            true,
        );
        let tokens = svc
            .login(domain::user::LoginRequest {
                email: "a@b.com".into(),
                password: "password123".into(),
            })
            .await
            .unwrap();
        assert!(!tokens.access_token.is_empty());
    }

    fn admin_user(role: &str, status: &str) -> User {
        User {
            id: Uuid::new_v4(),
            email: Some("admin@b.com".into()),
            phone: None,
            password_hash: None,
            display_name: "Admin".into(),
            avatar_url: None,
            role: role.into(),
            status: status.into(),
            created_at: Utc::now(),
            updated_at: Utc::now(),
            bio: None,
            home_city: None,
        }
    }

    #[tokio::test]
    async fn require_admin_accepts_active_admin() {
        let u = admin_user(ROLE_ADMIN, STATUS_ACTIVE);
        let id = u.id;
        let svc = service(MockUsers { existing: Some(u) }, true);
        assert_eq!(svc.require_admin(id).await.unwrap(), id);
    }

    #[tokio::test]
    async fn require_admin_rejects_non_admin() {
        let u = admin_user(ROLE_USER, STATUS_ACTIVE);
        let id = u.id;
        let svc = service(MockUsers { existing: Some(u) }, true);
        assert!(matches!(
            svc.require_admin(id).await.unwrap_err(),
            DomainError::Forbidden(_)
        ));
    }

    #[tokio::test]
    async fn require_admin_rejects_disabled_admin() {
        let u = admin_user(ROLE_ADMIN, STATUS_DISABLED);
        let id = u.id;
        let svc = service(MockUsers { existing: Some(u) }, true);
        assert!(matches!(
            svc.require_admin(id).await.unwrap_err(),
            DomainError::Forbidden(_)
        ));
    }
}
