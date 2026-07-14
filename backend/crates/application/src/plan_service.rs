use std::sync::Arc;

use uuid::Uuid;
use validator::Validate;

use domain::error::DomainError;
use domain::pagination::{PaginatedResult, PaginationParams};
use domain::plan_member::{MemberRole, MemberStatus};
use domain::plan_operation::OpContext;
use domain::trip_plan::{CreatePlanRequest, TripPlan, UpdatePlanRequest};

use crate::ports::{MemberRepository, PlanRepository};

/// Batch size used while folding repository pages into the accessible-plan list.
const OWNED_PLANS_BATCH_SIZE: i64 = 100;

pub struct PlanService {
    plan_repo: Arc<dyn PlanRepository>,
    member_repo: Arc<dyn MemberRepository>,
}

impl PlanService {
    pub fn new(plan_repo: Arc<dyn PlanRepository>, member_repo: Arc<dyn MemberRepository>) -> Self {
        Self {
            plan_repo,
            member_repo,
        }
    }

    /// Load a live (non-deleted) plan and confirm `user_id` may act on it.
    ///
    /// Owners always pass. When `require_owner` is false an accepted editor also
    /// passes; otherwise only the owner does. The loaded plan is returned so
    /// callers can reuse it without a second fetch.
    async fn verify_access(
        &self,
        user_id: Uuid,
        plan_id: Uuid,
        require_owner: bool,
    ) -> Result<TripPlan, DomainError> {
        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;

        if plan.deleted_at.is_some() {
            return Err(DomainError::NotFound("plan not found".into()));
        }

        if plan.owner_id == user_id {
            return Ok(plan);
        }

        if require_owner {
            return Err(DomainError::Forbidden(
                "only the owner can perform this action".into(),
            ));
        }

        let membership = self.member_repo.find_membership(plan_id, user_id).await?;
        match membership {
            Some(m) if m.status == MemberStatus::Accepted && m.role == MemberRole::Editor => {
                Ok(plan)
            }
            _ => Err(DomainError::Forbidden(
                "you do not have access to this plan".into(),
            )),
        }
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

    pub async fn get_plan(&self, plan_id: Uuid, user_id: Uuid) -> Result<TripPlan, DomainError> {
        self.verify_access(user_id, plan_id, false).await
    }

    pub async fn list_my_plans(
        &self,
        owner_id: Uuid,
        params: PaginationParams,
    ) -> Result<PaginatedResult<TripPlan>, DomainError> {
        self.plan_repo.list_by_owner(owner_id, &params).await
    }

    /// Every plan the user can access, newest first: owned plans (as `Owner`) and
    /// plans shared with them via an accepted editor membership.
    pub async fn list_accessible(
        &self,
        user_id: Uuid,
    ) -> Result<Vec<(TripPlan, MemberRole)>, DomainError> {
        let first_page = self
            .plan_repo
            .list_by_owner(
                user_id,
                &PaginationParams {
                    page: 1,
                    page_size: OWNED_PLANS_BATCH_SIZE,
                },
            )
            .await?;

        let owned_total = first_page.pagination.total;
        let mut owned_plans = first_page.items;
        let mut page = 2;
        while owned_plans.len() < owned_total as usize {
            let next = self
                .plan_repo
                .list_by_owner(
                    user_id,
                    &PaginationParams {
                        page,
                        page_size: OWNED_PLANS_BATCH_SIZE,
                    },
                )
                .await?;
            if next.items.is_empty() {
                break;
            }
            owned_plans.extend(next.items);
            page += 1;
        }

        let mut accessible: Vec<(TripPlan, MemberRole)> = owned_plans
            .into_iter()
            .map(|p| (p, MemberRole::Owner))
            .collect();

        let shared = self.member_repo.list_plans_for_user(user_id).await?;
        accessible.extend(shared);
        accessible.sort_by(|(left, _), (right, _)| right.created_at.cmp(&left.created_at));

        Ok(accessible)
    }

    pub async fn update_plan(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        req: UpdatePlanRequest,
        ctx: &OpContext,
    ) -> Result<TripPlan, DomainError> {
        req.validate()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let plan = self.verify_access(user_id, plan_id, false).await?;

        if plan.resource_version != req.resource_version {
            return Err(DomainError::VersionConflict);
        }

        self.plan_repo.update(plan_id, &req, ctx).await
    }

    pub async fn delete_plan(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        ctx: &OpContext,
    ) -> Result<(), DomainError> {
        self.verify_access(user_id, plan_id, true).await?;
        self.plan_repo.soft_delete(plan_id, ctx).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use async_trait::async_trait;
    use chrono::Utc;
    use domain::pagination::PaginationInfo;
    use domain::plan_member::{MemberRole, MemberStatus, PlanCollaborator, PlanMember};
    use domain::plan_operation::{ActorKind, OpContext};
    use domain::trip_plan::PlanVisibility;

    fn sample_plan(owner_id: Uuid, plan_id: Uuid) -> TripPlan {
        TripPlan {
            id: plan_id,
            owner_id,
            title: "Trip".into(),
            cities: vec!["Kyoto".into()],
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

    fn update_req(resource_version: i32) -> UpdatePlanRequest {
        UpdatePlanRequest {
            title: Some("New title".into()),
            start_date: None,
            end_date: None,
            description: None,
            visibility: None,
            day_count: None,
            resource_version,
        }
    }

    // Hand-written repository fakes, matching the mock style already used in
    // `point_service` tests. Methods a given test does not expect to be reached
    // `unimplemented!()`, so an unexpected call fails the test loudly.
    #[derive(Default)]
    struct MockPlanRepo {
        plan: Option<TripPlan>,
        owned: Vec<TripPlan>,
        updated: Option<TripPlan>,
        allow_delete: bool,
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
            Ok(self.plan.clone())
        }

        async fn list_by_owner(
            &self,
            _owner_id: Uuid,
            params: &PaginationParams,
        ) -> Result<PaginatedResult<TripPlan>, DomainError> {
            let total = self.owned.len() as i64;
            Ok(PaginatedResult {
                items: self.owned.clone(),
                pagination: PaginationInfo::new(params.page(), params.limit(), total),
            })
        }

        async fn update(
            &self,
            _id: Uuid,
            _req: &UpdatePlanRequest,
            _ctx: &OpContext,
        ) -> Result<TripPlan, DomainError> {
            Ok(self
                .updated
                .clone()
                .expect("update() should not have been reached"))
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
            assert!(
                self.allow_delete,
                "soft_delete() should not have been reached"
            );
            Ok(())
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

    #[derive(Default)]
    struct MockMemberRepo {
        membership: Option<PlanMember>,
        shared: Vec<(TripPlan, MemberRole)>,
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
            Ok(self.shared.clone())
        }
    }

    fn service(plan_repo: MockPlanRepo, member_repo: MockMemberRepo) -> PlanService {
        PlanService::new(Arc::new(plan_repo), Arc::new(member_repo))
    }

    #[tokio::test]
    async fn test_owner_can_get_plan() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let plan_repo = MockPlanRepo {
            plan: Some(sample_plan(owner_id, plan_id)),
            ..Default::default()
        };
        let svc = service(plan_repo, MockMemberRepo::default());

        let result = svc.get_plan(plan_id, owner_id).await;
        assert!(result.is_ok());
    }

    #[tokio::test]
    async fn test_editor_can_get_plan() {
        let owner_id = Uuid::new_v4();
        let editor_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let plan_repo = MockPlanRepo {
            plan: Some(sample_plan(owner_id, plan_id)),
            ..Default::default()
        };
        let member_repo = MockMemberRepo {
            membership: Some(membership(
                plan_id,
                editor_id,
                MemberRole::Editor,
                MemberStatus::Accepted,
            )),
            ..Default::default()
        };
        let svc = service(plan_repo, member_repo);

        let result = svc.get_plan(plan_id, editor_id).await;
        assert!(result.is_ok());
    }

    #[tokio::test]
    async fn test_non_member_cannot_get_plan() {
        let owner_id = Uuid::new_v4();
        let stranger_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let plan_repo = MockPlanRepo {
            plan: Some(sample_plan(owner_id, plan_id)),
            ..Default::default()
        };
        // membership: None -> stranger has no access
        let svc = service(plan_repo, MockMemberRepo::default());

        let result = svc.get_plan(plan_id, stranger_id).await;
        assert!(matches!(result, Err(DomainError::Forbidden(_))));
    }

    #[tokio::test]
    async fn test_pending_member_cannot_get_plan() {
        let owner_id = Uuid::new_v4();
        let member_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let plan_repo = MockPlanRepo {
            plan: Some(sample_plan(owner_id, plan_id)),
            ..Default::default()
        };
        let member_repo = MockMemberRepo {
            membership: Some(membership(
                plan_id,
                member_id,
                MemberRole::Editor,
                MemberStatus::Pending,
            )),
            ..Default::default()
        };
        let svc = service(plan_repo, member_repo);

        let result = svc.get_plan(plan_id, member_id).await;
        assert!(matches!(result, Err(DomainError::Forbidden(_))));
    }

    #[tokio::test]
    async fn test_deleted_plan_returns_not_found() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let mut plan = sample_plan(owner_id, plan_id);
        plan.deleted_at = Some(Utc::now());
        let plan_repo = MockPlanRepo {
            plan: Some(plan),
            ..Default::default()
        };
        let svc = service(plan_repo, MockMemberRepo::default());

        let result = svc.get_plan(plan_id, owner_id).await;
        assert!(matches!(result, Err(DomainError::NotFound(_))));
    }

    #[tokio::test]
    async fn test_editor_can_update_plan() {
        let owner_id = Uuid::new_v4();
        let editor_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let plan = sample_plan(owner_id, plan_id);
        let plan_repo = MockPlanRepo {
            plan: Some(plan.clone()),
            updated: Some(plan),
            ..Default::default()
        };
        let member_repo = MockMemberRepo {
            membership: Some(membership(
                plan_id,
                editor_id,
                MemberRole::Editor,
                MemberStatus::Accepted,
            )),
            ..Default::default()
        };
        let svc = service(plan_repo, member_repo);

        // resource_version matches sample_plan's (1)
        let ctx = OpContext::new(editor_id, ActorKind::User);
        let result = svc
            .update_plan(plan_id, editor_id, update_req(1), &ctx)
            .await;
        assert!(result.is_ok());
    }

    #[tokio::test]
    async fn test_update_plan_version_conflict() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        // plan.resource_version = 1; request carries 2 -> conflict, update() never reached
        let plan_repo = MockPlanRepo {
            plan: Some(sample_plan(owner_id, plan_id)),
            ..Default::default()
        };
        let svc = service(plan_repo, MockMemberRepo::default());

        let ctx = OpContext::new(owner_id, ActorKind::User);
        let result = svc
            .update_plan(plan_id, owner_id, update_req(2), &ctx)
            .await;
        assert!(matches!(result, Err(DomainError::VersionConflict)));
    }

    #[tokio::test]
    async fn test_editor_cannot_delete_plan() {
        let owner_id = Uuid::new_v4();
        let editor_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        // allow_delete = false: soft_delete() must not be reached for a non-owner
        let plan_repo = MockPlanRepo {
            plan: Some(sample_plan(owner_id, plan_id)),
            ..Default::default()
        };
        let member_repo = MockMemberRepo {
            membership: Some(membership(
                plan_id,
                editor_id,
                MemberRole::Editor,
                MemberStatus::Accepted,
            )),
            ..Default::default()
        };
        let svc = service(plan_repo, member_repo);

        let ctx = OpContext::new(editor_id, ActorKind::User);
        let result = svc.delete_plan(plan_id, editor_id, &ctx).await;
        assert!(matches!(result, Err(DomainError::Forbidden(_))));
    }

    #[tokio::test]
    async fn test_owner_can_delete_plan() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let plan_repo = MockPlanRepo {
            plan: Some(sample_plan(owner_id, plan_id)),
            allow_delete: true,
            ..Default::default()
        };
        let svc = service(plan_repo, MockMemberRepo::default());

        let ctx = OpContext::new(owner_id, ActorKind::User);
        let result = svc.delete_plan(plan_id, owner_id, &ctx).await;
        assert!(result.is_ok());
    }

    #[tokio::test]
    async fn test_list_accessible_combines_owned_and_shared() {
        let user_id = Uuid::new_v4();
        let owned_id = Uuid::new_v4();
        let shared_id = Uuid::new_v4();
        let other_owner = Uuid::new_v4();
        let plan_repo = MockPlanRepo {
            owned: vec![sample_plan(user_id, owned_id)],
            ..Default::default()
        };
        let member_repo = MockMemberRepo {
            shared: vec![(sample_plan(other_owner, shared_id), MemberRole::Editor)],
            ..Default::default()
        };
        let svc = service(plan_repo, member_repo);

        let result = svc.list_accessible(user_id).await.unwrap();

        assert_eq!(result.len(), 2);
        assert!(
            result
                .iter()
                .any(|(plan, role)| { plan.id == owned_id && *role == MemberRole::Owner })
        );
        assert!(
            result
                .iter()
                .any(|(plan, role)| { plan.id == shared_id && *role == MemberRole::Editor })
        );
    }
}
