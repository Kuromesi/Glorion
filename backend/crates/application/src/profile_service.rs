use std::sync::Arc;

use chrono::{DateTime, Utc};
use serde::Serialize;
use uuid::Uuid;

use crate::ports::{FriendRepository, PlanRepository, UserRepository};
use domain::error::DomainError;
use domain::friend::{FriendStatus, MutualFriend};
use domain::trip_plan::{PlanVisibility, TripPlan};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ProfileRelation {
    #[serde(rename = "self")]
    SelfUser,
    Friend,
    Stranger,
}

#[derive(Debug, Clone, Serialize)]
pub struct CityCount {
    pub name: String,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProfileStats {
    pub city_count: i64,
    pub public_plan_count: i64,
    pub total_days: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct UserProfileView {
    pub id: Uuid,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub bio: Option<String>,
    pub home_city: Option<String>,
    pub joined_at: DateTime<Utc>,
    pub relation: ProfileRelation,
    pub shared_trips: i64,
    pub stats: ProfileStats,
    pub cities: Vec<CityCount>,
    pub mutual_friends: Vec<MutualFriend>,
}

pub struct ProfileService {
    user_repo: Arc<dyn UserRepository>,
    plan_repo: Arc<dyn PlanRepository>,
    friend_repo: Arc<dyn FriendRepository>,
}

impl ProfileService {
    pub fn new(
        user_repo: Arc<dyn UserRepository>,
        plan_repo: Arc<dyn PlanRepository>,
        friend_repo: Arc<dyn FriendRepository>,
    ) -> Self {
        Self {
            user_repo,
            plan_repo,
            friend_repo,
        }
    }

    async fn relation(&self, viewer: Uuid, target: Uuid) -> Result<ProfileRelation, DomainError> {
        if viewer == target {
            return Ok(ProfileRelation::SelfUser);
        }
        match self.friend_repo.find_between(viewer, target).await? {
            Some(f) if f.status == FriendStatus::Accepted => Ok(ProfileRelation::Friend),
            _ => Ok(ProfileRelation::Stranger),
        }
    }

    fn visibilities_for(rel: &ProfileRelation) -> Vec<PlanVisibility> {
        match rel {
            ProfileRelation::SelfUser => vec![
                PlanVisibility::Private,
                PlanVisibility::Friends,
                PlanVisibility::Public,
            ],
            ProfileRelation::Friend => vec![PlanVisibility::Friends, PlanVisibility::Public],
            ProfileRelation::Stranger => vec![PlanVisibility::Public],
        }
    }

    pub async fn list_visible_plans(
        &self,
        viewer: Uuid,
        target: Uuid,
    ) -> Result<Vec<TripPlan>, DomainError> {
        let rel = self.relation(viewer, target).await?;
        self.plan_repo
            .list_by_owner_visibility(target, &Self::visibilities_for(&rel))
            .await
    }

    pub async fn get_profile(
        &self,
        viewer: Uuid,
        target: Uuid,
    ) -> Result<UserProfileView, DomainError> {
        let user = self
            .user_repo
            .find_by_id(target)
            .await?
            .ok_or_else(|| DomainError::NotFound("user not found".into()))?;

        // Single find_between call for non-self viewers; derive relation from it.
        let (rel, friendship) = if viewer == target {
            (ProfileRelation::SelfUser, None)
        } else {
            match self.friend_repo.find_between(viewer, target).await? {
                Some(f) if f.status == FriendStatus::Accepted => (ProfileRelation::Friend, Some(f)),
                other => (ProfileRelation::Stranger, other),
            }
        };

        let plans = self
            .plan_repo
            .list_by_owner_visibility(target, &Self::visibilities_for(&rel))
            .await?;

        // stats + cities
        let mut counts: std::collections::HashMap<String, i64> = std::collections::HashMap::new();
        let mut total_days = 0i64;
        let mut public_plan_count = 0i64;
        for p in &plans {
            total_days += p.day_count as i64;
            if p.visibility == PlanVisibility::Public {
                public_plan_count += 1;
            }
            for c in &p.cities {
                *counts.entry(c.clone()).or_insert(0) += 1;
            }
        }
        let mut cities: Vec<CityCount> = counts
            .into_iter()
            .map(|(name, count)| CityCount { name, count })
            .collect();
        cities.sort_by(|a, b| b.count.cmp(&a.count).then(a.name.cmp(&b.name)));
        let city_count = cities.len() as i64;

        // shared_trips + mutual friends only meaningful for non-self
        let (shared_trips, mutual_friends) = match rel {
            ProfileRelation::SelfUser => (0, vec![]),
            _ => {
                let shared = friendship.map(|x| x.shared_trips).unwrap_or(0);
                let mutual = self.friend_repo.mutual_friends(viewer, target, 6).await?;
                (shared, mutual)
            }
        };

        Ok(UserProfileView {
            id: user.id,
            display_name: user.display_name,
            avatar_url: user.avatar_url,
            bio: user.bio,
            home_city: user.home_city,
            joined_at: user.created_at,
            relation: rel,
            shared_trips,
            stats: ProfileStats {
                city_count,
                public_plan_count,
                total_days,
            },
            cities,
            mutual_friends,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use async_trait::async_trait;
    use chrono::Utc;
    use domain::friend::{FeedEvent, FriendStatus, Friendship, MutualFriend, UserSearchResult};
    use domain::pagination::{PaginatedResult, PaginationParams};
    use domain::trip_plan::{CreatePlanRequest, PlanVisibility, TripPlan, UpdatePlanRequest};
    use domain::user::User;
    use std::sync::Arc;
    use uuid::Uuid;

    use crate::ports::{FriendRepository, PlanRepository, UserRepository};

    // ── helpers ───────────────────────────────────────────────────────

    fn sample_user(id: Uuid) -> User {
        User {
            id,
            email: Some("u@example.com".into()),
            phone: None,
            password_hash: None,
            display_name: "Test User".into(),
            avatar_url: None,
            role: "user".into(),
            status: "active".into(),
            created_at: Utc::now(),
            updated_at: Utc::now(),
            bio: Some("hello".into()),
            home_city: Some("Tokyo".into()),
        }
    }

    fn sample_plan(
        owner_id: Uuid,
        vis: PlanVisibility,
        day_count: i32,
        cities: Vec<&str>,
    ) -> TripPlan {
        TripPlan {
            id: Uuid::new_v4(),
            owner_id,
            title: format!("{vis:?} plan"),
            cities: cities.into_iter().map(String::from).collect(),
            start_date: None,
            end_date: None,
            description: None,
            visibility: vis,
            cover_image_url: None,
            day_count,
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
            shared_trips: 3,
            online: false,
            last_seen_at: None,
            is_editing: false,
        }
    }

    // ── mock repos ────────────────────────────────────────────────────

    struct MockUserRepo {
        user: Option<User>,
    }

    #[async_trait]
    impl UserRepository for MockUserRepo {
        async fn create(&self, _: &str, _: &str, _: &str, _: &str) -> Result<User, DomainError> {
            unimplemented!()
        }
        async fn find_by_id(&self, _id: Uuid) -> Result<Option<User>, DomainError> {
            Ok(self.user.clone())
        }
        async fn find_by_email(&self, _: &str) -> Result<Option<User>, DomainError> {
            unimplemented!()
        }
        async fn find_by_phone(&self, _: &str) -> Result<Option<User>, DomainError> {
            unimplemented!()
        }
        async fn find_by_friend_code(&self, _: &str) -> Result<Option<User>, DomainError> {
            unimplemented!()
        }
        async fn friend_code(&self, _: Uuid) -> Result<Option<String>, DomainError> {
            unimplemented!()
        }
        async fn search(&self, _: &str, _: i64, _: i64) -> Result<Vec<User>, DomainError> {
            unimplemented!()
        }
        async fn update_profile(
            &self,
            _: Uuid,
            _: Option<&str>,
            _: Option<&str>,
            _: Option<&str>,
        ) -> Result<User, DomainError> {
            unimplemented!()
        }
    }

    /// The mock stores three plans (private/friends/public) and filters them
    /// by the `visibilities` slice passed in — this is what makes the tests
    /// meaningful rather than hardcoded.
    struct MockPlanRepo {
        plans: Vec<TripPlan>,
    }

    #[async_trait]
    impl PlanRepository for MockPlanRepo {
        async fn create(&self, _: Uuid, _: &CreatePlanRequest) -> Result<TripPlan, DomainError> {
            unimplemented!()
        }
        async fn find_by_id(&self, _: Uuid) -> Result<Option<TripPlan>, DomainError> {
            unimplemented!()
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
            _owner_id: Uuid,
            visibilities: &[PlanVisibility],
        ) -> Result<Vec<TripPlan>, DomainError> {
            Ok(self
                .plans
                .iter()
                .filter(|p| visibilities.contains(&p.visibility))
                .cloned()
                .collect())
        }

        async fn restore_plan(
            &self,
            _plan_id: Uuid,
            _snapshot: &serde_json::Value,
        ) -> Result<TripPlan, DomainError> {
            unimplemented!()
        }
    }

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
            Ok(vec![])
        }
        async fn list_feed(&self, _: Uuid, _: i64) -> Result<Vec<FeedEvent>, DomainError> {
            unimplemented!()
        }
    }

    fn build_service(
        user: User,
        plans: Vec<TripPlan>,
        friendship: Option<Friendship>,
    ) -> ProfileService {
        ProfileService::new(
            Arc::new(MockUserRepo { user: Some(user) }),
            Arc::new(MockPlanRepo { plans }),
            Arc::new(MockFriendRepo { friendship }),
        )
    }

    // ── tests ─────────────────────────────────────────────────────────

    #[tokio::test]
    async fn friend_sees_friends_and_public_only() {
        let viewer = Uuid::new_v4();
        let target = Uuid::new_v4();
        let plans = vec![
            sample_plan(target, PlanVisibility::Private, 2, vec!["Kyoto"]),
            sample_plan(target, PlanVisibility::Friends, 3, vec!["Osaka"]),
            sample_plan(target, PlanVisibility::Public, 1, vec!["Tokyo"]),
        ];
        let svc = build_service(
            sample_user(target),
            plans,
            Some(sample_friendship(viewer, target, FriendStatus::Accepted)),
        );

        let visible = svc.list_visible_plans(viewer, target).await.unwrap();
        assert_eq!(visible.len(), 2);
        assert!(
            visible
                .iter()
                .all(|p| p.visibility != PlanVisibility::Private)
        );
    }

    #[tokio::test]
    async fn stranger_sees_public_only() {
        let viewer = Uuid::new_v4();
        let target = Uuid::new_v4();
        let plans = vec![
            sample_plan(target, PlanVisibility::Private, 2, vec!["Kyoto"]),
            sample_plan(target, PlanVisibility::Friends, 3, vec!["Osaka"]),
            sample_plan(target, PlanVisibility::Public, 1, vec!["Tokyo"]),
        ];
        // No friendship → stranger
        let svc = build_service(sample_user(target), plans, None);

        let visible = svc.list_visible_plans(viewer, target).await.unwrap();
        assert_eq!(visible.len(), 1);
        assert_eq!(visible[0].visibility, PlanVisibility::Public);
    }

    #[tokio::test]
    async fn self_sees_all_and_relation_is_self() {
        let me = Uuid::new_v4();
        let plans = vec![
            sample_plan(me, PlanVisibility::Private, 2, vec!["Kyoto"]),
            sample_plan(me, PlanVisibility::Friends, 3, vec!["Osaka"]),
            sample_plan(me, PlanVisibility::Public, 1, vec!["Tokyo"]),
        ];
        let svc = build_service(sample_user(me), plans, None);

        let visible = svc.list_visible_plans(me, me).await.unwrap();
        assert_eq!(visible.len(), 3);

        let profile = svc.get_profile(me, me).await.unwrap();
        assert_eq!(profile.relation, ProfileRelation::SelfUser);
    }
}
