use std::sync::Arc;

use uuid::Uuid;
use validator::Validate;

use domain::error::DomainError;
use domain::plan_connection::{CreateConnectionRequest, PlanConnection, UpdateConnectionRequest};
use domain::plan_member::{MemberRole, MemberStatus};
use domain::plan_operation::OpContext;

use crate::ports::{ConnectionRepository, MemberRepository, PlanRepository};

pub struct ConnectionService {
    conn_repo: Arc<dyn ConnectionRepository>,
    plan_repo: Arc<dyn PlanRepository>,
    member_repo: Arc<dyn MemberRepository>,
}

impl ConnectionService {
    pub fn new(
        conn_repo: Arc<dyn ConnectionRepository>,
        plan_repo: Arc<dyn PlanRepository>,
        member_repo: Arc<dyn MemberRepository>,
    ) -> Self {
        Self {
            conn_repo,
            plan_repo,
            member_repo,
        }
    }

    /// Ensure the plan exists, is live, and `user_id` may edit its connections.
    ///
    /// Owners always pass; an accepted editor also passes. Every connection
    /// operation (add/update/delete/list) is editor-allowed, so there is no
    /// owner-only variant here — mirrors `PointService::verify_access`.
    async fn verify_access(&self, user_id: Uuid, plan_id: Uuid) -> Result<(), DomainError> {
        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;

        if plan.deleted_at.is_some() {
            return Err(DomainError::NotFound("plan not found".into()));
        }

        if plan.owner_id == user_id {
            return Ok(());
        }

        let membership = self.member_repo.find_membership(plan_id, user_id).await?;
        match membership {
            Some(m) if m.status == MemberStatus::Accepted && m.role == MemberRole::Editor => Ok(()),
            _ => Err(DomainError::Forbidden(
                "you do not have access to this plan".into(),
            )),
        }
    }

    pub async fn add_connection(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        req: CreateConnectionRequest,
        ctx: &OpContext,
    ) -> Result<PlanConnection, DomainError> {
        req.validate()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        self.verify_access(user_id, plan_id).await?;

        self.conn_repo.create(plan_id, user_id, &req, ctx).await
    }

    pub async fn list_connections(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
    ) -> Result<Vec<PlanConnection>, DomainError> {
        self.verify_access(user_id, plan_id).await?;
        self.conn_repo.list_by_plan(plan_id).await
    }

    /// Update a connection's mode. `client_version` carries the collab
    /// optimistic-lock version (`Some`); single-writer callers (REST) pass `None`
    /// to skip the version predicate. Either way the repo bumps `resource_version`.
    pub async fn update_connection(
        &self,
        plan_id: Uuid,
        connection_id: Uuid,
        user_id: Uuid,
        req: UpdateConnectionRequest,
        client_version: Option<i32>,
        ctx: &OpContext,
    ) -> Result<PlanConnection, DomainError> {
        req.validate()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        self.verify_access(user_id, plan_id).await?;

        self.conn_repo
            .update_mode(plan_id, connection_id, &req.mode, client_version, ctx)
            .await
    }

