use async_trait::async_trait;
use domain::{
    error::DomainError,
    map::{GeocodeResult, PlaceResult, ReverseGeocodeResult},
    pagination::{PaginatedResult, PaginationParams},
    plan_point::{CreatePointRequest, PlanPoint},
    trip_plan::{CreatePlanRequest, TripPlan, UpdatePlanRequest},
    user::User,
};
use uuid::Uuid;

#[async_trait]
pub trait UserRepository: Send + Sync {
    async fn create(
        &self,
        email: &str,
        password_hash: &str,
        display_name: &str,
    ) -> Result<User, DomainError>;
    async fn find_by_id(&self, id: Uuid) -> Result<Option<User>, DomainError>;
    async fn find_by_email(&self, email: &str) -> Result<Option<User>, DomainError>;
}

#[async_trait]
pub trait PlanRepository: Send + Sync {
    async fn create(
        &self,
        owner_id: Uuid,
        req: &CreatePlanRequest,
    ) -> Result<TripPlan, DomainError>;
    async fn find_by_id(&self, id: Uuid) -> Result<Option<TripPlan>, DomainError>;
    async fn list_by_owner(
        &self,
        owner_id: Uuid,
        params: &PaginationParams,
    ) -> Result<PaginatedResult<TripPlan>, DomainError>;
    async fn update(
        &self,
        id: Uuid,
        req: &UpdatePlanRequest,
    ) -> Result<TripPlan, DomainError>;
    async fn soft_delete(&self, id: Uuid) -> Result<(), DomainError>;
}

#[async_trait]
pub trait PointRepository: Send + Sync {
    async fn create(
        &self,
        plan_id: Uuid,
        created_by: Uuid,
        req: &CreatePointRequest,
    ) -> Result<PlanPoint, DomainError>;
    async fn list_by_plan(&self, plan_id: Uuid) -> Result<Vec<PlanPoint>, DomainError>;
    async fn delete(&self, id: Uuid) -> Result<(), DomainError>;
    async fn reorder(&self, plan_id: Uuid, ordered_ids: &[Uuid]) -> Result<(), DomainError>;
}

#[async_trait]
pub trait MapProvider: Send + Sync {
    async fn search_places(&self, keyword: &str, city: &str) -> Result<Vec<PlaceResult>, DomainError>;
    async fn geocode(&self, address: &str) -> Result<Vec<GeocodeResult>, DomainError>;
    async fn reverse_geocode(&self, longitude: f64, latitude: f64) -> Result<ReverseGeocodeResult, DomainError>;
}
