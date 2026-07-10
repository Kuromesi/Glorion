//! In-memory registry of live editing rooms.
//!
//! Each plan being edited collaboratively maps to one [`Room`]. A [`Room`]
//! tracks the users currently connected and the channel used to push
//! [`crate::collab::message::ServerMessage`]s to each of them.

use super::message::{OnlineUser, ServerMessage};
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::RwLock;
use uuid::Uuid;

/// A single plan's collaborative-editing session and its connected users.
pub struct Room {
    pub plan_id: Uuid,
    pub users: RwLock<HashMap<Uuid, UserState>>,
}

/// Per-connection state for one user inside a [`Room`].
pub struct UserState {
    pub display_name: String,
    pub focus: Option<Uuid>,
    pub color: String,
    /// Serialized `ServerMessage`s are pushed here to reach this user's socket.
    /// Bounded so a slow consumer can't make messages pile up without limit; when
    /// the buffer is full the sender drops the message rather than block or grow.
    pub sender: tokio::sync::mpsc::Sender<String>,
}

impl Room {
    pub fn new(plan_id: Uuid) -> Self {
        Self {
            plan_id,
            users: RwLock::new(HashMap::new()),
        }
    }

    /// Register a user's connection, assigning a presence color, and return the
    /// public [`OnlineUser`] view of them (for inclusion in the online roster).
    pub async fn add_user(
        &self,
        user_id: Uuid,
        display_name: String,
        sender: tokio::sync::mpsc::Sender<String>,
    ) -> OnlineUser {
        let mut users = self.users.write().await;
        let color = generate_color(users.len());
        users.insert(
            user_id,
            UserState {
                display_name: display_name.clone(),
                focus: None,
                color: color.clone(),
                sender,
            },
        );

        OnlineUser {
            user_id,
            display_name,
            focus: None,
            color,
        }
    }

    /// Drop a user's connection from the room. No-op if they were not present.
    pub async fn remove_user(&self, user_id: Uuid) {
        self.users.write().await.remove(&user_id);
    }

    /// Update a connected user's focus (the resource they are currently editing).
    /// No-op if the user is not present in the room.
    pub async fn update_focus(&self, user_id: Uuid, focus: Option<Uuid>) {
        if let Some(user) = self.users.write().await.get_mut(&user_id) {
            user.focus = focus;
        }
    }

    /// Snapshot of everyone currently connected, for the `users_online` roster.
    pub async fn get_online_users(&self) -> Vec<OnlineUser> {
        self.users
            .read()
            .await
            .iter()
            .map(|(id, state)| OnlineUser {
                user_id: *id,
                display_name: state.display_name.clone(),
                focus: state.focus,
                color: state.color.clone(),
            })
            .collect()
    }

    /// Serialize `message` once and push it to every connected user, optionally
    /// skipping `exclude` (e.g. the user who triggered the event). Uses a
    /// non-blocking `try_send`: a closed channel (disconnect path removes that
    /// user) or a full one (slow consumer) drops the message instead of blocking
    /// the broadcast or letting the queue grow without bound.
    pub async fn broadcast(&self, message: &ServerMessage, exclude: Option<Uuid>) {
        let msg_json = match serde_json::to_string(message) {
            Ok(json) => json,
            Err(err) => {
                tracing::error!(%err, "failed to serialize ServerMessage for broadcast");
                return;
            }
        };
        let users = self.users.read().await;
        for (user_id, state) in users.iter() {
            if exclude == Some(*user_id) {
                continue;
            }
            let _ = state.sender.try_send(msg_json.clone());
        }
    }

    /// True when no users are connected. Used by [`RoomManager`] to reclaim an
    /// empty room after the last participant departs.
    pub async fn is_empty(&self) -> bool {
        self.users.read().await.is_empty()
    }
}

/// Deterministically pick a presence color for the nth user in a room, cycling
/// through a fixed palette so colors stay stable and readable.
fn generate_color(index: usize) -> String {
    const COLORS: &[&str] = &["#FF6B6B", "#4ECDC4", "#45B7D1", "#FFA07A", "#98D8C8"];
    COLORS[index % COLORS.len()].to_string()
}

/// Owns the set of active [`Room`]s, keyed by plan id.
pub struct RoomManager {
    rooms: RwLock<HashMap<Uuid, Arc<Room>>>,
}

impl RoomManager {
    pub fn new() -> Self {
        Self {
            rooms: RwLock::new(HashMap::new()),
        }
    }