    pub async fn delete_connection(
        &self,
        plan_id: Uuid,
        connection_id: Uuid,
        user_id: Uuid,
        ctx: &OpContext,
    ) -> Result<(), DomainError> {
        self.verify_access(user_id, plan_id).await?;
        self.conn_repo.delete(plan_id, connection_id, ctx).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use async_trait::async_trait;
    use chrono::Utc;
    use domain::pagination::{PaginatedResult, PaginationParams};
    use domain::plan_member::{PlanCollaborator, PlanMember};
    use domain::plan_operation::{ActorKind, OpContext};
    use domain::trip_plan::{CreatePlanRequest, PlanVisibility, TripPlan, UpdatePlanRequest};

    fn sample_plan(owner_id: Uuid, plan_id: Uuid) -> TripPlan {
        TripPlan {
            id: plan_id,
            owner_id,
            title: "测试规划".into(),
            cities: vec!["杭州".into()],
            start_date: None,
            end_date: None,
            description: None,
            visibility: PlanVisibility::Private,
            cover_image_url: None,
            day_count: 1,
            resource_version: 1,
            published_at: None,
            created_at: Utc::now(),
            updated_at: Utc::now(),
            deleted_at: None,
        }
    }

    fn sample_connection(conn_id: Uuid, plan_id: Uuid, created_by: Uuid) -> PlanConnection {
        PlanConnection {
            id: conn_id,
            plan_id,
            from_point_id: Uuid::new_v4(),
            to_point_id: Uuid::new_v4(),
            mode: "driving".into(),
            resource_version: 1,
            created_by,
            created_at: Utc::now(),
            updated_at: Utc::now(),
            deleted_at: None,
        }
    }

    fn membership(
        plan_id: Uuid,
        user_id: Uuid,
        role: MemberRole,
        status: MemberStatus,
    ) -> PlanMember {
        PlanMember {
            id: Uuid::new_v4(),
            plan_id,
            user_id,
            role,
            status,
            invited_by: Uuid::new_v4(),
            created_at: Utc::now(),
            updated_at: Utc::now(),
            user_display_name: None,
            user_email: None,
        }
    }

    fn create_req() -> CreateConnectionRequest {
        CreateConnectionRequest {
            from_point_id: Uuid::new_v4(),
            to_point_id: Uuid::new_v4(),
            mode: Some("driving".into()),
        }
    }

    fn update_req() -> UpdateConnectionRequest {
        UpdateConnectionRequest {
            mode: "walking".into(),
        }
    }

    struct MockPlanRepo {
        plan: TripPlan,
    }

    #[async_trait]
    impl PlanRepository for MockPlanRepo {
        async fn create(
            &self,
            _owner_id: Uuid,
            _req: &CreatePlanRequest,
        ) -> Result<TripPlan, DomainError> {
            unimplemented!()
        }

        async fn find_by_id(&self, _id: Uuid) -> Result<Option<TripPlan>, DomainError> {
            Ok(Some(self.plan.clone()))
        }

        async fn list_by_owner(
            &self,
            _owner_id: Uuid,
            _params: &PaginationParams,
        ) -> Result<PaginatedResult<TripPlan>, DomainError> {
            unimplemented!()
        }

        async fn update(
            &self,
            _id: Uuid,
            _req: &UpdatePlanRequest,
            _ctx: &OpContext,
        ) -> Result<TripPlan, DomainError> {
            unimplemented!()
        }

        async fn list_public(
            &self,
            _params: &PaginationParams,
            _city: Option<&str>,
        ) -> Result<PaginatedResult<TripPlan>, DomainError> {
            unimplemented!()
        }

        async fn update_cities(
            &self,
            _plan_id: Uuid,
            _cities: &[String],
        ) -> Result<(), DomainError> {
            Ok(())
        }

        async fn soft_delete(&self, _id: Uuid, _ctx: &OpContext) -> Result<(), DomainError> {
            unimplemented!()
        }

        async fn list_by_owner_visibility(
            &self,
            _owner_id: Uuid,
            _visibilities: &[PlanVisibility],
        ) -> Result<Vec<TripPlan>, DomainError> {
            unimplemented!()
        }

        async fn restore_plan(
            &self,
            _plan_id: Uuid,
            _snapshot: &serde_json::Value,
        ) -> Result<TripPlan, DomainError> {
            unimplemented!()
        }
    }

    struct MockConnectionRepo {
        connection_id: Uuid,
    }

    #[async_trait]
    impl ConnectionRepository for MockConnectionRepo {
        async fn create(
            &self,
            plan_id: Uuid,
            created_by: Uuid,
            _req: &CreateConnectionRequest,
            _ctx: &OpContext,
        ) -> Result<PlanConnection, DomainError> {
            Ok(sample_connection(self.connection_id, plan_id, created_by))
        }

        async fn list_by_plan(&self, plan_id: Uuid) -> Result<Vec<PlanConnection>, DomainError> {
            Ok(vec![sample_connection(
                self.connection_id,
                plan_id,
                Uuid::new_v4(),
            )])
        }

        async fn update_mode(
            &self,
            plan_id: Uuid,
            id: Uuid,
            mode: &str,
            _client_version: Option<i32>,
            _ctx: &OpContext,
        ) -> Result<PlanConnection, DomainError> {
            let mut conn = sample_connection(id, plan_id, Uuid::new_v4());
            conn.mode = mode.to_string();
            Ok(conn)
        }

        async fn delete(
            &self,
            _plan_id: Uuid,
            _id: Uuid,
            _ctx: &OpContext,
        ) -> Result<(), DomainError> {
            Ok(())
        }

        async fn restore_connection(
            &self,
            _plan_id: Uuid,
            _id: Uuid,
            _snapshot: &serde_json::Value,
        ) -> Result<PlanConnection, DomainError> {
            unimplemented!()
        }

        async fn remove_connection_for_undo(
            &self,
            _plan_id: Uuid,
            _id: Uuid,
        ) -> Result<(), DomainError> {
            unimplemented!()
        }
    }

    /// Membership fake mirroring the ones in `plan_service`/`point_service` tests:
    /// only `find_membership` is exercised; every other method fails loudly.
    #[derive(Default)]
    struct MockMemberRepo {
        membership: Option<PlanMember>,
    }

    #[async_trait]
    impl MemberRepository for MockMemberRepo {
        async fn invite(
            &self,
            _plan_id: Uuid,
            _user_id: Uuid,
            _role: MemberRole,
            _invited_by: Uuid,
        ) -> Result<PlanMember, DomainError> {
            unimplemented!()
        }

        async fn find_by_id(&self, _id: Uuid) -> Result<Option<PlanMember>, DomainError> {
            unimplemented!()
        }

        async fn list_by_plan(&self, _plan_id: Uuid) -> Result<Vec<PlanMember>, DomainError> {
            unimplemented!()
        }

        async fn list_accepted_collaborators(
            &self,
            _plan_id: Uuid,
        ) -> Result<Vec<PlanCollaborator>, DomainError> {
            unimplemented!()
        }

        async fn update_status(&self, _id: Uuid, _status: MemberStatus) -> Result<(), DomainError> {
            unimplemented!()
        }

        async fn update_role_status(
            &self,
            _id: Uuid,
            _role: Option<MemberRole>,
            _status: Option<MemberStatus>,
        ) -> Result<(), DomainError> {
            unimplemented!()
        }

        async fn delete(&self, _id: Uuid) -> Result<(), DomainError> {
            unimplemented!()
        }

        async fn find_membership(
            &self,
            _plan_id: Uuid,
            _user_id: Uuid,
        ) -> Result<Option<PlanMember>, DomainError> {
            Ok(self.membership.clone())
        }

        async fn list_plans_for_user(
            &self,
            _user_id: Uuid,
        ) -> Result<Vec<(TripPlan, MemberRole)>, DomainError> {
            unimplemented!()
        }
    }

    fn make_service(owner_id: Uuid, plan_id: Uuid, conn_id: Uuid) -> ConnectionService {
        make_service_with_membership(owner_id, plan_id, conn_id, None)
    }

    fn make_service_with_membership(
        owner_id: Uuid,
        plan_id: Uuid,
        conn_id: Uuid,
        membership: Option<PlanMember>,
    ) -> ConnectionService {
        ConnectionService::new(
            Arc::new(MockConnectionRepo {
                connection_id: conn_id,
            }),
            Arc::new(MockPlanRepo {
                plan: sample_plan(owner_id, plan_id),
            }),
            Arc::new(MockMemberRepo { membership }),
        )
    }

    fn editor(plan_id: Uuid, user_id: Uuid) -> Option<PlanMember> {
        Some(membership(
            plan_id,
            user_id,
            MemberRole::Editor,
            MemberStatus::Accepted,
        ))
    }

    #[tokio::test]
    async fn test_owner_can_add_connection() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let svc = make_service(owner_id, plan_id, Uuid::new_v4());

        let ctx = OpContext::new(owner_id, ActorKind::User);
        let result = svc
            .add_connection(plan_id, owner_id, create_req(), &ctx)
            .await;
        assert!(result.is_ok());
    }

