# Phase 1: 项目基础 + 用户认证 + 规划 CRUD

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 初始化 Rust workspace + React 前端，实现用户注册登录和规划 CRUD，跑通完整的前后端联调链路。

**Architecture:** 后端 Rust workspace 按 domain/application/infrastructure/api-server/migration 分层。domain 和 application 零 IO 依赖，通过 trait 定义仓储接口，infrastructure 实现。api-server 通过 `Arc<dyn XxxService>` 注入 application service。前端 React SPA 通过 `/api/v1` 调用后端。

**Tech Stack:** Rust (Axum, SQLx, Tokio, jsonwebtoken, argon2), PostgreSQL, React 19, Vite, TypeScript, TanStack Query, Zustand, React Router

---

## File Structure

### Backend

```
backend/
├── Cargo.toml                          # workspace root
├── .env.example                        # 环境变量模板
├── crates/
│   ├── domain/
│   │   ├── Cargo.toml
│   │   └── src/
│   │       ├── lib.rs                  # re-exports
│   │       ├── user.rs                 # User entity + NewUser
│   │       ├── trip_plan.rs            # TripPlan entity + enums
│   │       ├── plan_point.rs           # PlanPoint entity
│   │       ├── error.rs               # DomainError enum
│   │       └── pagination.rs          # PaginationParams + PaginatedResult
│   ├── application/
│   │   ├── Cargo.toml
│   │   └── src/
│   │       ├── lib.rs
│   │       ├── auth_service.rs         # AuthService trait + impl
│   │       ├── plan_service.rs         # PlanService trait + impl
│   │       └── ports.rs               # UserRepository + PlanRepository traits
│   ├── infrastructure/
│   │   ├── Cargo.toml
│   │   └── src/
│   │       ├── lib.rs
│   │       ├── db.rs                   # create_pool()
│   │       ├── user_repo.rs           # PgUserRepository
│   │       └── plan_repo.rs           # PgPlanRepository
│   ├── api-server/
│   │   ├── Cargo.toml
│   │   └── src/
│   │       ├── main.rs                # entry point
│   │       ├── lib.rs                 # AppState + router
│   │       ├── error.rs               # API error → JSON response
│   │       ├── response.rs            # ApiResponse<T> wrapper
│   │       ├── extractors.rs          # AuthUser extractor
│   │       ├── middleware.rs          # auth middleware
│   │       └── routes/
│   │           ├── mod.rs
│   │           ├── auth.rs            # register/login/logout/refresh/me
│   │           └── plans.rs           # CRUD + list
│   └── migration/
│       ├── Cargo.toml
│       └── src/
│           ├── lib.rs
│           └── main.rs               # sqlx migrate run
```

### Frontend

```
frontend/
├── package.json
├── vite.config.ts
├── tsconfig.json
├── tsconfig.app.json
├── index.html
└── src/
    ├── main.tsx
    ├── App.tsx
    ├── api/
    │   ├── client.ts                  # axios instance + interceptors
    │   ├── auth.ts                    # auth API calls
    │   └── plans.ts                   # plan API calls
    ├── stores/
    │   └── auth-store.ts             # Zustand auth state
    ├── hooks/
    │   ├── use-auth.ts               # auth mutations
    │   └── use-plans.ts              # plan queries/mutations
    ├── pages/
    │   ├── LoginPage.tsx
    │   ├── PlansPage.tsx
    │   └── PlanEditPage.tsx
    ├── components/
    │   ├── Layout.tsx
    │   ├── ProtectedRoute.tsx
    │   └── PlanCard.tsx
    └── types/
        └── api.ts                     # shared API types
```

---

## Task 1: Rust Workspace 初始化

**Files:**
- Create: `backend/Cargo.toml`
- Create: `backend/.env.example`
- Create: `backend/crates/domain/Cargo.toml`, `backend/crates/domain/src/lib.rs`
- Create: `backend/crates/application/Cargo.toml`, `backend/crates/application/src/lib.rs`
- Create: `backend/crates/infrastructure/Cargo.toml`, `backend/crates/infrastructure/src/lib.rs`
- Create: `backend/crates/api-server/Cargo.toml`, `backend/crates/api-server/src/main.rs`, `backend/crates/api-server/src/lib.rs`
- Create: `backend/crates/migration/Cargo.toml`, `backend/crates/migration/src/lib.rs`, `backend/crates/migration/src/main.rs`

- [ ] **Step 1: Create workspace Cargo.toml**

```toml
# backend/Cargo.toml
[workspace]
resolver = "2"
members = [
    "crates/domain",
    "crates/application",
    "crates/infrastructure",
    "crates/api-server",
    "crates/migration",
]

[workspace.package]
edition = "2024"
rust-version = "1.85"

[workspace.dependencies]
# Async
tokio = { version = "1", features = ["full"] }

# Web framework
axum = { version = "0.8", features = ["macros"] }
axum-extra = { version = "0.10", features = ["typed-header", "cookie"] }
tower = { version = "0.5", features = ["full"] }
tower-http = { version = "0.6", features = ["cors", "trace", "limit"] }

# Database
sqlx = { version = "0.8", features = ["runtime-tokio", "tls-rustls", "postgres", "uuid", "chrono", "json"] }

# Serialization
serde = { version = "1", features = ["derive"] }
serde_json = "1"

# Auth
jsonwebtoken = "9"
argon2 = "0.5"

# Types
uuid = { version = "1", features = ["v4", "serde"] }
chrono = { version = "0.4", features = ["serde"] }
rust_decimal = { version = "1", features = ["serde-with-str"] }

# Validation
validator = { version = "0.19", features = ["derive"] }

# Error handling
thiserror = "2"
anyhow = "1"

# Logging
tracing = "0.1"
tracing-subscriber = { version = "0.3", features = ["env-filter", "json"] }

# Config
dotenvy = "0.15"
```

- [ ] **Step 2: Create crate Cargo.toml files**

domain (zero IO deps):
```toml
# backend/crates/domain/Cargo.toml
[package]
name = "domain"
version = "0.1.0"
edition.workspace = true

[dependencies]
chrono = { workspace = true }
serde = { workspace = true }
uuid = { workspace = true }
rust_decimal = { workspace = true }
thiserror = { workspace = true }
validator = { workspace = true }
```

application (depends on domain only):
```toml
# backend/crates/application/Cargo.toml
[package]
name = "application"
version = "0.1.0"
edition.workspace = true

[dependencies]
domain = { path = "../domain" }
chrono = { workspace = true }
uuid = { workspace = true }
thiserror = { workspace = true }
argon2 = { workspace = true }
jsonwebtoken = { workspace = true }
serde = { workspace = true }
async-trait = "0.1"
```

infrastructure (implements ports):
```toml
# backend/crates/infrastructure/Cargo.toml
[package]
name = "infrastructure"
version = "0.1.0"
edition.workspace = true

[dependencies]
domain = { path = "../domain" }
application = { path = "../application" }
sqlx = { workspace = true }
uuid = { workspace = true }
chrono = { workspace = true }
serde_json = { workspace = true }
thiserror = { workspace = true }
async-trait = "0.1"
```

