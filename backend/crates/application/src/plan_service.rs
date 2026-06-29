use std::sync::Arc;

use uuid::Uuid;
use validator::Validate;

use domain::error::DomainError;
use domain::pagination::{PaginatedResult, PaginationParams};
use domain::trip_plan::{CreatePlanRequest, TripPlan, UpdatePlanRequest};

use crate::ports::PlanRepository;

pub struct PlanService {
    plan_repo: Arc<dyn PlanRepository>,
}

impl PlanService {
    pub fn new(plan_repo: Arc<dyn PlanRepository>) -> Self {
        Self { plan_repo }
    }

    pub async fn create_plan(
        &self,
        owner_id: Uuid,
        req: CreatePlanRequest,
    ) -> Result<TripPlan, DomainError> {
        req.validate()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        self.plan_repo.create(owner_id, &req).await
    }

    pub async fn get_plan(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
    ) -> Result<TripPlan, DomainError> {
        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;

        if plan.deleted_at.is_some() {
            return Err(DomainError::NotFound("plan not found".into()));
        }

        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden(
                "you do not own this plan".into(),
            ));
        }

        Ok(plan)
    }

    pub async fn list_my_plans(
        &self,
        owner_id: Uuid,
        params: PaginationParams,
    ) -> Result<PaginatedResult<TripPlan>, DomainError> {
        self.plan_repo.list_by_owner(owner_id, &params).await
    }

    pub async fn update_plan(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        req: UpdatePlanRequest,
    ) -> Result<TripPlan, DomainError> {
        req.validate()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;

        if plan.deleted_at.is_some() {
            return Err(DomainError::NotFound("plan not found".into()));
        }

        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden(
                "you do not own this plan".into(),
            ));
        }

        if plan.version != req.version {
            return Err(DomainError::VersionConflict);
        }

        self.plan_repo.update(plan_id, &req).await
    }

    pub async fn delete_plan(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
    ) -> Result<(), DomainError> {
        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;

        if plan.deleted_at.is_some() {
            return Err(DomainError::NotFound("plan not found".into()));
        }

        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden(
                "you do not own this plan".into(),
            ));
        }

        self.plan_repo.soft_delete(plan_id).await
    }
}
