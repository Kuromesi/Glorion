use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use validator::Validate;

pub const ROLE_USER: &str = "user";
pub const ROLE_ADMIN: &str = "admin";
pub const STATUS_ACTIVE: &str = "active";
pub const STATUS_DISABLED: &str = "disabled";
pub const STATUS_PENDING: &str = "pending";
pub const STATUS_REJECTED: &str = "rejected";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct User {
    pub id: Uuid,
    pub email: Option<String>,
    pub phone: Option<String>,
    #[serde(skip_serializing)]
    pub password_hash: Option<String>,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub role: String,
    pub status: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub bio: Option<String>,
    pub home_city: Option<String>,
}

#[derive(Debug, Validate, Deserialize)]
pub struct RegisterRequest {
    #[validate(email(message = "invalid email"))]
    pub email: String,
    #[validate(length(min = 8, message = "password must be at least 8 characters"))]
    pub password: String,
    #[validate(length(min = 1, max = 50, message = "display name must be 1-50 characters"))]
    pub display_name: String,
}

#[derive(Debug, Deserialize)]
pub struct LoginRequest {
    pub email: String,
    pub password: String,
}

#[derive(Debug, Serialize)]
pub struct AuthTokens {
    pub access_token: String,
    pub expires_in: i64,
}

#[derive(Debug, Serialize)]
pub struct UserProfile {
    pub id: Uuid,
    pub email: Option<String>,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub role: String,
    pub status: String,
    pub created_at: DateTime<Utc>,
    pub bio: Option<String>,
    pub home_city: Option<String>,
}

impl From<User> for UserProfile {
    fn from(u: User) -> Self {
        Self {
            id: u.id,
            email: u.email,
            display_name: u.display_name,
            avatar_url: u.avatar_url,
            role: u.role,
            status: u.status,
            created_at: u.created_at,
            bio: u.bio,
            home_city: u.home_city,
        }
    }
}

#[cfg(test)]
mod user_profile_tests {
    use super::*;
    use chrono::Utc;
    use uuid::Uuid;

    #[test]
    fn profile_carries_role_and_status() {
        let user = User {
            id: Uuid::new_v4(),
            email: Some("a@b.com".into()),
            phone: None,
            password_hash: Some("x".into()),
            display_name: "A".into(),
            avatar_url: None,
            role: ROLE_ADMIN.into(),
            status: STATUS_ACTIVE.into(),
            created_at: Utc::now(),
            updated_at: Utc::now(),
            bio: None,
            home_city: None,
        };
        let profile = UserProfile::from(user);
        assert_eq!(profile.role, "admin");
        assert_eq!(profile.status, "active");
        // password_hash must never serialize into the profile
        let json = serde_json::to_string(&profile).unwrap();
        assert!(!json.contains("password_hash"));
    }
}
