use std::sync::Arc;
use uuid::Uuid;
use validator::Validate;

use domain::error::DomainError;
use domain::plan_point::{CreatePointRequest, PlanPoint, UpdatePointRequest};

use crate::ports::{PlanRepository, PointRepository};

pub struct PointService {
    point_repo: Arc<dyn PointRepository>,
    plan_repo: Arc<dyn PlanRepository>,
}

impl PointService {
    pub fn new(point_repo: Arc<dyn PointRepository>, plan_repo: Arc<dyn PlanRepository>) -> Self {
        Self {
            point_repo,
            plan_repo,
        }
    }

    pub async fn add_point(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        req: CreatePointRequest,
    ) -> Result<PlanPoint, DomainError> {
        req.validate()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        // Check plan ownership
        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;
        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden("not plan owner".into()));
        }
        self.point_repo.create(plan_id, user_id, &req).await
    }

    pub async fn list_points(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
    ) -> Result<Vec<PlanPoint>, DomainError> {
        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;
        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden("not plan owner".into()));
        }
        self.point_repo.list_by_plan(plan_id).await
    }

    pub async fn delete_point(
        &self,
        plan_id: Uuid,
        point_id: Uuid,
        user_id: Uuid,
    ) -> Result<(), DomainError> {
        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;
        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden("not plan owner".into()));
        }
        self.point_repo.delete(point_id).await
    }

    pub async fn update_point(
        &self,
        plan_id: Uuid,
        point_id: Uuid,
        user_id: Uuid,
        req: UpdatePointRequest,
    ) -> Result<PlanPoint, DomainError> {
        req.validate()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let allowed_types = ["scenic", "food", "hotel", "transit"];
        if let Some(point_type) = req.point_type.as_deref() {
            if !allowed_types.contains(&point_type) {
                return Err(DomainError::Validation("invalid point_type".into()));
            }
        }

        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;
        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden("not plan owner".into()));
        }
        self.point_repo.update(plan_id, point_id, &req).await
    }

    pub async fn reorder_points(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        ordered_ids: Vec<Uuid>,
    ) -> Result<(), DomainError> {
        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;
        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden("not plan owner".into()));
        }
        self.point_repo.reorder(plan_id, &ordered_ids).await
    }
}