    #[tokio::test]
    async fn test_editor_can_add_connection() {
        let owner_id = Uuid::new_v4();
        let editor_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let svc = make_service_with_membership(
            owner_id,
            plan_id,
            Uuid::new_v4(),
            editor(plan_id, editor_id),
        );

        let ctx = OpContext::new(editor_id, ActorKind::User);
        let result = svc
            .add_connection(plan_id, editor_id, create_req(), &ctx)
            .await;
        assert!(result.is_ok());
    }

    #[tokio::test]
    async fn test_editor_can_update_connection() {
        let owner_id = Uuid::new_v4();
        let editor_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let conn_id = Uuid::new_v4();
        let svc =
            make_service_with_membership(owner_id, plan_id, conn_id, editor(plan_id, editor_id));

        let ctx = OpContext::new(editor_id, ActorKind::User);
        let result = svc
            .update_connection(plan_id, conn_id, editor_id, update_req(), None, &ctx)
            .await;
        assert!(result.is_ok());
    }

    #[tokio::test]
    async fn test_editor_can_delete_connection() {
        let owner_id = Uuid::new_v4();
        let editor_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let conn_id = Uuid::new_v4();
        let svc =
            make_service_with_membership(owner_id, plan_id, conn_id, editor(plan_id, editor_id));

        let ctx = OpContext::new(editor_id, ActorKind::User);
        let result = svc
            .delete_connection(plan_id, conn_id, editor_id, &ctx)
            .await;
        assert!(result.is_ok());
    }

