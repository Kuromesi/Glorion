use std::sync::Arc;

use domain::{
    error::DomainError,
    friend::{
        FeedEvent, FriendCode, FriendStatus, Friendship, RespondFriendRequest, SendFriendRequest,
        UserSearchResult,
    },
    user::User,
};
use uuid::Uuid;

use crate::ports::{FriendRepository, UserRepository};

pub struct FriendService {
    friend_repo: Arc<dyn FriendRepository>,
    user_repo: Arc<dyn UserRepository>,
    frontend_url: String,
}

impl FriendService {
    pub fn new(
        friend_repo: Arc<dyn FriendRepository>,
        user_repo: Arc<dyn UserRepository>,
        frontend_url: String,
    ) -> Self {
        let frontend_url = frontend_url
            .split(',')
            .next()
            .unwrap_or_default()
            .trim()
            .trim_end_matches('/')
            .to_string();
        Self {
            friend_repo,
            user_repo,
            frontend_url,
        }
    }

    pub async fn send_request(
        &self,
        requester_id: Uuid,
        req: SendFriendRequest,
    ) -> Result<Friendship, DomainError> {
        let (target, source) = self.resolve_target(req).await?;
        if target.id == requester_id {
            return Err(DomainError::Validation(
                "cannot add yourself as a friend".into(),
            ));
        }
        self.friend_repo
            .send_request(requester_id, target.id, source)
            .await
    }

    async fn resolve_target(
        &self,
        req: SendFriendRequest,
    ) -> Result<(User, &'static str), DomainError> {
        let populated = [
            req.email.as_ref().is_some_and(|v| !v.trim().is_empty()),
            req.phone.as_ref().is_some_and(|v| !v.trim().is_empty()),
            req.friend_code
                .as_ref()
                .is_some_and(|v| !v.trim().is_empty()),
            req.user_id.is_some(),
        ]
        .into_iter()
        .filter(|value| *value)
        .count();
        if populated != 1 {
            return Err(DomainError::Validation(
                "provide exactly one of email, phone, friend_code, or user_id".into(),
            ));
        }

        let (user, source) = if let Some(email) = req.email {
            (
                self.user_repo
                    .find_by_email(&email.trim().to_lowercase())
                    .await?,
                "email",
            )
        } else if let Some(phone) = req.phone {
            (self.user_repo.find_by_phone(phone.trim()).await?, "phone")
        } else if let Some(code) = req.friend_code {
            (
                self.user_repo
                    .find_by_friend_code(&code.trim().to_uppercase())
                    .await?,
                "friend_code",
            )
        } else {
            (
                self.user_repo
                    .find_by_id(req.user_id.expect("validated user_id"))
                    .await?,
                "user_id",
            )
        };
        user.map(|user| (user, source))
            .ok_or_else(|| DomainError::NotFound("user not found".into()))
    }

    pub async fn respond(
        &self,
        user_id: Uuid,
        id: Uuid,
        req: RespondFriendRequest,
    ) -> Result<Friendship, DomainError> {
        if !matches!(req.status, FriendStatus::Accepted | FriendStatus::Declined) {
            return Err(DomainError::Validation(
                "status must be accepted or declined".into(),
            ));
        }
        self.friend_repo
            .respond(id, user_id, req.status)
            .await?
            .ok_or_else(|| DomainError::Forbidden("request is not pending or is not yours".into()))
    }

    pub async fn remove(&self, user_id: Uuid, id: Uuid) -> Result<(), DomainError> {
        if self.friend_repo.delete(id, user_id).await? {
            Ok(())
        } else {
            Err(DomainError::NotFound("friendship not found".into()))
        }
    }

    pub async fn list_friends(&self, user_id: Uuid) -> Result<Vec<Friendship>, DomainError> {
        self.friend_repo.list_accepted(user_id).await
    }

    pub async fn list_requests(&self, user_id: Uuid) -> Result<Vec<Friendship>, DomainError> {
        self.friend_repo.list_incoming(user_id).await
    }

    pub async fn list_outgoing(&self, user_id: Uuid) -> Result<Vec<Friendship>, DomainError> {
        self.friend_repo.list_outgoing(user_id).await
    }

    pub async fn suggestions(&self, user_id: Uuid) -> Result<Vec<UserSearchResult>, DomainError> {
        self.friend_repo.list_suggestions(user_id, 20).await
    }

    pub async fn search_users(
        &self,
        user_id: Uuid,
        term: &str,
    ) -> Result<Vec<UserSearchResult>, DomainError> {
        let term = term.trim();
        if term.chars().count() < 2 {
            return Err(DomainError::Validation(
                "search query must contain at least 2 characters".into(),
            ));
        }
        let users = self.user_repo.search(term, 20, 0).await?;
        let mut results = Vec::with_capacity(users.len());
        for candidate in users
            .into_iter()
            .filter(|candidate| candidate.id != user_id)
        {
            let relation = self.friend_repo.find_between(user_id, candidate.id).await?;
            let shared_trips = self
                .friend_repo
                .shared_trip_count(user_id, candidate.id)
                .await?;
            let (friendship_id, status, direction) = relation.map_or((None, None, None), |item| {
                let direction = if item.requester_id == user_id {
                    "outgoing"
                } else {
                    "incoming"
                };
                (
                    Some(item.id),
                    Some(item.status),
                    Some(direction.to_string()),
                )
            });
            results.push(UserSearchResult {
                user_id: candidate.id,
                display_name: candidate.display_name,
                avatar_url: candidate.avatar_url,
                shared_trips,
                friendship_id,
                status,
                direction,
            });
        }
        Ok(results)
    }