    /// Return the existing room for `plan_id`, creating an empty one if none exists.
    pub async fn get_or_create(&self, plan_id: Uuid) -> Arc<Room> {
        let mut rooms = self.rooms.write().await;
        rooms
            .entry(plan_id)
            .or_insert_with(|| Arc::new(Room::new(plan_id)))
            .clone()
    }

    /// Drop the room for `plan_id` from the registry if it has no connected users.
    /// Called on the departure path so empty rooms don't accumulate unbounded. The
    /// emptiness check runs while holding the registry write lock, so it can't race
    /// a concurrent `get_or_create` inserting into the same slot. Any still-held
    /// `Arc<Room>` (e.g. the departing connection's) keeps working until dropped.
    pub async fn remove_if_empty(&self, plan_id: Uuid) {
        let mut rooms = self.rooms.write().await;
        if let Some(room) = rooms.get(&plan_id) {
            if room.is_empty().await {
                rooms.remove(&plan_id);
            }
        }
    }

    /// Number of live rooms in the registry. Test/observability helper.
    #[cfg(test)]
    pub async fn room_count(&self) -> usize {
        self.rooms.read().await.len()
    }
}

impl Default for RoomManager {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn get_or_create_returns_same_room_for_same_plan() {
        let manager = RoomManager::new();
        let plan_id = Uuid::new_v4();

        let a = manager.get_or_create(plan_id).await;
        let b = manager.get_or_create(plan_id).await;

        assert!(Arc::ptr_eq(&a, &b), "same plan_id should reuse one Room");
        assert_eq!(a.plan_id, plan_id);
    }

    #[tokio::test]
    async fn get_or_create_isolates_distinct_plans() {
        let manager = RoomManager::new();

        let a = manager.get_or_create(Uuid::new_v4()).await;
        let b = manager.get_or_create(Uuid::new_v4()).await;

        assert!(!Arc::ptr_eq(&a, &b), "distinct plans must not share a Room");
    }

    #[tokio::test]
    async fn new_room_starts_empty() {
        let room = Room::new(Uuid::new_v4());
        assert!(room.users.read().await.is_empty());
    }

    #[tokio::test]
    async fn add_user_registers_and_returns_online_view() {
        let room = Room::new(Uuid::new_v4());
        let user_id = Uuid::new_v4();
        let (tx, _rx) = tokio::sync::mpsc::channel(16);

        let online = room.add_user(user_id, "Ada".into(), tx).await;

        assert_eq!(online.user_id, user_id);
        assert_eq!(online.display_name, "Ada");
        assert!(online.focus.is_none());
        assert_eq!(online.color, "#FF6B6B", "first user gets the first color");
        assert_eq!(room.get_online_users().await.len(), 1);
    }

    #[tokio::test]
    async fn add_user_assigns_distinct_colors_by_join_order() {
        let room = Room::new(Uuid::new_v4());
        let (tx1, _r1) = tokio::sync::mpsc::channel(16);
        let (tx2, _r2) = tokio::sync::mpsc::channel(16);

        let first = room.add_user(Uuid::new_v4(), "One".into(), tx1).await;
        let second = room.add_user(Uuid::new_v4(), "Two".into(), tx2).await;

        assert_eq!(first.color, "#FF6B6B");
        assert_eq!(second.color, "#4ECDC4");
    }

    #[tokio::test]
    async fn remove_user_drops_from_roster() {
        let room = Room::new(Uuid::new_v4());
        let user_id = Uuid::new_v4();
        let (tx, _rx) = tokio::sync::mpsc::channel(16);

        room.add_user(user_id, "Ada".into(), tx).await;
        room.remove_user(user_id).await;

        assert!(room.get_online_users().await.is_empty());
    }

    #[tokio::test]
    async fn remove_absent_user_is_noop() {
        let room = Room::new(Uuid::new_v4());
        // Removing someone who never joined must not panic.
        room.remove_user(Uuid::new_v4()).await;
        assert!(room.get_online_users().await.is_empty());
    }

    #[tokio::test]
    async fn update_focus_sets_users_focus() {
        let room = Room::new(Uuid::new_v4());
        let user_id = Uuid::new_v4();
        let (tx, _rx) = tokio::sync::mpsc::channel(16);
        room.add_user(user_id, "Ada".into(), tx).await;

        let target = Uuid::new_v4();
        room.update_focus(user_id, Some(target)).await;

        let online = room.get_online_users().await;
        assert_eq!(online[0].focus, Some(target));
    }

