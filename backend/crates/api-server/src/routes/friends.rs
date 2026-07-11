use std::{collections::HashSet, sync::Arc};

use application::friend_service::FriendService;
use axum::{
    Json,
    extract::{Path, Query, State},
};
use domain::error::DomainError;
use domain::friend::{FeedEvent, Friendship, RespondFriendRequest, SendFriendRequest};
use serde::Deserialize;
use uuid::Uuid;

use crate::collab::room::RoomManager;
use crate::error::ApiError;
use crate::extractors::AuthUser;
use crate::response::{ApiCreated, ApiResponse};

pub struct FriendRouteState {
    pub service: Arc<FriendService>,
    /// Shared with collaborative editing. M3 uses it to enrich response presence.
    pub room_manager: Arc<RoomManager>,
}

#[derive(Deserialize)]
pub struct SearchQuery {
    q: String,
}

pub async fn list_friends(
    State(state): State<Arc<FriendRouteState>>,
    AuthUser(user_id): AuthUser,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let mut friends = state.service.list_friends(user_id).await?;
    let editing_user_ids = state.room_manager.all_online_user_ids().await;
    enrich_friend_presence(&mut friends, &editing_user_ids);
    Ok(ApiResponse(friends))
}

pub async fn list_requests(
    State(state): State<Arc<FriendRouteState>>,
    AuthUser(user_id): AuthUser,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    Ok(ApiResponse(state.service.list_requests(user_id).await?))
}

pub async fn send_request(
    State(state): State<Arc<FriendRouteState>>,
    AuthUser(user_id): AuthUser,
    Json(req): Json<SendFriendRequest>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    Ok(ApiCreated(state.service.send_request(user_id, req).await?))
}

pub async fn respond(
    State(state): State<Arc<FriendRouteState>>,
    AuthUser(user_id): AuthUser,
    Path(id): Path<Uuid>,
    Json(req): Json<RespondFriendRequest>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    Ok(ApiResponse(state.service.respond(user_id, id, req).await?))
}

pub async fn remove(
    State(state): State<Arc<FriendRouteState>>,
    AuthUser(user_id): AuthUser,
    Path(id): Path<Uuid>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    state.service.remove(user_id, id).await?;
    Ok(ApiResponse(serde_json::json!({ "deleted": true })))
}

pub async fn suggestions(
    State(state): State<Arc<FriendRouteState>>,
    AuthUser(user_id): AuthUser,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    Ok(ApiResponse(state.service.suggestions(user_id).await?))
}

pub async fn feed(
    State(state): State<Arc<FriendRouteState>>,
    AuthUser(user_id): AuthUser,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let mut events = state.service.feed(user_id).await?;
    let editing_user_ids = state.room_manager.all_online_user_ids().await;
    enrich_feed_presence(&mut events, &editing_user_ids);
    Ok(ApiResponse(events))
}

fn enrich_friend_presence(friends: &mut [Friendship], editing_user_ids: &HashSet<Uuid>) {
    for friend in friends {
        friend.is_editing = editing_user_ids.contains(&friend.friend_id);
        // A live collaborative socket is stronger evidence than a best-effort
        // last_seen write, which may have failed or not propagated yet.
        friend.online |= friend.is_editing;
    }
}

fn enrich_feed_presence(events: &mut [FeedEvent], editing_user_ids: &HashSet<Uuid>) {
    for event in events {
        event.is_editing = editing_user_ids.contains(&event.actor.id);
        event.online |= event.is_editing;
    }
}

pub async fn search_users(
    State(state): State<Arc<FriendRouteState>>,
    AuthUser(user_id): AuthUser,
    Query(query): Query<SearchQuery>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    Ok(ApiResponse(
        state.service.search_users(user_id, &query.q).await?,
    ))
}

pub async fn friend_code(
    State(state): State<Arc<FriendRouteState>>,
    AuthUser(user_id): AuthUser,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    Ok(ApiResponse(state.service.friend_code(user_id).await?))
}

#[allow(dead_code)]
fn validation(message: &str) -> ApiError {
    ApiError(DomainError::Validation(message.into()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Utc;
    use domain::friend::{FeedActor, FriendStatus};

    #[test]
    fn editing_socket_enriches_friend_presence_and_implies_online() {
        let friend_id = Uuid::new_v4();
        let mut friends = vec![Friendship {
            id: Uuid::new_v4(),
            requester_id: Uuid::new_v4(),
            addressee_id: friend_id,
            status: FriendStatus::Accepted,
            source: "search".into(),
            created_at: Utc::now(),
            updated_at: Utc::now(),
            friend_id,
            friend_display_name: "Ada".into(),
            friend_avatar_url: None,
            shared_trips: 0,
            online: false,
            last_seen_at: None,
            is_editing: false,
        }];

        enrich_friend_presence(&mut friends, &HashSet::from([friend_id]));

        assert!(friends[0].is_editing);
        assert!(friends[0].online);
    }

    #[test]
    fn feed_presence_uses_actor_identity() {
        let actor_id = Uuid::new_v4();
        let mut events = vec![FeedEvent {
            id: Uuid::new_v4(),
            event_type: "friendship_accepted".into(),
            actor: FeedActor {
                id: actor_id,
                name: "Ada".into(),
                avatar_url: None,
            },
            time: Utc::now(),
            trip: None,
            action: None,
            online: false,
            is_editing: false,
        }];

        enrich_feed_presence(&mut events, &HashSet::from([actor_id]));

        assert!(events[0].is_editing);
        assert!(events[0].online);
    }
}