    #[tokio::test]
    async fn test_non_member_cannot_add_connection() {
        let owner_id = Uuid::new_v4();
        let stranger_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        // No membership: a stranger is neither owner nor editor.
        let svc = make_service(owner_id, plan_id, Uuid::new_v4());

        let ctx = OpContext::new(stranger_id, ActorKind::User);
        let result = svc
            .add_connection(plan_id, stranger_id, create_req(), &ctx)
            .await;
        assert!(matches!(result, Err(DomainError::Forbidden(_))));
    }

    #[tokio::test]
    async fn test_pending_member_cannot_add_connection() {
        let owner_id = Uuid::new_v4();
        let member_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        // Editor role but membership not yet accepted -> denied.
        let svc = make_service_with_membership(
            owner_id,
            plan_id,
            Uuid::new_v4(),
            Some(membership(
                plan_id,
                member_id,
                MemberRole::Editor,
                MemberStatus::Pending,
            )),
        );

        let ctx = OpContext::new(member_id, ActorKind::User);
        let result = svc
            .add_connection(plan_id, member_id, create_req(), &ctx)
            .await;
        assert!(matches!(result, Err(DomainError::Forbidden(_))));
    }

    #[tokio::test]
    async fn test_non_member_cannot_delete_connection() {
        let owner_id = Uuid::new_v4();
        let stranger_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let conn_id = Uuid::new_v4();
        let svc = make_service(owner_id, plan_id, conn_id);

        let ctx = OpContext::new(stranger_id, ActorKind::User);
        let result = svc
            .delete_connection(plan_id, conn_id, stranger_id, &ctx)
            .await;
        assert!(matches!(result, Err(DomainError::Forbidden(_))));
    }

    #[tokio::test]
    async fn test_deleted_plan_returns_not_found() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let mut plan = sample_plan(owner_id, plan_id);
        plan.deleted_at = Some(Utc::now());
        let svc = ConnectionService::new(
            Arc::new(MockConnectionRepo {
                connection_id: Uuid::new_v4(),
            }),
            Arc::new(MockPlanRepo { plan }),
            Arc::new(MockMemberRepo::default()),
        );

        let ctx = OpContext::new(owner_id, ActorKind::User);
        let result = svc
            .add_connection(plan_id, owner_id, create_req(), &ctx)
            .await;
        assert!(matches!(result, Err(DomainError::NotFound(_))));
    }
}