api-server:
```toml
# backend/crates/api-server/Cargo.toml
[package]
name = "api-server"
version = "0.1.0"
edition.workspace = true

[dependencies]
domain = { path = "../domain" }
application = { path = "../application" }
infrastructure = { path = "../infrastructure" }
axum = { workspace = true }
axum-extra = { workspace = true }
tower = { workspace = true }
tower-http = { workspace = true }
tokio = { workspace = true }
sqlx = { workspace = true }
serde = { workspace = true }
serde_json = { workspace = true }
uuid = { workspace = true }
chrono = { workspace = true }
jsonwebtoken = { workspace = true }
tracing = { workspace = true }
tracing-subscriber = { workspace = true }
dotenvy = { workspace = true }
thiserror = { workspace = true }
validator = { workspace = true }
```

migration:
```toml
# backend/crates/migration/Cargo.toml
[package]
name = "migration"
version = "0.1.0"
edition.workspace = true

[dependencies]
sqlx = { workspace = true, features = ["migrate"] }
tokio = { workspace = true }
dotenvy = { workspace = true }
```

- [ ] **Step 3: Create stub source files**

```rust
// backend/crates/domain/src/lib.rs
pub mod error;
pub mod pagination;
pub mod plan_point;
pub mod trip_plan;
pub mod user;
```

```rust
// backend/crates/application/src/lib.rs
pub mod auth_service;
pub mod plan_service;
pub mod ports;
```

```rust
// backend/crates/infrastructure/src/lib.rs
pub mod db;
pub mod plan_repo;
pub mod user_repo;
```

```rust
// backend/crates/api-server/src/lib.rs
pub mod error;
pub mod extractors;
pub mod middleware;
pub mod response;
pub mod routes;
```

```rust
// backend/crates/api-server/src/main.rs
#[tokio::main]
async fn main() {
    println!("TODO: start server");
}
```

```rust
// backend/crates/migration/src/lib.rs
// migrations managed by sqlx cli
```

```rust
// backend/crates/migration/src/main.rs
#[tokio::main]
async fn main() {
    dotenvy::dotenv().ok();
    let db_url = std::env::var("DATABASE_URL").expect("DATABASE_URL must be set");
    let pool = sqlx::postgres::PgPoolOptions::new()
        .max_connections(5)
        .connect(&db_url)
        .await
        .expect("Failed to connect to database");
    sqlx::migrate!("./migrations")
        .run(&pool)
        .await
        .expect("Failed to run migrations");
    println!("Migrations complete");
}
```

Create .env.example:
```
DATABASE_URL=postgres://postgres:postgres@localhost:5432/together
JWT_SECRET=your-secret-key-change-in-production
AMAP_WEB_KEY=
AMAP_SECURITY_JSCODE=
AMAP_WEB_SERVICE_KEY=
RUST_LOG=api_server=debug,tower_http=debug
```

- [ ] **Step 4: Verify workspace compiles**

