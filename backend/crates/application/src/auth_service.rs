use std::sync::Arc;

use argon2::{
    password_hash::{rand_core::OsRng, SaltString},
    Argon2, PasswordHash, PasswordHasher, PasswordVerifier,
};
use chrono::Utc;
use jsonwebtoken::{decode, encode, DecodingKey, EncodingKey, Header, Validation};
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use validator::Validate;

use domain::error::DomainError;
use domain::user::{AuthTokens, LoginRequest, RegisterRequest, UserProfile};

use crate::ports::UserRepository;

const ACCESS_TOKEN_TTL: i64 = 900; // 15 minutes

#[derive(Debug, Serialize, Deserialize)]
struct Claims {
    sub: Uuid,
    exp: i64,
    iat: i64,
}

pub struct AuthService {
    user_repo: Arc<dyn UserRepository>,
    jwt_secret: String,
}

impl AuthService {
    pub fn new(user_repo: Arc<dyn UserRepository>, jwt_secret: String) -> Self {
        Self {
            user_repo,
            jwt_secret,
        }
    }

    pub async fn register(&self, req: RegisterRequest) -> Result<UserProfile, DomainError> {
        req.validate()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        // Check email uniqueness
        if self
            .user_repo
            .find_by_email(&req.email)
            .await?
            .is_some()
        {
            return Err(DomainError::Conflict("email already registered".into()));
        }

        // Hash password with Argon2
        let salt = SaltString::generate(&mut OsRng);
        let argon2 = Argon2::default();
        let password_hash = argon2
            .hash_password(req.password.as_bytes(), &salt)
            .map_err(|e| DomainError::Internal(format!("password hashing failed: {e}")))?
            .to_string();

        let user = self
            .user_repo
            .create(&req.email, &password_hash, &req.display_name)
            .await?;

        Ok(UserProfile::from(user))
    }

    pub async fn login(&self, req: LoginRequest) -> Result<AuthTokens, DomainError> {
        let user = self
            .user_repo
            .find_by_email(&req.email)
            .await?
            .ok_or(DomainError::Unauthorized)?;

        let stored_hash = user
            .password_hash
            .as_deref()
            .ok_or(DomainError::Unauthorized)?;

        let parsed_hash = PasswordHash::new(stored_hash)
            .map_err(|e| DomainError::Internal(format!("invalid password hash: {e}")))?;

        Argon2::default()
            .verify_password(req.password.as_bytes(), &parsed_hash)
            .map_err(|_| DomainError::Unauthorized)?;

        let now = Utc::now().timestamp();
        let claims = Claims {
            sub: user.id,
            exp: now + ACCESS_TOKEN_TTL,
            iat: now,
        };

        let access_token = encode(
            &Header::default(),
            &claims,
            &EncodingKey::from_secret(self.jwt_secret.as_bytes()),
        )
        .map_err(|e| DomainError::Internal(format!("JWT encoding failed: {e}")))?;

        Ok(AuthTokens {
            access_token,
            expires_in: ACCESS_TOKEN_TTL,
        })
    }

    pub fn verify_token(&self, token: &str) -> Result<Uuid, DomainError> {
        let token_data = decode::<Claims>(
            token,
            &DecodingKey::from_secret(self.jwt_secret.as_bytes()),
            &Validation::default(),
        )
        .map_err(|_| DomainError::Unauthorized)?;

        Ok(token_data.claims.sub)
    }

    pub async fn get_profile(&self, user_id: Uuid) -> Result<UserProfile, DomainError> {
        let user = self
            .user_repo
            .find_by_id(user_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("user not found".into()))?;

        Ok(UserProfile::from(user))
    }
}
