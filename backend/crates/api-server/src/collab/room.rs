//! In-memory registry of live editing rooms.
//!
//! Each plan being edited collaboratively maps to one [`Room`]. A [`Room`]
//! tracks the users currently connected and the channel used to push
//! [`crate::collab::message::ServerMessage`]s to each of them.

use super::message::{OnlineUser, ServerMessage};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use tokio::sync::RwLock;
use uuid::Uuid;

/// A single plan's collaborative-editing session and its connected users.
pub struct Room {
    pub plan_id: Uuid,
    pub users: RwLock<HashMap<Uuid, UserState>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConnectionTermination {
    Superseded,
    AccessRevoked,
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
    supersede: tokio::sync::watch::Sender<Option<ConnectionTermination>>,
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
    #[cfg(test)]
    async fn add_user(
        &self,
        user_id: Uuid,
        display_name: String,
        sender: tokio::sync::mpsc::Sender<String>,
    ) -> OnlineUser {
        self.register_user(user_id, display_name, sender).await.0
    }

    async fn register_user(
        &self,
        user_id: Uuid,
        display_name: String,
        sender: tokio::sync::mpsc::Sender<String>,
    ) -> (
        OnlineUser,
        tokio::sync::watch::Receiver<Option<ConnectionTermination>>,
    ) {
        let mut users = self.users.write().await;
        // Preserve a user's color when a reconnect replaces their sender.
        let color = users
            .get(&user_id)
            .map(|state| state.color.clone())
            .unwrap_or_else(|| generate_color(users.len()));
        if let Some(previous) = users.get(&user_id) {
            let _ = previous
                .supersede
                .send(Some(ConnectionTermination::Superseded));
        }
        let (supersede, superseded) = tokio::sync::watch::channel(None);
        users.insert(
            user_id,
            UserState {
                display_name: display_name.clone(),
                focus: None,
                color: color.clone(),
                sender,
                supersede,
            },
        );

        (
            OnlineUser {
                user_id,
                display_name,
                focus: None,
                color,
            },
            superseded,
        )
    }

    /// Drop a user's connection from the room. No-op if they were not present.
    #[cfg(test)]
    async fn remove_user(&self, user_id: Uuid) {
        self.users.write().await.remove(&user_id);
    }

    pub async fn is_current_connection(
        &self,
        user_id: Uuid,
        sender: &tokio::sync::mpsc::Sender<String>,
    ) -> bool {
        self.users
            .read()
            .await
            .get(&user_id)
            .is_some_and(|state| state.sender.same_channel(sender))
    }

    /// Queue a message only when `sender` still owns the user's active room
    /// entry. This linearizes the initial snapshot against access revocation:
    /// either the snapshot queues first, or eviction removes the entry first.
    pub async fn send_to_user_if_current(
        &self,
        user_id: Uuid,
        sender: &tokio::sync::mpsc::Sender<String>,
        message: &ServerMessage,
    ) -> bool {
        let Ok(json) = serde_json::to_string(message) else {
            return false;
        };
        let users = self.users.read().await;
        let Some(state) = users.get(&user_id) else {
            return false;
        };
        if !state.sender.same_channel(sender) {
            return false;
        }
        state.sender.try_send(json).is_ok()
    }

    /// Remove a user only if `sender` still identifies their active socket.
    pub async fn remove_user_if_current(
        &self,
        user_id: Uuid,
        sender: &tokio::sync::mpsc::Sender<String>,
    ) -> bool {
        let mut users = self.users.write().await;
        let is_current = users
            .get(&user_id)
            .is_some_and(|state| state.sender.same_channel(sender));
        if is_current {
            users.remove(&user_id);
        }
        is_current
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
    #[cfg(test)]
    pub async fn get_or_create(&self, plan_id: Uuid) -> Arc<Room> {
        let mut rooms = self.rooms.write().await;
        rooms
            .entry(plan_id)
            .or_insert_with(|| Arc::new(Room::new(plan_id)))
            .clone()
    }

    /// Resolve the room and register the socket atomically with respect to
    /// empty-room reclamation, preventing reconnects from joining an orphan Arc.
    pub async fn join_user(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        display_name: String,
        sender: tokio::sync::mpsc::Sender<String>,
    ) -> (
        Arc<Room>,
        tokio::sync::watch::Receiver<Option<ConnectionTermination>>,
    ) {
        let mut rooms = self.rooms.write().await;
        let room = rooms
            .entry(plan_id)
            .or_insert_with(|| Arc::new(Room::new(plan_id)))
            .clone();
        let (_, superseded) = room.register_user(user_id, display_name, sender).await;
        (room, superseded)
    }

    /// Remove this exact socket and reclaim the room under the same registry
    /// lock used by `join_user`.
    pub async fn leave_user_if_current(
        &self,
        plan_id: Uuid,
        room: &Arc<Room>,
        user_id: Uuid,
        sender: &tokio::sync::mpsc::Sender<String>,
    ) -> bool {
        let mut rooms = self.rooms.write().await;
        let Some(current_room) = rooms.get(&plan_id) else {
            return false;
        };
        if !Arc::ptr_eq(current_room, room) {
            return false;
        }

        let removed = room.remove_user_if_current(user_id, sender).await;
        if removed && room.is_empty().await {
            rooms.remove(&plan_id);
        }
        removed
    }

    /// Revoke a user's live access to a plan. The watch signal terminates the
    /// active socket, and the remaining users receive the updated roster.
    pub async fn evict_user(&self, plan_id: Uuid, user_id: Uuid) -> bool {
        let mut rooms = self.rooms.write().await;
        let Some(room) = rooms.get(&plan_id).cloned() else {
            return false;
        };
        let removed = room.users.write().await.remove(&user_id);
        let Some(removed) = removed else {
            return false;
        };
        let _ = removed
            .supersede
            .send(Some(ConnectionTermination::AccessRevoked));
        let left = ServerMessage::UserLeft {
            user_id,
            display_name: removed.display_name,
            users_online: room.get_online_users().await,
        };
        room.broadcast(&left, None).await;
        if room.is_empty().await {
            rooms.remove(&plan_id);
        }
        true
    }

    /// Snapshot every user currently editing at least one plan.
    ///
    /// Clone the room handles while holding the registry lock, then release it
    /// before awaiting individual room locks. This keeps a large presence scan
    /// from blocking joins, leaves, or room reclamation for its full duration.
    pub async fn all_online_user_ids(&self) -> HashSet<Uuid> {
        let rooms: Vec<Arc<Room>> = self.rooms.read().await.values().cloned().collect();
        let mut users = HashSet::new();
        for room in rooms {
            users.extend(room.users.read().await.keys().copied());
        }
        users
    }

    /// Drop the room for `plan_id` from the registry if it has no connected users.
    /// Called on the departure path so empty rooms don't accumulate unbounded. The
    /// emptiness check runs while holding the registry write lock, so it can't race
    /// a concurrent `get_or_create` inserting into the same slot. Any still-held
    /// `Arc<Room>` (e.g. the departing connection's) keeps working until dropped.
    #[cfg(test)]
    pub async fn remove_if_empty(&self, plan_id: Uuid) {
        let mut rooms = self.rooms.write().await;
        if let Some(room) = rooms.get(&plan_id)
            && room.is_empty().await
        {
            rooms.remove(&plan_id);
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
    async fn stale_disconnect_does_not_remove_a_reconnected_user() {
        let room = Room::new(Uuid::new_v4());
        let user_id = Uuid::new_v4();
        let (old_tx, _old_rx) = tokio::sync::mpsc::channel(16);
        let old_connection = old_tx.clone();
        let (_, mut old_superseded) = room.register_user(user_id, "Ada".into(), old_tx).await;

        let (new_tx, _new_rx) = tokio::sync::mpsc::channel(16);
        let new_connection = new_tx.clone();
        room.register_user(user_id, "Ada".into(), new_tx).await;

        old_superseded
            .changed()
            .await
            .expect("old socket is cancelled");
        assert_eq!(
            *old_superseded.borrow(),
            Some(ConnectionTermination::Superseded)
        );
        assert!(!room.remove_user_if_current(user_id, &old_connection).await);
        assert!(room.is_current_connection(user_id, &new_connection).await);
        assert!(room.remove_user_if_current(user_id, &new_connection).await);
        assert!(room.get_online_users().await.is_empty());
    }

    #[tokio::test]
    async fn manager_join_and_leave_keep_registry_in_sync() {
        let manager = RoomManager::new();
        let plan_id = Uuid::new_v4();
        let user_id = Uuid::new_v4();
        let (tx, _rx) = tokio::sync::mpsc::channel(16);
        let connection = tx.clone();

        let (room, _superseded) = manager.join_user(plan_id, user_id, "Ada".into(), tx).await;
        assert_eq!(manager.room_count().await, 1);
        assert!(
            manager
                .leave_user_if_current(plan_id, &room, user_id, &connection)
                .await
        );
        assert_eq!(manager.room_count().await, 0);
    }

    #[tokio::test]
    async fn all_online_user_ids_deduplicates_users_across_rooms() {
        let manager = RoomManager::new();
        let repeated_user = Uuid::new_v4();
        let other_user = Uuid::new_v4();
        let (first_tx, _first_rx) = tokio::sync::mpsc::channel(16);
        let (second_tx, _second_rx) = tokio::sync::mpsc::channel(16);
        let (third_tx, _third_rx) = tokio::sync::mpsc::channel(16);

        manager
            .join_user(Uuid::new_v4(), repeated_user, "Ada".into(), first_tx)
            .await;
        manager
            .join_user(Uuid::new_v4(), repeated_user, "Ada".into(), second_tx)
            .await;
        manager
            .join_user(Uuid::new_v4(), other_user, "Lin".into(), third_tx)
            .await;

        let online = manager.all_online_user_ids().await;
        assert_eq!(online.len(), 2);
        assert!(online.contains(&repeated_user));
        assert!(online.contains(&other_user));
    }

    #[tokio::test]
    async fn all_online_user_ids_reflects_leave_and_evict() {
        let manager = RoomManager::new();
        let plan_id = Uuid::new_v4();
        let leaving_user = Uuid::new_v4();
        let evicted_user = Uuid::new_v4();
        let (leaving_tx, _leaving_rx) = tokio::sync::mpsc::channel(16);
        let leaving_connection = leaving_tx.clone();
        let (room, _superseded) = manager
            .join_user(plan_id, leaving_user, "Ada".into(), leaving_tx)
            .await;
        let (evicted_tx, _evicted_rx) = tokio::sync::mpsc::channel(16);
        manager
            .join_user(plan_id, evicted_user, "Lin".into(), evicted_tx)
            .await;

        assert!(
            manager
                .leave_user_if_current(plan_id, &room, leaving_user, &leaving_connection)
                .await
        );
        assert!(manager.evict_user(plan_id, evicted_user).await);

        assert!(manager.all_online_user_ids().await.is_empty());
    }

    #[tokio::test]
    async fn evict_user_cancels_socket_and_broadcasts_roster() {
        let manager = RoomManager::new();
        let plan_id = Uuid::new_v4();
        let kept_user = Uuid::new_v4();
        let evicted_user = Uuid::new_v4();
        let (kept_tx, mut kept_rx) = tokio::sync::mpsc::channel(16);
        manager
            .join_user(plan_id, kept_user, "One".into(), kept_tx)
            .await;
        let (evicted_tx, _evicted_rx) = tokio::sync::mpsc::channel(16);
        let (_, mut evicted) = manager
            .join_user(plan_id, evicted_user, "Two".into(), evicted_tx)
            .await;

        assert!(manager.evict_user(plan_id, evicted_user).await);
        evicted
            .changed()
            .await
            .expect("evicted socket is cancelled");
        assert_eq!(
            *evicted.borrow(),
            Some(ConnectionTermination::AccessRevoked)
        );
        let message = kept_rx
            .recv()
            .await
            .expect("remaining user gets roster update");
        let message: serde_json::Value = serde_json::from_str(&message).unwrap();
        assert_eq!(message["type"], "user_left");
        assert_eq!(message["user_id"], evicted_user.to_string());
        assert_eq!(message["users_online"].as_array().unwrap().len(), 1);
        assert_eq!(message["users_online"][0]["user_id"], kept_user.to_string());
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
        room.update_focus(Uuid::new_v4(), Some(Uuid::new_v4()))
            .await;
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