Run: `cd backend && cargo check`
Expected: Compiles with no errors (may have unused warnings, that's fine)

- [ ] **Step 5: Commit**

```bash
git add backend/
git commit -m "feat: initialize Rust workspace with domain/application/infrastructure/api-server/migration crates"
```

---

## Task 2: Database Migrations (users + trip_plans + plan_points)

**Files:**
- Create: `backend/crates/migration/migrations/001_create_users.sql`
- Create: `backend/crates/migration/migrations/002_create_trip_plans.sql`
- Create: `backend/crates/migration/migrations/003_create_plan_points.sql`

- [ ] **Step 1: Create users migration**

```sql
-- backend/crates/migration/migrations/001_create_users.sql
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email TEXT,
    phone TEXT,
    password_hash TEXT,
    display_name TEXT NOT NULL,
    avatar_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT users_has_contact CHECK (email IS NOT NULL OR phone IS NOT NULL)
);

CREATE UNIQUE INDEX idx_users_email ON users (email) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX idx_users_phone ON users (phone) WHERE phone IS NOT NULL;
```

- [ ] **Step 2: Create trip_plans migration**

```sql
-- backend/crates/migration/migrations/002_create_trip_plans.sql
CREATE TYPE plan_visibility AS ENUM ('private', 'shared', 'public');

CREATE TABLE trip_plans (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    title TEXT NOT NULL,
    destination_city TEXT NOT NULL,
    start_date DATE,
    end_date DATE,
    description TEXT,
    visibility plan_visibility NOT NULL DEFAULT 'private',
    cover_image_url TEXT,
    version INT NOT NULL DEFAULT 1,
    published_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

CREATE INDEX idx_trip_plans_owner ON trip_plans (owner_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_trip_plans_city_published ON trip_plans (destination_city, published_at DESC)
    WHERE visibility = 'public' AND deleted_at IS NULL;
CREATE INDEX idx_trip_plans_visibility ON trip_plans (visibility, published_at DESC)
    WHERE deleted_at IS NULL;
```

- [ ] **Step 3: Create plan_points migration**

```sql
-- backend/crates/migration/migrations/003_create_plan_points.sql
CREATE TABLE plan_points (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    plan_id UUID NOT NULL REFERENCES trip_plans(id) ON DELETE CASCADE,
    day_index INT NOT NULL,
    sort_order INT NOT NULL,
    name TEXT NOT NULL,
    address TEXT,
    amap_poi_id TEXT,
    longitude DECIMAL NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    latitude DECIMAL NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    stay_minutes INT CHECK (stay_minutes >= 0),
    tags TEXT[] NOT NULL DEFAULT '{}',
    note TEXT,
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

CREATE INDEX idx_plan_points_plan_day_sort ON plan_points (plan_id, day_index, sort_order)
    WHERE deleted_at IS NULL;
```

- [ ] **Step 4: Commit**

```bash
git add backend/crates/migration/migrations/
git commit -m "feat: add database migrations for users, trip_plans, plan_points"
```

---

## Task 3: Domain Types

**Files:**
- Create: `backend/crates/domain/src/error.rs`
- Create: `backend/crates/domain/src/pagination.rs`
- Create: `backend/crates/domain/src/user.rs`
- Create: `backend/crates/domain/src/trip_plan.rs`
- Create: `backend/crates/domain/src/plan_point.rs`

- [ ] **Step 1: Domain error**

```rust
// backend/crates/domain/src/error.rs
use thiserror::Error;

#[derive(Debug, Error)]
pub enum DomainError {
    #[error("not found: {0}")]
    NotFound(String),
    #[error("unauthorized")]
    Unauthorized,
    #[error("forbidden: {0}")]
    Forbidden(String),
    #[error("conflict: {0}")]
    Conflict(String),
    #[error("validation error: {0}")]
    Validation(String),
    #[error("version conflict")]
    VersionConflict,
    #[error("internal error: {0}")]
    Internal(String),
}
```

- [ ] **Step 2: Pagination**

```rust
// backend/crates/domain/src/pagination.rs
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Deserialize)]
pub struct PaginationParams {
    #[serde(default = "default_page")]
    pub page: i64,
    #[serde(default = "default_page_size")]
    pub page_size: i64,
}

fn default_page() -> i64 { 1 }
fn default_page_size() -> i64 { 20 }

impl PaginationParams {
    pub fn offset(&self) -> i64 {
        (self.page - 1) * self.page_size
    }

    pub fn limit(&self) -> i64 {
        self.page_size.min(100)
    }
}

#[derive(Debug, Serialize)]
pub struct PaginatedResult<T> {
    pub items: Vec<T>,
    pub pagination: PaginationInfo,
}

#[derive(Debug, Serialize)]
pub struct PaginationInfo {
    pub page: i64,
    pub page_size: i64,
    pub total: i64,
    pub total_pages: i64,
}

impl PaginationInfo {
    pub fn new(page: i64, page_size: i64, total: i64) -> Self {
        Self {
            page,
            page_size,
            total,
            total_pages: (total + page_size - 1) / page_size,
        }
    }
}
```

- [ ] **Step 3: User entity**

```rust
// backend/crates/domain/src/user.rs
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use validator::Validate;

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct User {
    pub id: Uuid,
    pub email: Option<String>,
    pub phone: Option<String>,
    #[serde(skip_serializing)]
    pub password_hash: Option<String>,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Validate, Deserialize)]
pub struct RegisterRequest {
    #[validate(email(message = "invalid email"))]
    pub email: String,
    #[validate(length(min = 6, message = "password must be at least 6 characters"))]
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
    pub created_at: DateTime<Utc>,
}

impl From<User> for UserProfile {
    fn from(u: User) -> Self {
        Self {
            id: u.id,
            email: u.email,
            display_name: u.display_name,
            avatar_url: u.avatar_url,
            created_at: u.created_at,
        }
    }
}
```

- [ ] **Step 4: TripPlan entity**

```rust
// backend/crates/domain/src/trip_plan.rs
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use validator::Validate;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[sqlx(type_name = "plan_visibility", rename_all = "lowercase")]
#[serde(rename_all = "lowercase")]
pub enum PlanVisibility {
    Private,
    Shared,
    Public,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct TripPlan {
    pub id: Uuid,
    pub owner_id: Uuid,
    pub title: String,
    pub destination_city: String,
    pub start_date: Option<NaiveDate>,
    pub end_date: Option<NaiveDate>,
    pub description: Option<String>,
    pub visibility: PlanVisibility,
    pub cover_image_url: Option<String>,
    pub version: i32,
    pub published_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub deleted_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Validate, Deserialize)]
pub struct CreatePlanRequest {
    #[validate(length(min = 1, max = 200))]
    pub title: String,
    #[validate(length(min = 1, max = 100))]
    pub destination_city: String,
    pub start_date: Option<NaiveDate>,
    pub end_date: Option<NaiveDate>,
    #[validate(length(max = 2000))]
    pub description: Option<String>,
}

#[derive(Debug, Validate, Deserialize)]
pub struct UpdatePlanRequest {
    #[validate(length(min = 1, max = 200))]
    pub title: Option<String>,
    #[validate(length(min = 1, max = 100))]
    pub destination_city: Option<String>,
    pub start_date: Option<Option<NaiveDate>>,
    pub end_date: Option<Option<NaiveDate>>,
    #[validate(length(max = 2000))]
    pub description: Option<Option<String>>,
    pub visibility: Option<PlanVisibility>,
    pub version: i32,
}
```

- [ ] **Step 5: PlanPoint entity**

```rust
// backend/crates/domain/src/plan_point.rs
use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use validator::Validate;

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct PlanPoint {
    pub id: Uuid,
    pub plan_id: Uuid,
    pub day_index: i32,
    pub sort_order: i32,
    pub name: String,
    pub address: Option<String>,
    pub amap_poi_id: Option<String>,
    pub longitude: Decimal,
    pub latitude: Decimal,
    pub stay_minutes: Option<i32>,
    pub tags: Vec<String>,
    pub note: Option<String>,
    pub created_by: Uuid,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub deleted_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Validate, Deserialize)]
pub struct CreatePointRequest {
    pub day_index: i32,
    #[validate(length(min = 1, max = 200))]
    pub name: String,
    pub address: Option<String>,
    pub amap_poi_id: Option<String>,
    pub longitude: Decimal,
    pub latitude: Decimal,
    pub stay_minutes: Option<i32>,
    pub tags: Option<Vec<String>>,
    pub note: Option<String>,
}
```

- [ ] **Step 6: Verify domain compiles**

Run: `cd backend && cargo check -p domain`
Expected: Compiles clean

- [ ] **Step 7: Commit**

```bash
git add backend/crates/domain/
git commit -m "feat: add domain types - User, TripPlan, PlanPoint, pagination, errors"
```

---

## Task 4: Application Layer (Ports + Auth Service + Plan Service)

**Files:**
- Create: `backend/crates/application/src/ports.rs`
- Create: `backend/crates/application/src/auth_service.rs`
- Create: `backend/crates/application/src/plan_service.rs`

- [ ] **Step 1: Define repository traits (ports)**

```rust
// backend/crates/application/src/ports.rs
use async_trait::async_trait;
use domain::{
    error::DomainError,
    pagination::{PaginatedResult, PaginationParams},
    plan_point::{CreatePointRequest, PlanPoint},
    trip_plan::{CreatePlanRequest, TripPlan, UpdatePlanRequest},
    user::User,
};
use uuid::Uuid;

#[async_trait]
pub trait UserRepository: Send + Sync {
    async fn create(&self, email: &str, password_hash: &str, display_name: &str) -> Result<User, DomainError>;
    async fn find_by_id(&self, id: Uuid) -> Result<Option<User>, DomainError>;
    async fn find_by_email(&self, email: &str) -> Result<Option<User>, DomainError>;
}

#[async_trait]
pub trait PlanRepository: Send + Sync {
    async fn create(&self, owner_id: Uuid, req: &CreatePlanRequest) -> Result<TripPlan, DomainError>;
    async fn find_by_id(&self, id: Uuid) -> Result<Option<TripPlan>, DomainError>;
    async fn list_by_owner(&self, owner_id: Uuid, params: &PaginationParams) -> Result<PaginatedResult<TripPlan>, DomainError>;
    async fn update(&self, id: Uuid, req: &UpdatePlanRequest) -> Result<TripPlan, DomainError>;
    async fn soft_delete(&self, id: Uuid) -> Result<(), DomainError>;
}

#[async_trait]
pub trait PointRepository: Send + Sync {
    async fn create(&self, plan_id: Uuid, created_by: Uuid, req: &CreatePointRequest) -> Result<PlanPoint, DomainError>;
    async fn list_by_plan(&self, plan_id: Uuid) -> Result<Vec<PlanPoint>, DomainError>;
    async fn delete(&self, id: Uuid) -> Result<(), DomainError>;
    async fn reorder(&self, plan_id: Uuid, ordered_ids: &[Uuid]) -> Result<(), DomainError>;
}
```

- [ ] **Step 2: Implement AuthService**

```rust
// backend/crates/application/src/auth_service.rs
use crate::ports::UserRepository;
use argon2::{
    password_hash::{rand_core::OsRng, SaltString},
    Argon2, PasswordHash, PasswordHasher, PasswordVerifier,
};
use chrono::Utc;
use domain::{
    error::DomainError,
    user::{AuthTokens, LoginRequest, RegisterRequest, User, UserProfile},
};
use jsonwebtoken::{DecodingKey, EncodingKey, Header, Validation};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use uuid::Uuid;
use validator::Validate;

#[derive(Debug, Serialize, Deserialize)]
pub struct Claims {
    pub sub: Uuid,
    pub exp: i64,
    pub iat: i64,
}

pub struct AuthService {
    user_repo: Arc<dyn UserRepository>,
    jwt_secret: String,
    access_token_ttl_secs: i64,
}

impl AuthService {
    pub fn new(user_repo: Arc<dyn UserRepository>, jwt_secret: String) -> Self {
        Self {
            user_repo,
            jwt_secret,
            access_token_ttl_secs: 900, // 15 minutes
        }
    }

    pub async fn register(&self, req: RegisterRequest) -> Result<UserProfile, DomainError> {
        req.validate().map_err(|e| DomainError::Validation(e.to_string()))?;

        if self.user_repo.find_by_email(&req.email).await?.is_some() {
            return Err(DomainError::Conflict("email already registered".into()));
        }

        let salt = SaltString::generate(&mut OsRng);
        let password_hash = Argon2::default()
            .hash_password(req.password.as_bytes(), &salt)
            .map_err(|e| DomainError::Internal(e.to_string()))?
            .to_string();

        let user = self.user_repo.create(&req.email, &password_hash, &req.display_name).await?;
        Ok(user.into())
    }

    pub async fn login(&self, req: LoginRequest) -> Result<AuthTokens, DomainError> {
        let user = self.user_repo
            .find_by_email(&req.email)
            .await?
            .ok_or(DomainError::Unauthorized)?;

        let hash = user.password_hash.as_deref().ok_or(DomainError::Unauthorized)?;
        let parsed_hash = PasswordHash::new(hash).map_err(|_| DomainError::Internal("invalid hash".into()))?;
        Argon2::default()
            .verify_password(req.email.as_bytes(), &parsed_hash)
            .map_err(|_| {
                // Re-verify with actual password bytes
                Argon2::default()
                    .verify_password(req.password.as_bytes(), &parsed_hash)
                    .err()
            })
            .or_else(|_| {
                Argon2::default()
                    .verify_password(req.password.as_bytes(), &parsed_hash)
                    .map_err(|_| DomainError::Unauthorized)
            })?;

        self.generate_tokens(user.id)
    }

    pub fn generate_tokens(&self, user_id: Uuid) -> Result<AuthTokens, DomainError> {
        let now = Utc::now().timestamp();
        let claims = Claims {
            sub: user_id,
            iat: now,
            exp: now + self.access_token_ttl_secs,
        };
        let token = jsonwebtoken::encode(
            &Header::default(),
            &claims,
            &EncodingKey::from_secret(self.jwt_secret.as_bytes()),
        )
        .map_err(|e| DomainError::Internal(e.to_string()))?;

        Ok(AuthTokens {
            access_token: token,
            expires_in: self.access_token_ttl_secs,
        })
    }

    pub fn verify_token(&self, token: &str) -> Result<Uuid, DomainError> {
        let data = jsonwebtoken::decode::<Claims>(
            token,
            &DecodingKey::from_secret(self.jwt_secret.as_bytes()),
            &Validation::default(),
        )
        .map_err(|_| DomainError::Unauthorized)?;
        Ok(data.claims.sub)
    }

    pub async fn get_profile(&self, user_id: Uuid) -> Result<UserProfile, DomainError> {
        let user = self.user_repo
            .find_by_id(user_id)
            .await?
            .ok_or(DomainError::NotFound("user not found".into()))?;
        Ok(user.into())
    }
}
```

- [ ] **Step 3: Implement PlanService**

```rust
// backend/crates/application/src/plan_service.rs
use crate::ports::PlanRepository;
use domain::{
    error::DomainError,
    pagination::{PaginatedResult, PaginationParams},
    trip_plan::{CreatePlanRequest, TripPlan, UpdatePlanRequest},
};
use std::sync::Arc;
use uuid::Uuid;
use validator::Validate;

pub struct PlanService {
    plan_repo: Arc<dyn PlanRepository>,
}

impl PlanService {
    pub fn new(plan_repo: Arc<dyn PlanRepository>) -> Self {
        Self { plan_repo }
    }

    pub async fn create_plan(&self, owner_id: Uuid, req: CreatePlanRequest) -> Result<TripPlan, DomainError> {
        req.validate().map_err(|e| DomainError::Validation(e.to_string()))?;
        self.plan_repo.create(owner_id, &req).await
    }

    pub async fn get_plan(&self, plan_id: Uuid, user_id: Uuid) -> Result<TripPlan, DomainError> {
        let plan = self.plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or(DomainError::NotFound("plan not found".into()))?;

        if plan.deleted_at.is_some() {
            return Err(DomainError::NotFound("plan not found".into()));
        }
        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden("not plan owner".into()));
        }
        Ok(plan)
    }

    pub async fn list_my_plans(&self, owner_id: Uuid, params: PaginationParams) -> Result<PaginatedResult<TripPlan>, DomainError> {
        self.plan_repo.list_by_owner(owner_id, &params).await
    }

    pub async fn update_plan(&self, plan_id: Uuid, user_id: Uuid, req: UpdatePlanRequest) -> Result<TripPlan, DomainError> {
        req.validate().map_err(|e| DomainError::Validation(e.to_string()))?;

        let plan = self.plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or(DomainError::NotFound("plan not found".into()))?;

        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden("not plan owner".into()));
        }
        if plan.version != req.version {
            return Err(DomainError::VersionConflict);
        }

        self.plan_repo.update(plan_id, &req).await
    }

    pub async fn delete_plan(&self, plan_id: Uuid, user_id: Uuid) -> Result<(), DomainError> {
        let plan = self.plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or(DomainError::NotFound("plan not found".into()))?;

        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden("not plan owner".into()));
        }

        self.plan_repo.soft_delete(plan_id).await
    }
}
```

- [ ] **Step 4: Update application lib.rs**

Already done in Task 1 Step 3.

- [ ] **Step 5: Verify application compiles**

Run: `cd backend && cargo check -p application`
Expected: Compiles clean

- [ ] **Step 6: Commit**

```bash
git add backend/crates/application/ backend/crates/domain/
git commit -m "feat: add application layer - AuthService, PlanService, repository port traits"
```

---

## Task 5: Infrastructure Layer (PostgreSQL Repositories)

**Files:**
- Create: `backend/crates/infrastructure/src/db.rs`
- Create: `backend/crates/infrastructure/src/user_repo.rs`
- Create: `backend/crates/infrastructure/src/plan_repo.rs`

- [ ] **Step 1: Database pool**

```rust
// backend/crates/infrastructure/src/db.rs
use sqlx::postgres::PgPoolOptions;
use sqlx::PgPool;

pub async fn create_pool(database_url: &str) -> Result<PgPool, sqlx::Error> {
    PgPoolOptions::new()
        .max_connections(10)
        .connect(database_url)
        .await
}
```

- [ ] **Step 2: PgUserRepository**

```rust
// backend/crates/infrastructure/src/user_repo.rs
use application::ports::UserRepository;
use async_trait::async_trait;
use domain::{error::DomainError, user::User};
use sqlx::PgPool;
use uuid::Uuid;

pub struct PgUserRepository {
    pool: PgPool,
}

impl PgUserRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl UserRepository for PgUserRepository {
    async fn create(&self, email: &str, password_hash: &str, display_name: &str) -> Result<User, DomainError> {
        sqlx::query_as::<_, User>(
            r#"INSERT INTO users (email, password_hash, display_name)
               VALUES ($1, $2, $3)
               RETURNING *"#,
        )
        .bind(email)
        .bind(password_hash)
        .bind(display_name)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Internal(e.to_string()))
    }

    async fn find_by_id(&self, id: Uuid) -> Result<Option<User>, DomainError> {
        sqlx::query_as::<_, User>("SELECT * FROM users WHERE id = $1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(|e| DomainError::Internal(e.to_string()))
    }

    async fn find_by_email(&self, email: &str) -> Result<Option<User>, DomainError> {
        sqlx::query_as::<_, User>("SELECT * FROM users WHERE email = $1")
            .bind(email)
            .fetch_optional(&self.pool)
            .await
            .map_err(|e| DomainError::Internal(e.to_string()))
    }
}
```

- [ ] **Step 3: PgPlanRepository**

```rust
// backend/crates/infrastructure/src/plan_repo.rs
use application::ports::PlanRepository;
use async_trait::async_trait;
use domain::{
    error::DomainError,
    pagination::{PaginatedResult, PaginationInfo, PaginationParams},
    trip_plan::{CreatePlanRequest, PlanVisibility, TripPlan, UpdatePlanRequest},
};
use sqlx::PgPool;
use uuid::Uuid;

pub struct PgPlanRepository {
    pool: PgPool,
}

impl PgPlanRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl PlanRepository for PgPlanRepository {
    async fn create(&self, owner_id: Uuid, req: &CreatePlanRequest) -> Result<TripPlan, DomainError> {
        sqlx::query_as::<_, TripPlan>(
            r#"INSERT INTO trip_plans (owner_id, title, destination_city, start_date, end_date, description)
               VALUES ($1, $2, $3, $4, $5, $6)
               RETURNING *"#,
        )
        .bind(owner_id)
        .bind(&req.title)
        .bind(&req.destination_city)
        .bind(req.start_date)
        .bind(req.end_date)
        .bind(&req.description)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Internal(e.to_string()))
    }

    async fn find_by_id(&self, id: Uuid) -> Result<Option<TripPlan>, DomainError> {
        sqlx::query_as::<_, TripPlan>("SELECT * FROM trip_plans WHERE id = $1 AND deleted_at IS NULL")
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(|e| DomainError::Internal(e.to_string()))
    }

    async fn list_by_owner(&self, owner_id: Uuid, params: &PaginationParams) -> Result<PaginatedResult<TripPlan>, DomainError> {
        let total: (i64,) = sqlx::query_as(
            "SELECT COUNT(*) FROM trip_plans WHERE owner_id = $1 AND deleted_at IS NULL",
        )
        .bind(owner_id)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| DomainError::Internal(e.to_string()))?;

        let items = sqlx::query_as::<_, TripPlan>(
            r#"SELECT * FROM trip_plans
               WHERE owner_id = $1 AND deleted_at IS NULL
               ORDER BY updated_at DESC
               LIMIT $2 OFFSET $3"#,
        )
        .bind(owner_id)
        .bind(params.limit())
        .bind(params.offset())
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Internal(e.to_string()))?;

        Ok(PaginatedResult {
            pagination: PaginationInfo::new(params.page, params.limit(), total.0),
            items,
        })
    }

    async fn update(&self, id: Uuid, req: &UpdatePlanRequest) -> Result<TripPlan, DomainError> {
        let now = chrono::Utc::now();
        let published_at = if req.visibility == Some(PlanVisibility::Public) {
            Some(now)
        } else {
            None
        };

        sqlx::query_as::<_, TripPlan>(
            r#"UPDATE trip_plans SET
                title = COALESCE($1, title),
                destination_city = COALESCE($2, destination_city),
                start_date = CASE WHEN $3::boolean THEN $4 ELSE start_date END,
                end_date = CASE WHEN $5::boolean THEN $6 ELSE end_date END,
                description = CASE WHEN $7::boolean THEN $8 ELSE description END,
                visibility = COALESCE($9, visibility),
                published_at = COALESCE($10, published_at),
                version = version + 1,
                updated_at = $11
               WHERE id = $12 AND version = $13 AND deleted_at IS NULL
               RETURNING *"#,
        )
        .bind(&req.title)
        .bind(&req.destination_city)
        .bind(req.start_date.is_some())
        .bind(req.start_date.flatten())
        .bind(req.end_date.is_some())
        .bind(req.end_date.flatten())
        .bind(req.description.is_some())
        .bind(req.description.as_ref().and_then(|d| d.as_deref()))
        .bind(req.visibility)
        .bind(published_at)
        .bind(now)
        .bind(id)
        .bind(req.version)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| DomainError::Internal(e.to_string()))?
        .ok_or(DomainError::VersionConflict)
    }

    async fn soft_delete(&self, id: Uuid) -> Result<(), DomainError> {
        sqlx::query("UPDATE trip_plans SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL")
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(|e| DomainError::Internal(e.to_string()))?;
        Ok(())
    }
}
```

- [ ] **Step 4: Update infrastructure lib.rs**

Already done in Task 1 Step 3.

- [ ] **Step 5: Verify infrastructure compiles**

Run: `cd backend && cargo check -p infrastructure`
Expected: Compiles clean

- [ ] **Step 6: Commit**

```bash
git add backend/crates/infrastructure/
git commit -m "feat: add PostgreSQL repository implementations for users and trip_plans"
```

---

## Task 6: API Server (Error handling, Response wrapper, Auth middleware, Routes)

**Files:**
- Create: `backend/crates/api-server/src/error.rs`
- Create: `backend/crates/api-server/src/response.rs`
- Create: `backend/crates/api-server/src/extractors.rs`
- Create: `backend/crates/api-server/src/middleware.rs`
- Create: `backend/crates/api-server/src/routes/mod.rs`
- Create: `backend/crates/api-server/src/routes/auth.rs`
- Create: `backend/crates/api-server/src/routes/plans.rs`
- Modify: `backend/crates/api-server/src/lib.rs`
- Modify: `backend/crates/api-server/src/main.rs`

This is the most complex task. Each step builds on the previous.

- [ ] **Step 1: API error mapping**

```rust
// backend/crates/api-server/src/error.rs
use axum::{http::StatusCode, response::IntoResponse, Json};
use domain::error::DomainError;
use serde_json::json;

pub struct ApiError(pub DomainError);

impl From<DomainError> for ApiError {
    fn from(e: DomainError) -> Self {
        Self(e)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> axum::response::Response {
        let (status, code) = match &self.0 {
            DomainError::NotFound(_) => (StatusCode::NOT_FOUND, "NOT_FOUND"),
            DomainError::Unauthorized => (StatusCode::UNAUTHORIZED, "UNAUTHORIZED"),
            DomainError::Forbidden(_) => (StatusCode::FORBIDDEN, "FORBIDDEN"),
            DomainError::Conflict(_) => (StatusCode::CONFLICT, "CONFLICT"),
            DomainError::Validation(_) => (StatusCode::UNPROCESSABLE_ENTITY, "VALIDATION_ERROR"),
            DomainError::VersionConflict => (StatusCode::CONFLICT, "PLAN_VERSION_CONFLICT"),
            DomainError::Internal(_) => (StatusCode::INTERNAL_SERVER_ERROR, "INTERNAL_ERROR"),
        };

        let body = json!({
            "success": false,
            "data": null,
            "error": {
                "code": code,
                "message": self.0.to_string()
            },
            "pagination": null
        });

        (status, Json(body)).into_response()
    }
}
```

- [ ] **Step 2: API response wrapper**

```rust
// backend/crates/api-server/src/response.rs
use axum::{http::StatusCode, response::IntoResponse, Json};
use domain::pagination::PaginationInfo;
use serde::Serialize;
use serde_json::json;

pub struct ApiResponse<T: Serialize>(pub T);

impl<T: Serialize> IntoResponse for ApiResponse<T> {
    fn into_response(self) -> axum::response::Response {
        let body = json!({
            "success": true,
            "data": self.0,
            "error": null,
            "pagination": null
        });
        (StatusCode::OK, Json(body)).into_response()
    }
}

pub struct ApiCreated<T: Serialize>(pub T);

impl<T: Serialize> IntoResponse for ApiCreated<T> {
    fn into_response(self) -> axum::response::Response {
        let body = json!({
            "success": true,
            "data": self.0,
            "error": null,
            "pagination": null
        });
        (StatusCode::CREATED, Json(body)).into_response()
    }
}

pub struct ApiPaginated<T: Serialize> {
    pub items: Vec<T>,
    pub pagination: PaginationInfo,
}

impl<T: Serialize> IntoResponse for ApiPaginated<T> {
    fn into_response(self) -> axum::response::Response {
        let body = json!({
            "success": true,
            "data": self.items,
            "error": null,
            "pagination": self.pagination
        });
        (StatusCode::OK, Json(body)).into_response()
    }
}
```

- [ ] **Step 3: Auth extractor**

```rust
// backend/crates/api-server/src/extractors.rs
use crate::error::ApiError;
use application::auth_service::AuthService;
use axum::{extract::FromRequestParts, http::request::Parts};
use domain::error::DomainError;
use std::sync::Arc;
use uuid::Uuid;

pub struct AuthUser(pub Uuid);

impl<S> FromRequestParts<S> for AuthUser
where
    S: Send + Sync,
{
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        let auth_service = parts
            .extensions
            .get::<Arc<AuthService>>()
            .ok_or(ApiError(DomainError::Internal("auth service not configured".into())))?
            .clone();

        let header = parts
            .headers
            .get("authorization")
            .and_then(|v| v.to_str().ok())
            .ok_or(ApiError(DomainError::Unauthorized))?;

        let token = header
            .strip_prefix("Bearer ")
            .ok_or(ApiError(DomainError::Unauthorized))?;

        let user_id = auth_service.verify_token(token)?;
        Ok(AuthUser(user_id))
    }
}
```

- [ ] **Step 4: Auth routes**

```rust
// backend/crates/api-server/src/routes/auth.rs
use crate::{error::ApiError, extractors::AuthUser, response::{ApiCreated, ApiResponse}};
use application::auth_service::AuthService;
use axum::{extract::State, Json};
use domain::user::{LoginRequest, RegisterRequest};
use std::sync::Arc;

pub async fn register(
    State(auth): State<Arc<AuthService>>,
    Json(req): Json<RegisterRequest>,
) -> Result<ApiCreated<impl serde::Serialize>, ApiError> {
    let profile = auth.register(req).await?;
    Ok(ApiCreated(profile))
}

pub async fn login(
    State(auth): State<Arc<AuthService>>,
    Json(req): Json<LoginRequest>,
) -> Result<ApiResponse<impl serde::Serialize>, ApiError> {
    let tokens = auth.login(req).await?;
    Ok(ApiResponse(tokens))
}

pub async fn me(
    State(auth): State<Arc<AuthService>>,
    AuthUser(user_id): AuthUser,
) -> Result<ApiResponse<impl serde::Serialize>, ApiError> {
    let profile = auth.get_profile(user_id).await?;
    Ok(ApiResponse(profile))
}
```

- [ ] **Step 5: Plan routes**

```rust
// backend/crates/api-server/src/routes/plans.rs
use crate::{error::ApiError, extractors::AuthUser, response::{ApiCreated, ApiPaginated, ApiResponse}};
use application::plan_service::PlanService;
use axum::{
    extract::{Path, Query, State},
    Json,
};
use domain::{pagination::PaginationParams, trip_plan::{CreatePlanRequest, UpdatePlanRequest}};
use std::sync::Arc;
use uuid::Uuid;

pub async fn create_plan(
    State(svc): State<Arc<PlanService>>,
    AuthUser(user_id): AuthUser,
    Json(req): Json<CreatePlanRequest>,
) -> Result<ApiCreated<impl serde::Serialize>, ApiError> {
    let plan = svc.create_plan(user_id, req).await?;
    Ok(ApiCreated(plan))
}

pub async fn list_plans(
    State(svc): State<Arc<PlanService>>,
    AuthUser(user_id): AuthUser,
    Query(params): Query<PaginationParams>,
) -> Result<ApiPaginated<impl serde::Serialize>, ApiError> {
    let result = svc.list_my_plans(user_id, params).await?;
    Ok(ApiPaginated {
        items: result.items,
        pagination: result.pagination,
    })
}

pub async fn get_plan(
    State(svc): State<Arc<PlanService>>,
    AuthUser(user_id): AuthUser,
    Path(plan_id): Path<Uuid>,
) -> Result<ApiResponse<impl serde::Serialize>, ApiError> {
    let plan = svc.get_plan(plan_id, user_id).await?;
    Ok(ApiResponse(plan))
}

pub async fn update_plan(
    State(svc): State<Arc<PlanService>>,
    AuthUser(user_id): AuthUser,
    Path(plan_id): Path<Uuid>,
    Json(req): Json<UpdatePlanRequest>,
) -> Result<ApiResponse<impl serde::Serialize>, ApiError> {
    let plan = svc.update_plan(plan_id, user_id, req).await?;
    Ok(ApiResponse(plan))
}

pub async fn delete_plan(
    State(svc): State<Arc<PlanService>>,
    AuthUser(user_id): AuthUser,
    Path(plan_id): Path<Uuid>,
) -> Result<ApiResponse<impl serde::Serialize>, ApiError> {
    svc.delete_plan(plan_id, user_id).await?;
    Ok(ApiResponse(serde_json::json!({"deleted": true})))
}
```

- [ ] **Step 6: Routes mod.rs**

```rust
// backend/crates/api-server/src/routes/mod.rs
pub mod auth;
pub mod plans;
```

- [ ] **Step 7: AppState + Router (lib.rs)**

```rust
// backend/crates/api-server/src/lib.rs
pub mod error;
pub mod extractors;
pub mod middleware;
pub mod response;
pub mod routes;

use application::{auth_service::AuthService, plan_service::PlanService};
use axum::{
    routing::{delete, get, patch, post},
    Extension, Router,
};
use std::sync::Arc;
use tower_http::cors::{Any, CorsLayer};
use tower_http::trace::TraceLayer;

pub fn create_router(auth_service: Arc<AuthService>, plan_service: Arc<PlanService>) -> Router {
    let auth_routes = Router::new()
        .route("/register", post(routes::auth::register))
        .route("/login", post(routes::auth::login))
        .with_state(auth_service.clone());

    let user_routes = Router::new()
        .route("/me", get(routes::auth::me))
        .with_state(auth_service.clone());

    let plan_routes = Router::new()
        .route("/", post(routes::plans::create_plan).get(routes::plans::list_plans))
        .route(
            "/{plan_id}",
            get(routes::plans::get_plan)
                .patch(routes::plans::update_plan)
                .delete(routes::plans::delete_plan),
        )
        .with_state(plan_service);

    Router::new()
        .nest("/api/v1/auth", auth_routes)
        .nest("/api/v1/users", user_routes)
        .nest("/api/v1/plans", plan_routes)
        .layer(Extension(auth_service))
        .layer(TraceLayer::new_for_http())
        .layer(
            CorsLayer::new()
                .allow_origin(Any)
                .allow_methods(Any)
                .allow_headers(Any),
        )
}
```

- [ ] **Step 8: Main entry point**

```rust
// backend/crates/api-server/src/main.rs
use application::{auth_service::AuthService, plan_service::PlanService};
use infrastructure::{db, plan_repo::PgPlanRepository, user_repo::PgUserRepository};
use std::sync::Arc;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

#[tokio::main]
async fn main() {
    dotenvy::dotenv().ok();

    tracing_subscriber::registry()
        .with(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "api_server=debug,tower_http=debug".into()))
        .with(tracing_subscriber::fmt::layer())
        .init();

    let database_url = std::env::var("DATABASE_URL").expect("DATABASE_URL must be set");
    let jwt_secret = std::env::var("JWT_SECRET").expect("JWT_SECRET must be set");

    let pool = db::create_pool(&database_url).await.expect("Failed to connect to database");

    sqlx::migrate!("../migration/migrations")
        .run(&pool)
        .await
        .expect("Failed to run migrations");

    let user_repo = Arc::new(PgUserRepository::new(pool.clone()));
    let plan_repo = Arc::new(PgPlanRepository::new(pool.clone()));

    let auth_service = Arc::new(AuthService::new(user_repo, jwt_secret));
    let plan_service = Arc::new(PlanService::new(plan_repo));

    let app = api_server::create_router(auth_service, plan_service);

    let listener = tokio::net::TcpListener::bind("0.0.0.0:3000").await.unwrap();
    tracing::info!("listening on {}", listener.local_addr().unwrap());
    axum::serve(listener, app).await.unwrap();
}
```

- [ ] **Step 9: Create empty middleware.rs**

```rust
// backend/crates/api-server/src/middleware.rs
// Auth middleware handled via Extension + AuthUser extractor
```

- [ ] **Step 10: Verify full backend compiles**

Run: `cd backend && cargo check`
Expected: Compiles with no errors

- [ ] **Step 11: Commit**

```bash
git add backend/crates/api-server/
git commit -m "feat: add API server with auth routes (register/login/me) and plan CRUD routes"
```

---

## Task 7: Frontend 项目初始化

**Files:**
- Create: all files under `frontend/`

- [ ] **Step 1: Scaffold Vite + React + TypeScript project**

Run:
```bash
cd /Users/kuromesi/MyCOde/kuromesi.com/together
npm create vite@latest frontend -- --template react-ts
cd frontend
npm install
npm install axios @tanstack/react-query zustand react-router-dom
npm install -D @types/node
```

- [ ] **Step 2: Configure Vite proxy**

```typescript
// frontend/vite.config.ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
})
```

- [ ] **Step 3: Create API types**

```typescript
// frontend/src/types/api.ts
export interface ApiResponse<T> {
  success: boolean
  data: T
  error: { code: string; message: string } | null
  pagination: PaginationInfo | null
}

export interface PaginationInfo {
  page: number
  page_size: number
  total: number
  total_pages: number
}

export interface UserProfile {
  id: string
  email: string | null
  display_name: string
  avatar_url: string | null
  created_at: string
}

export interface AuthTokens {
  access_token: string
  expires_in: number
}

export interface TripPlan {
  id: string
  owner_id: string
  title: string
  destination_city: string
  start_date: string | null
  end_date: string | null
  description: string | null
  visibility: 'private' | 'shared' | 'public'
  version: number
  created_at: string
  updated_at: string
}
```

- [ ] **Step 4: Create API client**

```typescript
// frontend/src/api/client.ts
import axios from 'axios'

const client = axios.create({ baseURL: '/api/v1' })

client.interceptors.request.use((config) => {
  const token = localStorage.getItem('access_token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

client.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem('access_token')
      window.location.href = '/login'
    }
    return Promise.reject(err)
  }
)

export default client
```

- [ ] **Step 5: Create auth API + store**

```typescript
// frontend/src/api/auth.ts
import client from './client'
import type { ApiResponse, AuthTokens, UserProfile } from '../types/api'

export const authApi = {
  register: (data: { email: string; password: string; display_name: string }) =>
    client.post<ApiResponse<UserProfile>>('/auth/register', data),
  login: (data: { email: string; password: string }) =>
    client.post<ApiResponse<AuthTokens>>('/auth/login', data),
  me: () => client.get<ApiResponse<UserProfile>>('/users/me'),
}
```

```typescript
// frontend/src/stores/auth-store.ts
import { create } from 'zustand'
import type { UserProfile } from '../types/api'

interface AuthState {
  user: UserProfile | null
  token: string | null
  setAuth: (user: UserProfile, token: string) => void
  logout: () => void
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  token: localStorage.getItem('access_token'),
  setAuth: (user, token) => {
    localStorage.setItem('access_token', token)
    set({ user, token })
  },
  logout: () => {
    localStorage.removeItem('access_token')
    set({ user: null, token: null })
  },
}))
```

- [ ] **Step 6: Create plans API**

```typescript
// frontend/src/api/plans.ts
import client from './client'
import type { ApiResponse, TripPlan } from '../types/api'

export const plansApi = {
  list: (page = 1) =>
    client.get<ApiResponse<TripPlan[]>>('/plans', { params: { page } }),
  get: (id: string) =>
    client.get<ApiResponse<TripPlan>>(`/plans/${id}`),
  create: (data: { title: string; destination_city: string; start_date?: string; end_date?: string }) =>
    client.post<ApiResponse<TripPlan>>('/plans', data),
  update: (id: string, data: { title?: string; destination_city?: string; version: number }) =>
    client.patch<ApiResponse<TripPlan>>(`/plans/${id}`, data),
  delete: (id: string) =>
    client.delete<ApiResponse<{ deleted: boolean }>>(`/plans/${id}`),
}
```

- [ ] **Step 7: Create basic pages and routing**

```typescript
// frontend/src/pages/LoginPage.tsx
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { authApi } from '../api/auth'
import { useAuthStore } from '../stores/auth-store'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [isRegister, setIsRegister] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const setAuth = useAuthStore((s) => s.setAuth)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    try {
      if (isRegister) {
        await authApi.register({ email, password, display_name: displayName })
      }
      const { data } = await authApi.login({ email, password })
      const token = data.data.access_token
      const { data: meData } = await authApi.me()
      setAuth(meData.data, token)
      navigate('/plans')
    } catch (err: any) {
      setError(err.response?.data?.error?.message || 'Login failed')
    }
  }

  return (
    <div style={{ maxWidth: 400, margin: '100px auto', padding: 20 }}>
      <h1>{isRegister ? '注册' : '登录'}</h1>
      <form onSubmit={handleSubmit}>
        <input placeholder="邮箱" value={email} onChange={(e) => setEmail(e.target.value)} style={{ display: 'block', width: '100%', marginBottom: 12, padding: 8 }} />
        <input placeholder="密码" type="password" value={password} onChange={(e) => setPassword(e.target.value)} style={{ display: 'block', width: '100%', marginBottom: 12, padding: 8 }} />
        {isRegister && <input placeholder="昵称" value={displayName} onChange={(e) => setDisplayName(e.target.value)} style={{ display: 'block', width: '100%', marginBottom: 12, padding: 8 }} />}
        {error && <p style={{ color: 'red' }}>{error}</p>}
        <button type="submit" style={{ width: '100%', padding: 10 }}>{isRegister ? '注册' : '登录'}</button>
      </form>
      <p style={{ marginTop: 12, textAlign: 'center' }}>
        <button onClick={() => setIsRegister(!isRegister)} style={{ background: 'none', border: 'none', color: 'blue', cursor: 'pointer' }}>
          {isRegister ? '已有账号？登录' : '没有账号？注册'}
        </button>
      </p>
    </div>
  )
}
```

```typescript
// frontend/src/pages/PlansPage.tsx
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { plansApi } from '../api/plans'
import type { TripPlan } from '../types/api'
import { useAuthStore } from '../stores/auth-store'

export default function PlansPage() {
  const [plans, setPlans] = useState<TripPlan[]>([])
  const navigate = useNavigate()
  const logout = useAuthStore((s) => s.logout)

  useEffect(() => {
    plansApi.list().then(({ data }) => setPlans(data.data))
  }, [])

  const handleCreate = async () => {
    const title = prompt('规划标题')
    const city = prompt('目的地城市')
    if (title && city) {
      const { data } = await plansApi.create({ title, destination_city: city })
      setPlans((prev) => [data.data, ...prev])
    }
  }

  return (
    <div style={{ maxWidth: 600, margin: '40px auto', padding: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h1>我的规划</h1>
        <div>
          <button onClick={handleCreate} style={{ marginRight: 8 }}>+ 新建规划</button>
          <button onClick={() => { logout(); navigate('/login') }}>退出</button>
        </div>
      </div>
      {plans.length === 0 ? (
        <p style={{ textAlign: 'center', color: '#999', marginTop: 60 }}>还没有规划，点击上方创建第一个</p>
      ) : (
        plans.map((p) => (
          <div key={p.id} style={{ border: '1px solid #ddd', borderRadius: 8, padding: 16, marginBottom: 12, cursor: 'pointer' }} onClick={() => navigate(`/plans/${p.id}/edit`)}>
            <h3>{p.title}</h3>
            <p style={{ color: '#666' }}>{p.destination_city} · {p.start_date || '日期待定'}</p>
          </div>
        ))
      )}
    </div>
  )
}
```

```typescript
// frontend/src/pages/PlanEditPage.tsx
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { plansApi } from '../api/plans'
import type { TripPlan } from '../types/api'

export default function PlanEditPage() {
  const { id } = useParams<{ id: string }>()
  const [plan, setPlan] = useState<TripPlan | null>(null)

  useEffect(() => {
    if (id) plansApi.get(id).then(({ data }) => setPlan(data.data))
  }, [id])

  if (!plan) return <div style={{ padding: 40, textAlign: 'center' }}>加载中...</div>

  return (
    <div style={{ maxWidth: 600, margin: '40px auto', padding: 20 }}>
      <h1>{plan.title}</h1>
      <p>{plan.destination_city}</p>
      <p style={{ color: '#999' }}>编辑器页面 — 地图和标点功能将在 Phase 2 实现</p>
    </div>
  )
}
```

```typescript
// frontend/src/components/ProtectedRoute.tsx
import { Navigate } from 'react-router-dom'
import { useAuthStore } from '../stores/auth-store'

export default function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const token = useAuthStore((s) => s.token)
  if (!token) return <Navigate to="/login" replace />
  return <>{children}</>
}
```

- [ ] **Step 8: Wire up App.tsx with router**

```typescript
// frontend/src/App.tsx
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import LoginPage from './pages/LoginPage'
import PlansPage from './pages/PlansPage'
import PlanEditPage from './pages/PlanEditPage'
import ProtectedRoute from './components/ProtectedRoute'

const queryClient = new QueryClient()

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/plans" element={<ProtectedRoute><PlansPage /></ProtectedRoute>} />
          <Route path="/plans/:id/edit" element={<ProtectedRoute><PlanEditPage /></ProtectedRoute>} />
          <Route path="*" element={<Navigate to="/plans" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
```

- [ ] **Step 9: Update main.tsx**

```typescript
// frontend/src/main.tsx
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
```

- [ ] **Step 10: Verify frontend builds**

Run: `cd frontend && npm run build`
Expected: Build succeeds with no errors

- [ ] **Step 11: Commit**

```bash
git add frontend/
git commit -m "feat: initialize React frontend with auth, plans list, and routing"
```

---

## Task 8: End-to-End Smoke Test

- [ ] **Step 1: Start PostgreSQL (if not running)**

Ensure PostgreSQL is running locally with a `together` database.

Run: `createdb together 2>/dev/null; echo "DB ready"`

- [ ] **Step 2: Create .env from example**

```bash
cp backend/.env.example backend/.env
# Edit backend/.env with actual DATABASE_URL and JWT_SECRET
```

- [ ] **Step 3: Start backend**

Run: `cd backend && cargo run -p api-server`
Expected: `listening on 0.0.0.0:3000`

- [ ] **Step 4: Test auth flow with curl**

```bash
# Register
curl -s -X POST http://localhost:3000/api/v1/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":"test@example.com","password":"test123456","display_name":"Test User"}' | jq .

# Login
curl -s -X POST http://localhost:3000/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"test@example.com","password":"test123456"}' | jq .

# Use token from login response
TOKEN="<paste token here>"
curl -s http://localhost:3000/api/v1/users/me \
  -H "Authorization: Bearer $TOKEN" | jq .
```

- [ ] **Step 5: Test plans CRUD with curl**

```bash
# Create plan
curl -s -X POST http://localhost:3000/api/v1/plans \
  -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"title":"上海三天游","destination_city":"上海"}' | jq .

# List plans
curl -s http://localhost:3000/api/v1/plans \
  -H "Authorization: Bearer $TOKEN" | jq .
```

- [ ] **Step 6: Start frontend and verify**

Run: `cd frontend && npm run dev`
Open: `http://localhost:5173/login`
Verify: Can register, login, see plans list, create a plan.

- [ ] **Step 7: Final commit**

```bash
git add -A
git commit -m "feat: Phase 1 complete - user auth + plan CRUD, full-stack working"
```
