use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
pub struct MutualFriend {
    pub id: Uuid,
    pub display_name: String,
    pub avatar_url: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FriendStatus {
    Pending,
    Accepted,
    Declined,
    Blocked,
}

impl FriendStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Accepted => "accepted",
            Self::Declined => "declined",
            Self::Blocked => "blocked",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "pending" => Some(Self::Pending),
            "accepted" => Some(Self::Accepted),
            "declined" => Some(Self::Declined),
            "blocked" => Some(Self::Blocked),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Friendship {
    pub id: Uuid,
    pub requester_id: Uuid,
    pub addressee_id: Uuid,
    pub status: FriendStatus,
    pub source: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub friend_id: Uuid,
    pub friend_display_name: String,
    pub friend_avatar_url: Option<String>,
    pub shared_trips: i64,
    pub online: bool,
    pub last_seen_at: Option<DateTime<Utc>>,
    pub is_editing: bool,
}

#[derive(Debug, Deserialize)]
pub struct SendFriendRequest {
    pub email: Option<String>,
    pub phone: Option<String>,
    pub friend_code: Option<String>,
    pub user_id: Option<Uuid>,
}

#[derive(Debug, Deserialize)]
pub struct RespondFriendRequest {
    pub status: FriendStatus,
}

#[derive(Debug, Clone, Serialize)]
pub struct UserSearchResult {
    pub user_id: Uuid,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub shared_trips: i64,
    pub friendship_id: Option<Uuid>,
    pub status: Option<FriendStatus>,
    pub direction: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct FriendCode {
    pub friend_code: String,
    pub share_url: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct FeedActor {
    pub id: Uuid,
    pub name: String,
    pub avatar_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct FeedTrip {
    pub id: Uuid,
    pub title: String,
    pub meta: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct FeedAction {
    #[serde(rename = "type")]
    pub action_type: String,
    pub target_id: Uuid,
    pub plan_id: Option<Uuid>,
}

#[derive(Debug, Clone, Serialize)]
pub struct FeedEvent {
    pub id: Uuid,
    #[serde(rename = "type")]
    pub event_type: String,
    pub actor: FeedActor,
    pub time: DateTime<Utc>,
    pub trip: Option<FeedTrip>,
    pub action: Option<FeedAction>,
    pub online: bool,
    pub is_editing: bool,
}
