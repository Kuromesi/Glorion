use std::sync::Arc;
use uuid::Uuid;

use domain::comment::{Comment, CreateCommentRequest};
use domain::error::DomainError;
use domain::pagination::{PaginatedResult, PaginationParams};
use domain::plan_point::PlanPoint;
use domain::rating::{CreateRatingRequest, Rating};
use domain::friend::FriendStatus;
use domain::trip_plan::{PlanVisibility, TripPlan};

use crate::ports::{CommentRepository, FriendRepository, PlanRepository, PointRepository, RatingRepository};

pub struct PublicService {
    plan_repo: Arc<dyn PlanRepository>,
    point_repo: Arc<dyn PointRepository>,
    rating_repo: Arc<dyn RatingRepository>,
    comment_repo: Arc<dyn CommentRepository>,
    friend_repo: Arc<dyn FriendRepository>,
}

impl PublicService {
    pub fn new(
        plan_repo: Arc<dyn PlanRepository>,
        point_repo: Arc<dyn PointRepository>,
        rating_repo: Arc<dyn RatingRepository>,
        comment_repo: Arc<dyn CommentRepository>,
        friend_repo: Arc<dyn FriendRepository>,
    ) -> Self {
        Self {
            plan_repo,
            point_repo,
            rating_repo,
            comment_repo,
            friend_repo,
        }
    }

    pub async fn list_public_plans(
        &self,
        params: PaginationParams,
        city: Option<String>,
    ) -> Result<PaginatedResult<TripPlan>, DomainError> {
        self.plan_repo.list_public(&params, city.as_deref()).await
    }

    pub async fn get_public_plan(&self, viewer: Uuid, plan_id: Uuid) -> Result<TripPlan, DomainError> {
        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;

        if plan.deleted_at.is_some() {
            return Err(DomainError::NotFound("plan not found".into()));
        }

        match plan.visibility {
            PlanVisibility::Public => Ok(plan),
            PlanVisibility::Friends => {
                if plan.owner_id == viewer {
                    return Ok(plan);
                }
                match self.friend_repo.find_between(viewer, plan.owner_id).await? {
                    Some(f) if f.status == FriendStatus::Accepted => Ok(plan),
                    _ => Err(DomainError::Forbidden("this plan is friends-only".into())),
                }
            }
            PlanVisibility::Private => {
                if plan.owner_id == viewer {
                    Ok(plan)
                } else {
                    Err(DomainError::Forbidden("this plan is private".into()))
                }
            }
        }
    }

    pub async fn list_plan_points(
        &self,
        viewer: Uuid,
        plan_id: Uuid,
    ) -> Result<Vec<PlanPoint>, DomainError> {
        // Reuse the exact same visibility gate — authorizes Public/Friends/Private access
        self.get_public_plan(viewer, plan_id).await?;

        self.point_repo.list_by_plan(plan_id).await
    }

    pub async fn rate_plan(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        req: CreateRatingRequest,
    ) -> Result<Rating, DomainError> {
        if req.score < 1 || req.score > 5 {
            return Err(DomainError::Validation(
                "score must be between 1 and 5".into(),
            ));
        }

        // Verify plan exists and is accessible to the acting user
        let plan = self.get_public_plan(user_id, plan_id).await?;

        // Can't rate own plan
        if plan.owner_id == user_id {
            return Err(DomainError::Forbidden(
                "you cannot rate your own plan".into(),
            ));
        }

        self.rating_repo.upsert(plan_id, user_id, req.score).await
    }

    pub async fn add_comment(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        req: CreateCommentRequest,
    ) -> Result<Comment, DomainError> {
        let content = req.content.trim();
        if content.is_empty() || content.len() > 2000 {
            return Err(DomainError::Validation(
                "comment content must be between 1 and 2000 characters".into(),
            ));
        }

        // Verify plan exists and is accessible to the acting user
        self.get_public_plan(user_id, plan_id).await?;

        self.comment_repo.create(plan_id, user_id, content).await
    }

    pub async fn list_comments(
        &self,
        viewer: Uuid,
        plan_id: Uuid,
        params: PaginationParams,
    ) -> Result<PaginatedResult<Comment>, DomainError> {
        // Verify plan exists and is accessible to the viewer
        self.get_public_plan(viewer, plan_id).await?;

        self.comment_repo.list_by_plan(plan_id, &params).await
    }

    pub async fn delete_comment(&self, comment_id: Uuid, user_id: Uuid) -> Result<(), DomainError> {
        let comment = self
            .comment_repo
            .find_by_id(comment_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("comment not found".into()))?;

        // Only the comment's author may delete it.
        if comment.user_id != Some(user_id) {
            return Err(DomainError::Forbidden("not comment author".into()));
        }

        self.comment_repo.delete(comment_id).await
    }
}