    pub async fn friend_code(&self, user_id: Uuid) -> Result<FriendCode, DomainError> {
        let code = self
            .user_repo
            .friend_code(user_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("user not found".into()))?;
        Ok(FriendCode {
            share_url: format!("{}/friends?code={code}", self.frontend_url),
            friend_code: code,
        })
    }

    pub async fn feed(&self, user_id: Uuid) -> Result<Vec<FeedEvent>, DomainError> {
        self.friend_repo.list_feed(user_id, 30).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use async_trait::async_trait;
    use chrono::Utc;
    use domain::friend::FeedEvent;
    use domain::user::{ROLE_USER, STATUS_ACTIVE};
    use std::sync::Mutex;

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
        }
    }

    struct Users(User);
    #[async_trait]
    impl UserRepository for Users {
        async fn create(&self, _: &str, _: &str, _: &str, _: &str) -> Result<User, DomainError> {
            Ok(self.0.clone())
        }
        async fn find_by_id(&self, _: Uuid) -> Result<Option<User>, DomainError> {
            Ok(Some(self.0.clone()))
        }
        async fn find_by_email(&self, _: &str) -> Result<Option<User>, DomainError> {
            Ok(Some(self.0.clone()))
        }
        async fn find_by_phone(&self, _: &str) -> Result<Option<User>, DomainError> {
            Ok(Some(self.0.clone()))
        }
        async fn find_by_friend_code(&self, _: &str) -> Result<Option<User>, DomainError> {
            Ok(Some(self.0.clone()))
        }
        async fn friend_code(&self, _: Uuid) -> Result<Option<String>, DomainError> {
            Ok(Some("ABCDEFGH".into()))
        }
        async fn search(&self, _: &str, _: i64, _: i64) -> Result<Vec<User>, DomainError> {
            Ok(vec![self.0.clone()])
        }
    }

    struct Friends {
        sent: Mutex<Option<(Uuid, Uuid, String)>>,
    }
    #[async_trait]
    impl FriendRepository for Friends {
        async fn send_request(
            &self,
            from: Uuid,
            to: Uuid,
            source: &str,
        ) -> Result<Friendship, DomainError> {
            *self.sent.lock().unwrap() = Some((from, to, source.into()));
            Err(DomainError::Conflict("sent".into()))
        }
        async fn find_by_id(&self, _: Uuid, _: Uuid) -> Result<Option<Friendship>, DomainError> {
            Ok(None)
        }
        async fn find_between(&self, _: Uuid, _: Uuid) -> Result<Option<Friendship>, DomainError> {
            Ok(None)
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
        async fn list_feed(&self, _: Uuid, _: i64) -> Result<Vec<FeedEvent>, DomainError> {
            Ok(vec![])
        }
    }

    fn service(target: User) -> (FriendService, Arc<Friends>) {
        let friends = Arc::new(Friends {
            sent: Mutex::new(None),
        });
        (
            FriendService::new(
                friends.clone(),
                Arc::new(Users(target)),
                "https://glorion.test/".into(),
            ),
            friends,
        )
    }

    #[tokio::test]
    async fn send_requires_exactly_one_identifier() {
        let (service, _) = service(user(Uuid::new_v4()));
        let error = service
            .send_request(
                Uuid::new_v4(),
                SendFriendRequest {
                    email: Some("a@b.com".into()),
                    phone: None,
                    friend_code: Some("ABCDEFGH".into()),
                    user_id: None,
                },
            )
            .await
            .unwrap_err();
        assert!(matches!(error, DomainError::Validation(_)));
    }

    #[tokio::test]
    async fn send_rejects_self() {
        let id = Uuid::new_v4();
        let (service, _) = service(user(id));
        let error = service
            .send_request(
                id,
                SendFriendRequest {
                    email: None,
                    phone: None,
                    friend_code: None,
                    user_id: Some(id),
                },
            )
            .await
            .unwrap_err();
        assert!(matches!(error, DomainError::Validation(_)));
    }

    #[tokio::test]
    async fn friend_code_builds_share_url() {
        let target = user(Uuid::new_v4());
        let friends = Arc::new(Friends {
            sent: Mutex::new(None),
        });
        let service = FriendService::new(
            friends,
            Arc::new(Users(target)),
            "https://glorion.test/, https://preview.glorion.test".into(),
        );
        let value = service.friend_code(Uuid::new_v4()).await.unwrap();
        assert_eq!(value.friend_code, "ABCDEFGH");
        assert_eq!(
            value.share_url,
            "https://glorion.test/friends?code=ABCDEFGH"
        );
    }
}
