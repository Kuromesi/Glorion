use std::{collections::BTreeSet, sync::Arc};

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
use crate::tool_kernel::catalog::ToolScope;
use domain::system_setting::{KEY_REGISTRATION_ENABLED, KEY_REQUIRE_APPROVAL};
use domain::user::{ROLE_ADMIN, STATUS_ACTIVE, STATUS_DISABLED, STATUS_PENDING, STATUS_REJECTED};

const JWT_ISSUER: &str = "glorion";
const JWT_AUDIENCE: &str = "glorion-web";
const MCP_JWT_AUDIENCE: &str = "glorion-mcp";
const MCP_ACCESS_TOKEN_TTL_SECS: i64 = 300;
const PROFILE_DISPLAY_NAME_MAX_CHARS: usize = 50;
const PROFILE_BIO_MAX_CHARS: usize = 100;
const PROFILE_HOME_CITY_MAX_CHARS: usize = 50;

fn has_unsafe_identity_characters(value: &str) -> bool {
    value.chars().any(|character| {
        let code_point = character as u32;
        character.is_control()
            || code_point == 0x061c
            || (0x200b..=0x200f).contains(&code_point)
            || (0x202a..=0x202e).contains(&code_point)
            || (0x2066..=0x2069).contains(&code_point)
            || code_point == 0xfeff
    })
}

fn is_managed_avatar_url(user_id: Uuid, value: &str) -> bool {
    let prefix = format!("/uploads/avatar-{user_id}-");
    let Some(filename) = value.strip_prefix(&prefix) else {
        return false;
    };
    let Some((id, extension)) = filename.rsplit_once('.') else {
        return false;
    };
    Uuid::parse_str(id).is_ok() && matches!(extension, "png" | "jpg" | "webp")
}

#[derive(Debug, Serialize, Deserialize)]
struct Claims {
    sub: Uuid,
    exp: i64,
    iat: i64,
    iss: String,
    aud: String,
    #[serde(default)]
    scopes: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct McpTokenIdentity {
    pub user_id: Uuid,
    pub scopes: BTreeSet<ToolScope>,
}

#[derive(Debug, Serialize)]
pub struct McpAuthTokens {
    pub access_token: String,
    pub expires_in: i64,
    pub scopes: Vec<String>,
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
        scopes: Vec::new(),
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
    Ok(verify_claims(secret, token, JWT_AUDIENCE)?.sub)
}

fn verify_claims(secret: &str, token: &str, audience: &str) -> Result<Claims, DomainError> {
    let mut validation = Validation::default();
    validation.set_issuer(&[JWT_ISSUER]);
    validation.set_audience(&[audience]);

    let token_data = decode::<Claims>(
        token,
        &DecodingKey::from_secret(secret.as_bytes()),
        &validation,
    )
    .map_err(|_| DomainError::Unauthorized)?;

    Ok(token_data.claims)
}

fn mint_mcp_token(
    secret: &str,
    user_id: Uuid,
    scopes: &BTreeSet<ToolScope>,
) -> Result<String, DomainError> {
    let now = Utc::now().timestamp();
    let claims = Claims {
        sub: user_id,
        exp: now + MCP_ACCESS_TOKEN_TTL_SECS,
        iat: now,
        iss: JWT_ISSUER.to_string(),
        aud: MCP_JWT_AUDIENCE.to_string(),
        scopes: scopes
            .iter()
            .map(|scope| scope.as_str().to_string())
            .collect(),
    };
    encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(secret.as_bytes()),
    )
    .map_err(|e| DomainError::Internal(format!("MCP JWT encoding failed: {e}")))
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

    /// Revalidate a long-lived connection at the point of use. In addition to
    /// JWT signature/expiry checks, this prevents a disabled or deleted user
    /// from retaining access through an already-running MCP process.
    pub async fn verify_active_token(&self, token: &str) -> Result<Uuid, DomainError> {
        let user_id = self.verify_token(token)?;
        let user = self
            .user_repo
            .find_by_id(user_id)
            .await?
            .ok_or(DomainError::Unauthorized)?;
        if user.status != STATUS_ACTIVE {
            return Err(DomainError::Unauthorized);
        }
        Ok(user_id)
    }

