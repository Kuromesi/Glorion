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

use crate::ports::UserRepository;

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
    jwt_secret: String,
    access_token_ttl: i64,
}

impl AuthService {
    pub fn new(
        user_repo: Arc<dyn UserRepository>,
        jwt_secret: String,
        access_token_ttl: i64,
    ) -> Self {
        Self {
            user_repo,
            jwt_secret,
            access_token_ttl,
        }
    }

    pub async fn register(&self, req: RegisterRequest) -> Result<UserProfile, DomainError> {
        req.validate()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        // Check email uniqueness
        if self.user_repo.find_by_email(&req.email).await?.is_some() {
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
