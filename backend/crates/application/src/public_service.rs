use std::sync::Arc;
use uuid::Uuid;

use domain::comment::{Comment, CreateCommentRequest};
use domain::error::DomainError;
use domain::friend::FriendStatus;
use domain::pagination::{PaginatedResult, PaginationParams};
use domain::plan_point::PlanPoint;
use domain::rating::{CreateRatingRequest, Rating};
use domain::trip_plan::{PlanVisibility, TripPlan};

use crate::ports::{
    CommentRepository, FriendRepository, PlanRepository, PointRepository, RatingRepository,
};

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

    pub async fn get_public_plan(
        &self,
        viewer: Uuid,
        plan_id: Uuid,
    ) -> Result<TripPlan, DomainError> {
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

#[cfg(test)]
mod tests {
    use super::*;
    use async_trait::async_trait;
    use chrono::Utc;
    use domain::comment::Comment;
    use domain::friend::{FeedEvent, FriendStatus, Friendship, MutualFriend, UserSearchResult};
    use domain::pagination::{PaginatedResult, PaginationParams};
    use domain::plan_point::{CreatePointRequest, PlanPoint, UpdatePointRequest};
    use domain::rating::Rating;
    use domain::trip_plan::{CreatePlanRequest, PlanVisibility, TripPlan, UpdatePlanRequest};
    use std::sync::Arc;
    use uuid::Uuid;

    use crate::ports::{
        CommentRepository, FriendRepository, PlanRepository, PointRepository, RatingRepository,
    };

    // ── helpers ───────────────────────────────────────────────────────

    fn sample_plan(id: Uuid, owner_id: Uuid, vis: PlanVisibility) -> TripPlan {
        TripPlan {
            id,
            owner_id,
            title: format!("{vis:?} plan"),
            cities: vec!["Tokyo".into()],
            start_date: None,
            end_date: None,
            description: None,
            visibility: vis,
            cover_image_url: None,
            day_count: 1,
            resource_version: 1,
            published_at: None,
            created_at: Utc::now(),
            updated_at: Utc::now(),
            deleted_at: None,
        }
    }

    fn sample_friendship(viewer: Uuid, target: Uuid, status: FriendStatus) -> Friendship {
        Friendship {
            id: Uuid::new_v4(),
            requester_id: viewer,
            addressee_id: target,
            status,
            source: "test".into(),
            created_at: Utc::now(),
            updated_at: Utc::now(),
            friend_id: target,
            friend_display_name: "Friend".into(),
            friend_avatar_url: None,
            shared_trips: 0,
            online: false,
            last_seen_at: None,
            is_editing: false,
        }
    }

    // ── mock repos ────────────────────────────────────────────────────

    /// Mock PlanRepository that returns a specific plan for a given ID.
    /// This exercises the real find_by_id path in get_public_plan.
    struct MockPlanRepo {
        plan: Option<TripPlan>,
    }

    #[async_trait]
    impl PlanRepository for MockPlanRepo {
        async fn create(&self, _: Uuid, _: &CreatePlanRequest) -> Result<TripPlan, DomainError> {
            unimplemented!()
        }
        async fn find_by_id(&self, _id: Uuid) -> Result<Option<TripPlan>, DomainError> {
            Ok(self.plan.clone())
        }
        async fn list_by_owner(
            &self,
            _: Uuid,
            _: &PaginationParams,
        ) -> Result<PaginatedResult<TripPlan>, DomainError> {
            unimplemented!()
        }
        async fn update(
            &self,
            _: Uuid,
            _: &UpdatePlanRequest,
            _: &domain::plan_operation::OpContext,
        ) -> Result<TripPlan, DomainError> {
            unimplemented!()
        }
        async fn list_public(
            &self,
            _: &PaginationParams,
            _: Option<&str>,
        ) -> Result<PaginatedResult<TripPlan>, DomainError> {
            unimplemented!()
        }
        async fn update_cities(&self, _: Uuid, _: &[String]) -> Result<(), DomainError> {
            unimplemented!()
        }
        async fn soft_delete(
            &self,
            _: Uuid,
            _: &domain::plan_operation::OpContext,
        ) -> Result<(), DomainError> {
            unimplemented!()
        }
        async fn list_by_owner_visibility(
            &self,
            _: Uuid,
            _: &[PlanVisibility],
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

    /// Mock FriendRepository that returns a configurable friendship for find_between.
    /// This exercises the real find_between path in the Friends visibility gate.
    struct MockFriendRepo {
        friendship: Option<Friendship>,
    }

    #[async_trait]
    impl FriendRepository for MockFriendRepo {
        async fn send_request(&self, _: Uuid, _: Uuid, _: &str) -> Result<Friendship, DomainError> {
            unimplemented!()
        }
        async fn find_by_id(&self, _: Uuid, _: Uuid) -> Result<Option<Friendship>, DomainError> {
            unimplemented!()
        }
        async fn find_between(&self, _: Uuid, _: Uuid) -> Result<Option<Friendship>, DomainError> {
            Ok(self.friendship.clone())
        }
        async fn list_accepted(&self, _: Uuid) -> Result<Vec<Friendship>, DomainError> {
            unimplemented!()
        }
        async fn list_incoming(&self, _: Uuid) -> Result<Vec<Friendship>, DomainError> {
            unimplemented!()
        }
        async fn list_outgoing(&self, _: Uuid) -> Result<Vec<Friendship>, DomainError> {
            unimplemented!()
        }
        async fn respond(
            &self,
            _: Uuid,
            _: Uuid,
            _: FriendStatus,
        ) -> Result<Option<Friendship>, DomainError> {
            unimplemented!()
        }
        async fn delete(&self, _: Uuid, _: Uuid) -> Result<bool, DomainError> {
            unimplemented!()
        }
        async fn list_suggestions(
            &self,
            _: Uuid,
            _: i64,
        ) -> Result<Vec<UserSearchResult>, DomainError> {
            unimplemented!()
        }
        async fn shared_trip_count(&self, _: Uuid, _: Uuid) -> Result<i64, DomainError> {
            unimplemented!()
        }
        async fn mutual_friends(
            &self,
            _: Uuid,
            _: Uuid,
            _: i64,
        ) -> Result<Vec<MutualFriend>, DomainError> {
            unimplemented!()
        }
        async fn list_feed(&self, _: Uuid, _: i64) -> Result<Vec<FeedEvent>, DomainError> {
            unimplemented!()
        }
    }

    struct MockPointRepo;

    #[async_trait]
    impl PointRepository for MockPointRepo {
        async fn create(
            &self,
            _: Uuid,
            _: Uuid,
            _: &CreatePointRequest,
            _: &domain::plan_operation::OpContext,
        ) -> Result<PlanPoint, DomainError> {
            unimplemented!()
        }
        async fn create_many(
            &self,
            _: Uuid,
            _: Uuid,
            _: &[CreatePointRequest],
            _: &domain::plan_operation::OpContext,
        ) -> Result<Vec<PlanPoint>, DomainError> {
            unimplemented!()
        }
        async fn list_by_plan(&self, _: Uuid) -> Result<Vec<PlanPoint>, DomainError> {
            unimplemented!()
        }
        async fn update(
            &self,
            _: Uuid,
            _: Uuid,
            _: &UpdatePointRequest,
            _: Option<i32>,
            _: &domain::plan_operation::OpContext,
        ) -> Result<PlanPoint, DomainError> {
            unimplemented!()
        }
        async fn append_photos(
            &self,
            _: Uuid,
            _: Uuid,
            _: &[String],
            _: &domain::plan_operation::OpContext,
        ) -> Result<PlanPoint, DomainError> {
            unimplemented!()
        }
        async fn delete(
            &self,
            _: Uuid,
            _: Uuid,
            _: &domain::plan_operation::OpContext,
        ) -> Result<(), DomainError> {
            unimplemented!()
        }
        async fn reorder(
            &self,
            _: Uuid,
            _: &[Uuid],
            _: &domain::plan_operation::OpContext,
        ) -> Result<(), DomainError> {
            unimplemented!()
        }

        async fn restore_point(
            &self,
            _plan_id: Uuid,
            _point_id: Uuid,
            _snapshot: &serde_json::Value,
        ) -> Result<PlanPoint, DomainError> {
            unimplemented!()
        }

        async fn remove_point_for_undo(
            &self,
            _plan_id: Uuid,
            _point_id: Uuid,
        ) -> Result<(), DomainError> {
            unimplemented!()
        }
    }

    struct MockRatingRepo;

    #[async_trait]
    impl RatingRepository for MockRatingRepo {
        async fn upsert(&self, _: Uuid, _: Uuid, _: i32) -> Result<Rating, DomainError> {
            unimplemented!()
        }
        async fn get_average(&self, _: Uuid) -> Result<Option<f64>, DomainError> {
            unimplemented!()
        }
    }

    struct MockCommentRepo;

    #[async_trait]
    impl CommentRepository for MockCommentRepo {
        async fn create(&self, _: Uuid, _: Uuid, _: &str) -> Result<Comment, DomainError> {
            unimplemented!()
        }
        async fn find_by_id(&self, _: Uuid) -> Result<Option<Comment>, DomainError> {
            unimplemented!()
        }
        async fn list_by_plan(
            &self,
            _: Uuid,
            _: &PaginationParams,
        ) -> Result<PaginatedResult<Comment>, DomainError> {
            unimplemented!()
        }
        async fn delete(&self, _: Uuid) -> Result<(), DomainError> {
            unimplemented!()
        }
    }

    fn build_service(plan: Option<TripPlan>, friendship: Option<Friendship>) -> PublicService {
        PublicService::new(
            Arc::new(MockPlanRepo { plan }),
            Arc::new(MockPointRepo),
            Arc::new(MockRatingRepo),
            Arc::new(MockCommentRepo),
            Arc::new(MockFriendRepo { friendship }),
        )
    }

    // ── visibility gate test matrix ───────────────────────────────────

    #[tokio::test]
    async fn public_plan_any_viewer_gets_ok() {
        let owner = Uuid::new_v4();
        let stranger = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let svc = build_service(
            Some(sample_plan(plan_id, owner, PlanVisibility::Public)),
            None, // no friendship needed
        );

        let result = svc.get_public_plan(stranger, plan_id).await;
        assert!(result.is_ok(), "stranger should see a public plan");
        assert_eq!(result.unwrap().id, plan_id);
    }

    #[tokio::test]
    async fn friends_plan_owner_gets_ok() {
        let owner = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let svc = build_service(
            Some(sample_plan(plan_id, owner, PlanVisibility::Friends)),
            None,
        );

        let result = svc.get_public_plan(owner, plan_id).await;
        assert!(
            result.is_ok(),
            "owner should see their own friends-only plan"
        );
    }

    #[tokio::test]
    async fn friends_plan_accepted_friend_gets_ok() {
        let owner = Uuid::new_v4();
        let friend = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let svc = build_service(
            Some(sample_plan(plan_id, owner, PlanVisibility::Friends)),
            Some(sample_friendship(friend, owner, FriendStatus::Accepted)),
        );

        let result = svc.get_public_plan(friend, plan_id).await;
        assert!(
            result.is_ok(),
            "accepted friend should see a friends-only plan"
        );
    }

    #[tokio::test]
    async fn friends_plan_stranger_gets_forbidden() {
        let owner = Uuid::new_v4();
        let stranger = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let svc = build_service(
            Some(sample_plan(plan_id, owner, PlanVisibility::Friends)),
            None, // no friendship → stranger
        );

        let result = svc.get_public_plan(stranger, plan_id).await;
        assert!(
            matches!(result, Err(DomainError::Forbidden(_))),
            "stranger should be forbidden from friends-only plan, got {result:?}"
        );
    }

    #[tokio::test]
    async fn private_plan_owner_gets_ok() {
        let owner = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let svc = build_service(
            Some(sample_plan(plan_id, owner, PlanVisibility::Private)),
            None,
        );

        let result = svc.get_public_plan(owner, plan_id).await;
        assert!(result.is_ok(), "owner should see their own private plan");
    }

    #[tokio::test]
    async fn private_plan_non_owner_gets_forbidden() {
        let owner = Uuid::new_v4();
        let other = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let svc = build_service(
            Some(sample_plan(plan_id, owner, PlanVisibility::Private)),
            None,
        );

        let result = svc.get_public_plan(other, plan_id).await;
        assert!(
            matches!(result, Err(DomainError::Forbidden(_))),
            "non-owner should be forbidden from private plan, got {result:?}"
        );
    }
}
