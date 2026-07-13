use std::sync::Arc;
use uuid::Uuid;

use domain::error::DomainError;
use domain::friend::FriendStatus;
use domain::plan_member::{
    InviteMemberRequest, MemberRole, MemberStatus, PlanCollaborator, PlanMember,
    UpdateMemberRequest,
};

use crate::ports::{FriendRepository, MemberRepository, PlanRepository, UserRepository};

pub struct MemberService {
    member_repo: Arc<dyn MemberRepository>,
    plan_repo: Arc<dyn PlanRepository>,
    user_repo: Arc<dyn UserRepository>,
    friend_repo: Arc<dyn FriendRepository>,
}

impl MemberService {
    pub fn new(
        member_repo: Arc<dyn MemberRepository>,
        plan_repo: Arc<dyn PlanRepository>,
        user_repo: Arc<dyn UserRepository>,
        friend_repo: Arc<dyn FriendRepository>,
    ) -> Self {
        Self {
            member_repo,
            plan_repo,
            user_repo,
            friend_repo,
        }
    }

    pub async fn invite_member(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        req: InviteMemberRequest,
    ) -> Result<PlanMember, DomainError> {
        if req.role != MemberRole::Editor {
            return Err(DomainError::Validation(
                "plan memberships only support the editor role".into(),
            ));
        }

        // Check plan exists and user is owner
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
                "only the plan owner can invite members".into(),
            ));
        }

        // Resolve the invitee. Exactly one of user_id / email must be provided:
        // user_id comes from picking an accepted friend, email from manual entry.
        let invitee_id = match (req.user_id, req.email.as_deref()) {
            (Some(_), Some(_)) | (None, None) => {
                return Err(DomainError::Validation(
                    "provide exactly one of user_id or email".into(),
                ));
            }
            (Some(invitee_user_id), None) => {
                // Friend-picker path: the invitee must exist and be an accepted
                // friend of the owner, so this can't be used to invite strangers.
                let invitee = self
                    .user_repo
                    .find_by_id(invitee_user_id)
                    .await?
                    .ok_or_else(|| DomainError::NotFound("invitee not found".into()))?;

                let friendship = self.friend_repo.find_between(user_id, invitee.id).await?;
                let is_friend = friendship
                    .map(|f| f.status == FriendStatus::Accepted)
                    .unwrap_or(false);
                if !is_friend {
                    return Err(DomainError::Forbidden(
                        "only accepted friends can be invited this way".into(),
                    ));
                }
                invitee.id
            }
            (None, Some(email)) => {
                self.user_repo
                    .find_by_email(email)
                    .await?
                    .ok_or_else(|| DomainError::NotFound("no user found with that email".into()))?
                    .id
            }
        };

        // Cannot invite yourself
        if invitee_id == user_id {
            return Err(DomainError::Validation(
                "cannot invite yourself as a member".into(),
            ));
        }

        // Create membership
        self.member_repo
            .invite(plan_id, invitee_id, req.role, user_id)
            .await
    }

    pub async fn list_members(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
    ) -> Result<Vec<PlanMember>, DomainError> {
        // Check plan exists
        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;

        if plan.deleted_at.is_some() {
            return Err(DomainError::NotFound("plan not found".into()));
        }

        // The management roster includes invitation metadata and email addresses,
        // so it is intentionally owner-only. Editors use the presence roster.
        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden(
                "only the plan owner can list members".into(),
            ));
        }

        self.member_repo.list_by_plan(plan_id).await
    }

    /// Privacy-safe participant list for any member of the plan (owner or an
    /// accepted editor). Unlike `list_members` this exposes no email or invite
    /// metadata, so editors can see who they collaborate with without leaking
    /// the owner's bookkeeping. Strangers — including public-plan viewers — are
    /// refused. The owner has no member row, so it is prepended explicitly.
    pub async fn list_collaborators(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
    ) -> Result<Vec<PlanCollaborator>, DomainError> {
        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;

        if plan.deleted_at.is_some() {
            return Err(DomainError::NotFound("plan not found".into()));
        }

        if plan.owner_id != user_id {
            let membership = self.member_repo.find_membership(plan_id, user_id).await?;
            let is_member = membership
                .map(|m| m.status == MemberStatus::Accepted && m.role == MemberRole::Editor)
                .unwrap_or(false);
            if !is_member {
                return Err(DomainError::Forbidden(
                    "you do not have access to this plan".into(),
                ));
            }
        }

        let mut collaborators = Vec::new();
        if let Some(owner) = self.user_repo.find_by_id(plan.owner_id).await? {
            collaborators.push(PlanCollaborator {
                user_id: owner.id,
                display_name: owner.display_name,
                avatar_url: owner.avatar_url,
                role: MemberRole::Owner,
            });
        }
        collaborators.extend(
            self.member_repo
                .list_accepted_collaborators(plan_id)
                .await?,
        );
        Ok(collaborators)
    }

    pub async fn update_member(
        &self,
        member_id: Uuid,
        user_id: Uuid,
        req: UpdateMemberRequest,
    ) -> Result<PlanMember, DomainError> {
        if req.role == Some(MemberRole::Owner) {
            return Err(DomainError::Validation(
                "plan memberships only support the editor role".into(),
            ));
        }

        let member = self
            .member_repo
            .find_by_id(member_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("member not found".into()))?;

        // Get plan to check ownership
        let plan = self
            .plan_repo
            .find_by_id(member.plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;

        let is_owner = plan.owner_id == user_id;
        let is_self = member.user_id == user_id;

        // Owner can change role and status of any member
        // The invited user themselves can only accept/decline (change their own status)
        if !is_owner && !is_self {
            return Err(DomainError::Forbidden(
                "you are not authorized to update this member".into(),
            ));
        }

        if !is_owner && req.role.is_some() {
            return Err(DomainError::Forbidden(
                "only the plan owner can change member roles".into(),
            ));
        }

        if let Some(status) = req.status {
            // Non-owner (self) can only transition from pending to accepted/declined
            if !is_owner && is_self {
                if member.status != MemberStatus::Pending {
                    return Err(DomainError::Forbidden(
                        "can only accept or decline a pending invitation".into(),
                    ));
                }
                if status != MemberStatus::Accepted && status != MemberStatus::Declined {
                    return Err(DomainError::Forbidden(
                        "you can only accept or decline the invitation".into(),
                    ));
                }
            }
        }

        // Apply role and status in one atomic statement so they can't half-commit.
        self.member_repo
            .update_role_status(member_id, req.role, req.status)
            .await?;

        // Return updated member
        self.member_repo
            .find_by_id(member_id)
            .await?
            .ok_or_else(|| DomainError::Internal("failed to fetch updated member".into()))
    }

    pub async fn remove_member(
        &self,
        plan_id: Uuid,
        member_id: Uuid,
        user_id: Uuid,
    ) -> Result<Uuid, DomainError> {
        // Check plan ownership
        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;

        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden(
                "only the plan owner can remove members".into(),
            ));
        }

        // Verify member belongs to this plan
        let member = self
            .member_repo
            .find_by_id(member_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("member not found".into()))?;

        if member.plan_id != plan_id {
            return Err(DomainError::NotFound(
                "member does not belong to this plan".into(),
            ));
        }

        self.member_repo.delete(member_id).await?;
        Ok(member.user_id)
    }

    pub async fn accept_invite(
        &self,
        member_id: Uuid,
        user_id: Uuid,
    ) -> Result<PlanMember, DomainError> {
        let member = self
            .member_repo
            .find_by_id(member_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("member not found".into()))?;

        if member.user_id != user_id {
            return Err(DomainError::Forbidden(
                "you can only accept your own invitation".into(),
            ));
        }

        if member.status != MemberStatus::Pending {
            return Err(DomainError::Forbidden(
                "this invitation is no longer pending".into(),
            ));
        }

        self.member_repo
            .update_status(member_id, MemberStatus::Accepted)
            .await?;

        self.member_repo
            .find_by_id(member_id)
            .await?
            .ok_or_else(|| DomainError::Internal("failed to fetch accepted member".into()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use async_trait::async_trait;
    use chrono::Utc;
    use domain::friend::{FeedEvent, Friendship, UserSearchResult};
    use domain::pagination::{PaginatedResult, PaginationParams};
    use domain::trip_plan::{CreatePlanRequest, PlanVisibility, TripPlan, UpdatePlanRequest};
    use domain::user::{ROLE_USER, STATUS_ACTIVE, User};

    const OWNER: Uuid = Uuid::from_u128(1);
    const FRIEND: Uuid = Uuid::from_u128(2);
    const PLAN: Uuid = Uuid::from_u128(3);

    fn unused<T>() -> Result<T, DomainError> {
        Err(DomainError::Internal("unused in test".into()))
    }

    fn plan() -> TripPlan {
        TripPlan {
            id: PLAN,
            owner_id: OWNER,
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

    fn user(id: Uuid) -> User {
        User {
            id,
            email: Some("friend@example.com".into()),
            phone: None,
            password_hash: None,
            display_name: "Friend".into(),
            avatar_url: None,
            role: ROLE_USER.into(),
            status: STATUS_ACTIVE.into(),
            created_at: Utc::now(),
            updated_at: Utc::now(),
            bio: None,
            home_city: None,
        }
    }

    fn friendship(status: FriendStatus) -> Friendship {
        Friendship {
            id: Uuid::from_u128(9),
            requester_id: OWNER,
            addressee_id: FRIEND,
            status,
            source: "search".into(),
            created_at: Utc::now(),
            updated_at: Utc::now(),
            friend_id: FRIEND,
            friend_display_name: "Friend".into(),
            friend_avatar_url: None,
            shared_trips: 0,
            online: false,
            last_seen_at: None,
            is_editing: false,
        }
    }

    struct Plans;
    #[async_trait]
    impl PlanRepository for Plans {
        async fn create(&self, _: Uuid, _: &CreatePlanRequest) -> Result<TripPlan, DomainError> {
            unused()
        }
        async fn find_by_id(&self, _: Uuid) -> Result<Option<TripPlan>, DomainError> {
            Ok(Some(plan()))
        }
        async fn list_by_owner(
            &self,
            _: Uuid,
            _: &PaginationParams,
        ) -> Result<PaginatedResult<TripPlan>, DomainError> {
            unused()
        }
        async fn update(
            &self,
            _: Uuid,
            _: &UpdatePlanRequest,
            _: &domain::plan_operation::OpContext,
        ) -> Result<TripPlan, DomainError> {
            unused()
        }
        async fn list_public(
            &self,
            _: &PaginationParams,
            _: Option<&str>,
        ) -> Result<PaginatedResult<TripPlan>, DomainError> {
            unused()
        }
        async fn update_cities(&self, _: Uuid, _: &[String]) -> Result<(), DomainError> {
            Ok(())
        }
        async fn soft_delete(
            &self,
            _: Uuid,
            _: &domain::plan_operation::OpContext,
        ) -> Result<(), DomainError> {
            unused()
        }
        async fn list_by_owner_visibility(
            &self,
            _: Uuid,
            _: &[PlanVisibility],
        ) -> Result<Vec<TripPlan>, DomainError> {
            unused()
        }

        async fn restore_plan(
            &self,
            _: Uuid,
            _: &serde_json::Value,
        ) -> Result<TripPlan, DomainError> {
            unused()
        }
    }

    /// `find_by_id`/`find_by_email` each return the configured user (or None).
    struct Users {
        by_id: Option<User>,
        by_email: Option<User>,
    }
    #[async_trait]
    impl UserRepository for Users {
        async fn create(&self, _: &str, _: &str, _: &str, _: &str) -> Result<User, DomainError> {
            unused()
        }
        async fn find_by_id(&self, _: Uuid) -> Result<Option<User>, DomainError> {
            Ok(self.by_id.clone())
        }
        async fn find_by_email(&self, _: &str) -> Result<Option<User>, DomainError> {
            Ok(self.by_email.clone())
        }
        async fn find_by_phone(&self, _: &str) -> Result<Option<User>, DomainError> {
            Ok(None)
        }
        async fn find_by_friend_code(&self, _: &str) -> Result<Option<User>, DomainError> {
            Ok(None)
        }
        async fn friend_code(&self, _: Uuid) -> Result<Option<String>, DomainError> {
            Ok(None)
        }
        async fn search(&self, _: &str, _: i64, _: i64) -> Result<Vec<User>, DomainError> {
            Ok(vec![])
        }
        async fn update_profile(
            &self,
            _: Uuid,
            _: Option<&str>,
            _: Option<&str>,
            _: Option<&str>,
        ) -> Result<User, DomainError> {
            unused()
        }
    }

    /// `find_between` returns the configured friendship (or None) for every pair.
    struct Friends(Option<Friendship>);
    #[async_trait]
    impl FriendRepository for Friends {
        async fn send_request(&self, _: Uuid, _: Uuid, _: &str) -> Result<Friendship, DomainError> {
            unused()
        }
        async fn find_by_id(&self, _: Uuid, _: Uuid) -> Result<Option<Friendship>, DomainError> {
            Ok(None)
        }
        async fn find_between(&self, _: Uuid, _: Uuid) -> Result<Option<Friendship>, DomainError> {
            Ok(self.0.clone())
        }
        async fn list_accepted(&self, _: Uuid) -> Result<Vec<Friendship>, DomainError> {
            Ok(vec![])
        }
        async fn list_incoming(&self, _: Uuid) -> Result<Vec<Friendship>, DomainError> {
            Ok(vec![])
        }
        async fn list_outgoing(&self, _: Uuid) -> Result<Vec<Friendship>, DomainError> {
            Ok(vec![])
        }
        async fn respond(
            &self,
            _: Uuid,
            _: Uuid,
            _: FriendStatus,
        ) -> Result<Option<Friendship>, DomainError> {
            Ok(None)
        }
        async fn delete(&self, _: Uuid, _: Uuid) -> Result<bool, DomainError> {
            Ok(false)
        }
        async fn list_suggestions(
            &self,
            _: Uuid,
            _: i64,
        ) -> Result<Vec<UserSearchResult>, DomainError> {
            Ok(vec![])
        }
        async fn shared_trip_count(&self, _: Uuid, _: Uuid) -> Result<i64, DomainError> {
            Ok(0)
        }
        async fn mutual_friends(
            &self,
            _: Uuid,
            _: Uuid,
            _: i64,
        ) -> Result<Vec<domain::friend::MutualFriend>, DomainError> {
            Ok(vec![])
        }
        async fn list_feed(&self, _: Uuid, _: i64) -> Result<Vec<FeedEvent>, DomainError> {
            Ok(vec![])
        }
    }

    /// Records the invitee passed to `invite` so tests can assert who was invited.
    /// `membership` and `collaborators` back the collaborator-listing paths.
    #[derive(Default)]
    struct Members {
        membership: Option<PlanMember>,
        collaborators: Vec<PlanCollaborator>,
    }
    #[async_trait]
    impl MemberRepository for Members {
        async fn invite(
            &self,
            plan_id: Uuid,
            user_id: Uuid,
            role: MemberRole,
            invited_by: Uuid,
        ) -> Result<PlanMember, DomainError> {
            Ok(PlanMember {
                id: Uuid::from_u128(100),
                plan_id,
                user_id,
                role,
                status: MemberStatus::Pending,
                invited_by,
                created_at: Utc::now(),
                updated_at: Utc::now(),
                user_display_name: None,
                user_email: None,
            })
        }
        async fn find_by_id(&self, _: Uuid) -> Result<Option<PlanMember>, DomainError> {
            Ok(None)
        }
        async fn list_by_plan(&self, _: Uuid) -> Result<Vec<PlanMember>, DomainError> {
            Ok(vec![])
        }
        async fn list_accepted_collaborators(
            &self,
            _: Uuid,
        ) -> Result<Vec<PlanCollaborator>, DomainError> {
            Ok(self.collaborators.clone())
        }
        async fn update_status(&self, _: Uuid, _: MemberStatus) -> Result<(), DomainError> {
            unused()
        }
        async fn update_role_status(
            &self,
            _: Uuid,
            _: Option<MemberRole>,
            _: Option<MemberStatus>,
        ) -> Result<(), DomainError> {
            unused()
        }
        async fn delete(&self, _: Uuid) -> Result<(), DomainError> {
            unused()
        }
        async fn find_membership(
            &self,
            _: Uuid,
            _: Uuid,
        ) -> Result<Option<PlanMember>, DomainError> {
            Ok(self.membership.clone())
        }
        async fn list_plans_for_user(
            &self,
            _: Uuid,
        ) -> Result<Vec<(TripPlan, MemberRole)>, DomainError> {
            Ok(vec![])
        }
    }

    fn service(users: Users, friends: Friends) -> MemberService {
        MemberService::new(
            Arc::new(Members::default()),
            Arc::new(Plans),
            Arc::new(users),
            Arc::new(friends),
        )
    }

    /// Build a service whose member repo is pre-seeded, for collaborator tests.
    fn service_with_members(users: Users, members: Members) -> MemberService {
        MemberService::new(
            Arc::new(members),
            Arc::new(Plans),
            Arc::new(users),
            Arc::new(Friends(None)),
        )
    }

    fn collaborator(id: Uuid) -> PlanCollaborator {
        PlanCollaborator {
            user_id: id,
            display_name: "Editor".into(),
            avatar_url: None,
            role: MemberRole::Editor,
        }
    }

    fn accepted_editor(user_id: Uuid) -> PlanMember {
        PlanMember {
            id: Uuid::from_u128(200),
            plan_id: PLAN,
            user_id,
            role: MemberRole::Editor,
            status: MemberStatus::Accepted,
            invited_by: OWNER,
            created_at: Utc::now(),
            updated_at: Utc::now(),
            user_display_name: None,
            user_email: None,
        }
    }

    fn invite_by_user(id: Uuid) -> InviteMemberRequest {
        InviteMemberRequest {
            user_id: Some(id),
            email: None,
            role: MemberRole::Editor,
        }
    }

    #[tokio::test]
    async fn invites_accepted_friend_by_user_id() {
        let svc = service(
            Users {
                by_id: Some(user(FRIEND)),
                by_email: None,
            },
            Friends(Some(friendship(FriendStatus::Accepted))),
        );
        let member = svc
            .invite_member(PLAN, OWNER, invite_by_user(FRIEND))
            .await
            .expect("accepted friend should be invitable");
        assert_eq!(member.user_id, FRIEND);
        assert_eq!(member.status, MemberStatus::Pending);
    }

    #[tokio::test]
    async fn rejects_non_friend_by_user_id() {
        let svc = service(
            Users {
                by_id: Some(user(FRIEND)),
                by_email: None,
            },
            Friends(None),
        );
        let err = svc
            .invite_member(PLAN, OWNER, invite_by_user(FRIEND))
            .await
            .unwrap_err();
        assert!(matches!(err, DomainError::Forbidden(_)));
    }

    #[tokio::test]
    async fn rejects_pending_friend_by_user_id() {
        let svc = service(
            Users {
                by_id: Some(user(FRIEND)),
                by_email: None,
            },
            Friends(Some(friendship(FriendStatus::Pending))),
        );
        let err = svc
            .invite_member(PLAN, OWNER, invite_by_user(FRIEND))
            .await
            .unwrap_err();
        assert!(matches!(err, DomainError::Forbidden(_)));
    }

    #[tokio::test]
    async fn rejects_both_user_id_and_email() {
        let svc = service(
            Users {
                by_id: Some(user(FRIEND)),
                by_email: Some(user(FRIEND)),
            },
            Friends(Some(friendship(FriendStatus::Accepted))),
        );
        let req = InviteMemberRequest {
            user_id: Some(FRIEND),
            email: Some("friend@example.com".into()),
            role: MemberRole::Editor,
        };
        let err = svc.invite_member(PLAN, OWNER, req).await.unwrap_err();
        assert!(matches!(err, DomainError::Validation(_)));
    }

    #[tokio::test]
    async fn rejects_neither_user_id_nor_email() {
        let svc = service(
            Users {
                by_id: None,
                by_email: None,
            },
            Friends(None),
        );
        let req = InviteMemberRequest {
            user_id: None,
            email: None,
            role: MemberRole::Editor,
        };
        let err = svc.invite_member(PLAN, OWNER, req).await.unwrap_err();
        assert!(matches!(err, DomainError::Validation(_)));
    }

    #[tokio::test]
    async fn rejects_inviting_self_by_user_id() {
        let svc = service(
            Users {
                by_id: Some(user(OWNER)),
                by_email: None,
            },
            Friends(Some(friendship(FriendStatus::Accepted))),
        );
        let err = svc
            .invite_member(PLAN, OWNER, invite_by_user(OWNER))
            .await
            .unwrap_err();
        assert!(matches!(err, DomainError::Validation(_)));
    }

    #[tokio::test]
    async fn invites_by_email_still_works() {
        let svc = service(
            Users {
                by_id: None,
                by_email: Some(user(FRIEND)),
            },
            Friends(None),
        );
        let req = InviteMemberRequest {
            user_id: None,
            email: Some("friend@example.com".into()),
            role: MemberRole::Editor,
        };
        let member = svc
            .invite_member(PLAN, OWNER, req)
            .await
            .expect("email invite should still work");
        assert_eq!(member.user_id, FRIEND);
    }

    #[tokio::test]
    async fn collaborators_include_owner_first_and_never_leak_email() {
        let svc = service_with_members(
            Users {
                by_id: Some(user(OWNER)),
                by_email: None,
            },
            Members {
                membership: None,
                collaborators: vec![collaborator(FRIEND)],
            },
        );
        let list = svc
            .list_collaborators(PLAN, OWNER)
            .await
            .expect("owner may list collaborators");
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].user_id, OWNER);
        assert_eq!(list[0].role, MemberRole::Owner);
        assert_eq!(list[1].user_id, FRIEND);
        // Privacy: the serialized payload must carry no email field.
        let json = serde_json::to_string(&list).unwrap();
        assert!(
            !json.contains("email"),
            "collaborator payload leaked email: {json}"
        );
    }

    #[tokio::test]
    async fn accepted_editor_may_list_collaborators() {
        let svc = service_with_members(
            Users {
                by_id: Some(user(OWNER)),
                by_email: None,
            },
            Members {
                membership: Some(accepted_editor(FRIEND)),
                collaborators: vec![collaborator(FRIEND)],
            },
        );
        let list = svc
            .list_collaborators(PLAN, FRIEND)
            .await
            .expect("accepted editor may list collaborators");
        assert_eq!(list.len(), 2);
    }

    #[tokio::test]
    async fn stranger_cannot_list_collaborators() {
        let svc = service_with_members(
            Users {
                by_id: Some(user(OWNER)),
                by_email: None,
            },
            Members {
                membership: None,
                collaborators: vec![],
            },
        );
        let err = svc.list_collaborators(PLAN, FRIEND).await.unwrap_err();
        assert!(matches!(err, DomainError::Forbidden(_)));
    }
}