    #[tokio::test]
    async fn update_focus_can_clear_focus() {
        let room = Room::new(Uuid::new_v4());
        let user_id = Uuid::new_v4();
        let (tx, _rx) = tokio::sync::mpsc::channel(16);
        room.add_user(user_id, "Ada".into(), tx).await;

        room.update_focus(user_id, Some(Uuid::new_v4())).await;
        room.update_focus(user_id, None).await;

        let online = room.get_online_users().await;
        assert!(online[0].focus.is_none());
    }

    #[tokio::test]
    async fn update_focus_for_absent_user_is_noop() {
        let room = Room::new(Uuid::new_v4());
        // Updating focus for someone who never joined must not panic and must
        // not create a phantom roster entry.
        room.update_focus(Uuid::new_v4(), Some(Uuid::new_v4())).await;
        assert!(room.get_online_users().await.is_empty());
    }

    #[tokio::test]
    async fn broadcast_delivers_to_all_users() {
        let room = Room::new(Uuid::new_v4());
        let (tx1, mut rx1) = tokio::sync::mpsc::channel(16);
        let (tx2, mut rx2) = tokio::sync::mpsc::channel(16);
        let u1 = Uuid::new_v4();
        let u2 = Uuid::new_v4();
        room.add_user(u1, "One".into(), tx1).await;
        room.add_user(u2, "Two".into(), tx2).await;

        let msg = ServerMessage::Presence {
            user_id: u1,
            display_name: "One".into(),
            focus: None,
        };
        room.broadcast(&msg, None).await;

        let expected = serde_json::to_string(&msg).unwrap();
        assert_eq!(rx1.recv().await.unwrap(), expected);
        assert_eq!(rx2.recv().await.unwrap(), expected);
    }

    #[tokio::test]
    async fn broadcast_skips_excluded_user() {
        let room = Room::new(Uuid::new_v4());
        let (tx1, mut rx1) = tokio::sync::mpsc::channel(16);
        let (tx2, mut rx2) = tokio::sync::mpsc::channel(16);
        let u1 = Uuid::new_v4();
        let u2 = Uuid::new_v4();
        room.add_user(u1, "One".into(), tx1).await;
        room.add_user(u2, "Two".into(), tx2).await;

        let msg = ServerMessage::UserJoined {
            user_id: u1,
            display_name: "One".into(),
            users_online: room.get_online_users().await,
        };
        room.broadcast(&msg, Some(u1)).await;

        // u2 receives it; u1 was excluded and its channel stays empty.
        assert!(rx2.recv().await.is_some());
        drop(room); // close senders so the excluded receiver terminates
        assert!(rx1.recv().await.is_none());
    }

    #[tokio::test]
    async fn broadcast_drops_when_channel_full_without_blocking() {
        // A bounded channel that is never drained models a slow client. The
        // broadcast must not block or grow the queue past its bound.
        let room = Room::new(Uuid::new_v4());
        let (tx, _rx) = tokio::sync::mpsc::channel(1);
        let user_id = Uuid::new_v4();
        room.add_user(user_id, "Slow".into(), tx).await;

        let msg = ServerMessage::Presence {
            user_id,
            display_name: "Slow".into(),
            focus: None,
        };
        // Far more sends than the buffer holds; excess is dropped, none block.
        for _ in 0..100 {
            room.broadcast(&msg, None).await;
        }
    }

    #[tokio::test]
    async fn remove_if_empty_reclaims_room_after_last_user_leaves() {
        let manager = RoomManager::new();
        let plan_id = Uuid::new_v4();
        let user_id = Uuid::new_v4();
        let (tx, _rx) = tokio::sync::mpsc::channel(16);

        let room = manager.get_or_create(plan_id).await;
        room.add_user(user_id, "Ada".into(), tx).await;
        assert_eq!(manager.room_count().await, 1);

        // Still populated: nothing is reclaimed.
        manager.remove_if_empty(plan_id).await;
        assert_eq!(manager.room_count().await, 1);

        // Last user leaves, then the empty room is dropped from the registry.
        room.remove_user(user_id).await;
        manager.remove_if_empty(plan_id).await;
        assert_eq!(manager.room_count().await, 0);
    }

    #[tokio::test]
    async fn remove_if_empty_is_noop_for_unknown_plan() {
        let manager = RoomManager::new();
        manager.remove_if_empty(Uuid::new_v4()).await;
        assert_eq!(manager.room_count().await, 0);
    }
}
