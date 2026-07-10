use std::sync::Arc;
use uuid::Uuid;

use domain::error::DomainError;
use domain::plan_member::{
    InviteMemberRequest, MemberRole, MemberStatus, PlanMember, UpdateMemberRequest,
};

use crate::ports::{MemberRepository, PlanRepository, UserRepository};

pub struct MemberService {
    member_repo: Arc<dyn MemberRepository>,
    plan_repo: Arc<dyn PlanRepository>,
    user_repo: Arc<dyn UserRepository>,
}

impl MemberService {
    pub fn new(
        member_repo: Arc<dyn MemberRepository>,
        plan_repo: Arc<dyn PlanRepository>,
        user_repo: Arc<dyn UserRepository>,
    ) -> Self {
        Self {
            member_repo,
            plan_repo,
            user_repo,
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

        // Find invitee by email
        let invitee = self
            .user_repo
            .find_by_email(&req.email)
            .await?
            .ok_or_else(|| DomainError::NotFound("no user found with that email".into()))?;

        // Cannot invite yourself
        if invitee.id == user_id {
            return Err(DomainError::Validation(
                "cannot invite yourself as a member".into(),
            ));
        }

        // Create membership
        self.member_repo
            .invite(plan_id, invitee.id, req.role, user_id)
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