    pub async fn issue_mcp_token(
        &self,
        user_id: Uuid,
        requested_scopes: Vec<String>,
    ) -> Result<McpAuthTokens, DomainError> {
        let user = self
            .user_repo
            .find_by_id(user_id)
            .await?
            .ok_or(DomainError::Unauthorized)?;
        if user.status != STATUS_ACTIVE {
            return Err(DomainError::Unauthorized);
        }
        let scopes = requested_scopes
            .iter()
            .map(|scope| {
                ToolScope::parse(scope).ok_or_else(|| {
                    DomainError::Validation(format!("unsupported MCP scope: {scope}"))
                })
            })
            .collect::<Result<BTreeSet<_>, _>>()?;
        if scopes.is_empty() {
            return Err(DomainError::Validation(
                "at least one MCP scope is required".into(),
            ));
        }
        let access_token = mint_mcp_token(&self.jwt_secret, user_id, &scopes)?;
        Ok(McpAuthTokens {
            access_token,
            expires_in: MCP_ACCESS_TOKEN_TTL_SECS,
            scopes: scopes
                .iter()
                .map(|scope| scope.as_str().to_string())
                .collect(),
        })
    }

    pub async fn verify_mcp_token(&self, token: &str) -> Result<McpTokenIdentity, DomainError> {
        let claims = verify_claims(&self.jwt_secret, token, MCP_JWT_AUDIENCE)?;
        let scopes = claims
            .scopes
            .iter()
            .map(|scope| ToolScope::parse(scope).ok_or(DomainError::Unauthorized))
            .collect::<Result<BTreeSet<_>, _>>()?;
        if scopes.is_empty() {
            return Err(DomainError::Unauthorized);
        }
        let user = self
            .user_repo
            .find_by_id(claims.sub)
            .await?
            .ok_or(DomainError::Unauthorized)?;
        if user.status != STATUS_ACTIVE {
            return Err(DomainError::Unauthorized);
        }
        Ok(McpTokenIdentity {
            user_id: claims.sub,
            scopes,
        })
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
        if display_name.is_none() && bio.is_none() && home_city.is_none() {
            return Err(DomainError::Validation("nothing to update".into()));
        }

        let display_name = display_name.map(|value| value.trim().to_owned());
        let bio = bio.map(|value| value.trim().to_owned());
        let home_city = home_city.map(|value| value.trim().to_owned());

        if let Some(value) = display_name.as_deref() {
            if value.is_empty() {
                return Err(DomainError::Validation(
                    "display name must not be empty".into(),
                ));
            }
            if value.chars().count() > PROFILE_DISPLAY_NAME_MAX_CHARS {
                return Err(DomainError::Validation(
                    "display name must be at most 50 characters".into(),
                ));
            }
            if has_unsafe_identity_characters(value) {
                return Err(DomainError::Validation(
                    "display name contains unsupported characters".into(),
                ));
            }
        }
        if bio
            .as_deref()
            .is_some_and(|value| value.chars().count() > PROFILE_BIO_MAX_CHARS)
        {
            return Err(DomainError::Validation(
                "bio must be at most 100 characters".into(),
            ));
        }
        if home_city
            .as_deref()
            .is_some_and(|value| value.chars().count() > PROFILE_HOME_CITY_MAX_CHARS)
        {
            return Err(DomainError::Validation(
                "home city must be at most 50 characters".into(),
            ));
        }
        if home_city
            .as_deref()
            .is_some_and(has_unsafe_identity_characters)
        {
            return Err(DomainError::Validation(
                "home city contains unsupported characters".into(),
            ));
        }

        let current_user = self
            .user_repo
            .find_by_id(user_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("user not found".into()))?;
        if current_user.status != STATUS_ACTIVE {
            return Err(DomainError::Forbidden("active account required".into()));
        }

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

    pub async fn update_avatar(
        &self,
        user_id: Uuid,
        avatar_url: String,
    ) -> Result<(UserProfile, Option<String>), DomainError> {
        if !is_managed_avatar_url(user_id, &avatar_url) {
            return Err(DomainError::Validation("invalid managed avatar URL".into()));
        }
        let (user, previous_avatar_url) =
            self.user_repo.update_avatar(user_id, &avatar_url).await?;
        Ok((user.into(), previous_avatar_url))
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

    #[test]
    fn mcp_token_uses_separate_audience_and_carries_scopes() {
        let secret = "test-secret-at-least-32-chars-long-xx";
        let uid = Uuid::new_v4();
        let scopes = BTreeSet::from([ToolScope::MapsRead, ToolScope::PlansWrite]);
        let token = mint_mcp_token(secret, uid, &scopes).expect("MCP token");
        let claims = verify_claims(secret, &token, MCP_JWT_AUDIENCE).expect("MCP claims");

        assert_eq!(claims.sub, uid);
        assert_eq!(
            claims.scopes,
            vec!["maps:read".to_string(), "plans:write".to_string()]
        );
        assert!(verify_with_secret(secret, &token).is_err());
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
        async fn update_avatar(
            &self,
            _id: Uuid,
            avatar_url: &str,
        ) -> Result<(User, Option<String>), DomainError> {
            let user = self
                .existing
                .clone()
                .ok_or_else(|| DomainError::NotFound("user".into()))?;
            if user.status != STATUS_ACTIVE {
                return Err(DomainError::Forbidden("active account required".into()));
            }
            let previous_avatar_url = user.avatar_url.clone();
            Ok((
                User {
                    avatar_url: Some(avatar_url.to_owned()),
                    ..user
                },
                previous_avatar_url,
            ))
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

    #[tokio::test]
    async fn mcp_token_exchange_binds_requested_scopes_and_active_user() {
        let user = user_with(STATUS_ACTIVE, "unused");
        let user_id = user.id;
        let svc = service(
            MockUsers {
                existing: Some(user),
            },
            true,
        );

        let tokens = svc
            .issue_mcp_token(user_id, vec!["maps:read".into(), "plans:read".into()])
            .await
            .expect("issue MCP token");
        let identity = svc
            .verify_mcp_token(&tokens.access_token)
            .await
            .expect("verify MCP token");

        assert_eq!(identity.user_id, user_id);
        assert_eq!(
            identity.scopes,
            BTreeSet::from([ToolScope::MapsRead, ToolScope::PlansRead])
        );
    }

    #[tokio::test]
    async fn update_profile_rejects_invalid_user_input() {
        let user = user_with(STATUS_ACTIVE, "unused");
        let id = user.id;
        let svc = service(
            MockUsers {
                existing: Some(user),
            },
            true,
        );

        for result in [
            svc.update_profile(id, None, None, None).await,
            svc.update_profile(id, Some("   ".into()), None, None).await,
            svc.update_profile(id, Some("林".repeat(51)), None, None)
                .await,
            svc.update_profile(id, None, Some("旅".repeat(101)), None)
                .await,
            svc.update_profile(id, None, None, Some("杭".repeat(51)))
                .await,
            svc.update_profile(id, Some("\u{202e}admin".into()), None, None)
                .await,
            svc.update_profile(id, None, None, Some("杭\n州".into()))
                .await,
        ] {
            assert!(matches!(result, Err(DomainError::Validation(_))));
        }
    }

    #[tokio::test]
    async fn update_profile_rejects_non_active_accounts() {
        for status in [STATUS_PENDING, STATUS_REJECTED, STATUS_DISABLED] {
            let user = user_with(status, "unused");
            let id = user.id;
            let svc = service(
                MockUsers {
                    existing: Some(user),
                },
                true,
            );

            assert!(matches!(
                svc.update_profile(id, Some("新昵称".into()), None, None)
                    .await,
                Err(DomainError::Forbidden(_))
            ));
        }
    }

    #[tokio::test]
    async fn update_profile_accepts_supported_field_limits() {
        let user = user_with(STATUS_ACTIVE, "unused");
        let id = user.id;
        let svc = service(
            MockUsers {
                existing: Some(user),
            },
            true,
        );
        assert!(
            svc.update_profile(
                id,
                Some("林".repeat(50)),
                Some("旅".repeat(100)),
                Some("杭".repeat(50)),
            )
            .await
            .is_ok()
        );
    }

    #[tokio::test]
    async fn update_avatar_requires_an_active_account_and_a_managed_url() {
        let user = user_with(STATUS_ACTIVE, "unused");
        let id = user.id;
        let svc = service(
            MockUsers {
                existing: Some(user),
            },
            true,
        );
        let url = format!("/uploads/avatar-{id}-{}.png", Uuid::new_v4());
        assert_eq!(
            svc.update_avatar(id, url.clone())
                .await
                .unwrap()
                .0
                .avatar_url,
            Some(url)
        );

        assert!(matches!(
            svc.update_avatar(id, "https://example.com/avatar.png".into())
                .await,
            Err(DomainError::Validation(_))
        ));

        let disabled = user_with(STATUS_DISABLED, "unused");
        let disabled_id = disabled.id;
        let disabled_svc = service(
            MockUsers {
                existing: Some(disabled),
            },
            true,
        );
        assert!(matches!(
            disabled_svc
                .update_avatar(
                    disabled_id,
                    format!("/uploads/avatar-{disabled_id}-{}.png", Uuid::new_v4()),
                )
                .await,
            Err(DomainError::Forbidden(_))
        ));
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
