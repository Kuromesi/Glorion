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

#[derive(Debug, PartialEq, Eq)]
enum SearchQueryKind {
    Email(String),
    Phone(String),
    DisplayName(String),
}

fn normalize_friend_code(code: &str) -> Result<String, DomainError> {
    const ALPHABET: &str = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    let normalized = code.trim().to_uppercase();
    if normalized.len() == 8
        && normalized
            .chars()
            .all(|character| ALPHABET.contains(character))
    {
        Ok(normalized)
    } else {
        Err(DomainError::Validation(
            "invalid or expired friend invite".into(),
        ))
    }
}

fn classify_search_query(term: &str) -> Result<SearchQueryKind, DomainError> {
    let term = term.trim();
    if term.chars().count() > 128 {
        return Err(DomainError::Validation("search query is too long".into()));
    }
    if term.contains('@') {
        let normalized = term.to_lowercase();
        let mut parts = normalized.split('@');
        if parts.next().is_some_and(|part| !part.is_empty())
            && parts
                .next()
                .is_some_and(|part| part.contains('.') && !part.starts_with('.'))
            && parts.next().is_none()
        {
            return Ok(SearchQueryKind::Email(normalized));
        }
        return Err(DomainError::Validation(
            "enter a complete email address".into(),
        ));
    }
    if term
        .chars()
        .all(|character| character.is_ascii_digit() || "+- ()".contains(character))
    {
        let digits: String = term.chars().filter(char::is_ascii_digit).collect();
        if (7..=15).contains(&digits.len()) {
            return Ok(SearchQueryKind::Phone(digits));
        }
        return Err(DomainError::Validation(
            "enter a complete phone number".into(),
        ));
    }
    if term.chars().count() < 3 {
        return Err(DomainError::Validation(
            "display name search requires at least 3 characters".into(),
        ));
    }
    Ok(SearchQueryKind::DisplayName(term.to_string()))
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
            let code = normalize_friend_code(&code)?;
            (
                self.user_repo.find_by_friend_code(&code).await?,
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
        let users: Vec<User> = match classify_search_query(term)? {
            SearchQueryKind::Email(email) => self
                .user_repo
                .find_by_email(&email)
                .await?
                .into_iter()
                .collect(),
            SearchQueryKind::Phone(phone) => self
                .user_repo
                .find_by_phone(&phone)
                .await?
                .into_iter()
                .collect(),
            SearchQueryKind::DisplayName(name) => {
                return self.friend_repo.search_users(user_id, &name, 20).await;
            }
        };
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
        Ok(self.build_friend_code(code))
    }

    pub async fn rotate_friend_code(&self, user_id: Uuid) -> Result<FriendCode, DomainError> {
        let code = self
            .user_repo
            .rotate_friend_code(user_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("user not found".into()))?;
        Ok(self.build_friend_code(code))
    }

    fn build_friend_code(&self, code: String) -> FriendCode {
        FriendCode {
            share_url: format!("{}/friends#code={code}", self.frontend_url),
            friend_code: code,
        }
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
            bio: None,
            home_city: None,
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
        async fn rotate_friend_code(&self, _: Uuid) -> Result<Option<String>, DomainError> {
            Ok(Some("JKLMNPQR".into()))
        }
        async fn search(&self, _: &str, _: i64, _: i64) -> Result<Vec<User>, DomainError> {
            Ok(vec![self.0.clone()])
        }
        async fn update_profile(
            &self,
            _: Uuid,
            _: Option<&str>,
            _: Option<&str>,
            _: Option<&str>,
        ) -> Result<User, DomainError> {
            Ok(self.0.clone())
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
            "https://glorion.test/friends#code=ABCDEFGH"
        );
    }

    #[tokio::test]
    async fn rotating_friend_code_invalidates_the_shared_value() {
        let (service, _) = service(user(Uuid::new_v4()));
        let value = service.rotate_friend_code(Uuid::new_v4()).await.unwrap();
        assert_eq!(value.friend_code, "JKLMNPQR");
        assert_eq!(
            value.share_url,
            "https://glorion.test/friends#code=JKLMNPQR"
        );
    }

    #[test]
    fn search_query_requires_full_contact_or_three_character_name() {
        assert!(matches!(
            classify_search_query("小林"),
            Err(DomainError::Validation(_))
        ));
        assert!(matches!(
            classify_search_query("%%"),
            Err(DomainError::Validation(_))
        ));
        assert_eq!(
            classify_search_query(" Friend@Example.COM ").unwrap(),
            SearchQueryKind::Email("friend@example.com".into())
        );
        assert_eq!(
            classify_search_query("+86 138-0013-8000").unwrap(),
            SearchQueryKind::Phone("8613800138000".into())
        );
        assert_eq!(
            classify_search_query("小林同学").unwrap(),
            SearchQueryKind::DisplayName("小林同学".into())
        );
    }

    #[test]
    fn friend_code_format_rejects_ambiguous_and_malformed_values() {
        for value in ["", "ABC", "ABCD-2345", "OOOOOOOO", "%%%%%%%%"] {
            assert!(matches!(
                normalize_friend_code(value),
                Err(DomainError::Validation(_))
            ));
        }
        assert_eq!(normalize_friend_code(" abcd2345 ").unwrap(), "ABCD2345");
    }
}
