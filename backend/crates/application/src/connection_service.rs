use std::sync::Arc;

use uuid::Uuid;
use validator::Validate;

use domain::error::DomainError;
use domain::plan_connection::{CreateConnectionRequest, PlanConnection, UpdateConnectionRequest};

use crate::ports::{ConnectionRepository, PlanRepository};

pub struct ConnectionService {
    conn_repo: Arc<dyn ConnectionRepository>,
    plan_repo: Arc<dyn PlanRepository>,
}

impl ConnectionService {
    pub fn new(
        conn_repo: Arc<dyn ConnectionRepository>,
        plan_repo: Arc<dyn PlanRepository>,
    ) -> Self {
        Self {
            conn_repo,
            plan_repo,
        }
    }

    async fn verify_ownership(&self, plan_id: Uuid, user_id: Uuid) -> Result<(), DomainError> {
        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;

        if plan.deleted_at.is_some() {
            return Err(DomainError::NotFound("plan not found".into()));
        }

        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden("you do not own this plan".into()));
        }

        Ok(())
    }

    pub async fn add_connection(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        req: CreateConnectionRequest,
    ) -> Result<PlanConnection, DomainError> {
        req.validate()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        self.verify_ownership(plan_id, user_id).await?;

        self.conn_repo.create(plan_id, user_id, &req).await
    }

    pub async fn list_connections(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
    ) -> Result<Vec<PlanConnection>, DomainError> {
        self.verify_ownership(plan_id, user_id).await?;
        self.conn_repo.list_by_plan(plan_id).await
    }

    pub async fn update_connection(
        &self,
        plan_id: Uuid,
        connection_id: Uuid,
        user_id: Uuid,
        req: UpdateConnectionRequest,
    ) -> Result<PlanConnection, DomainError> {
        req.validate()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        self.verify_ownership(plan_id, user_id).await?;

        self.conn_repo
            .update_mode(plan_id, connection_id, &req.mode)
            .await
    }

    pub async fn delete_connection(
        &self,
        plan_id: Uuid,
        connection_id: Uuid,
        user_id: Uuid,
    ) -> Result<(), DomainError> {
        self.verify_ownership(plan_id, user_id).await?;
        self.conn_repo.delete(plan_id, connection_id).await
    }
}
