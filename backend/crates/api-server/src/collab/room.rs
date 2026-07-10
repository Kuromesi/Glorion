//! In-memory registry of live editing rooms.
//!
//! Each plan being edited collaboratively maps to one [`Room`]. A [`Room`]
//! tracks the users currently connected and the channel used to push
//! [`crate::collab::message::ServerMessage`]s to each of them. Connection
//! lifecycle (add/remove/broadcast) is implemented in Task 5.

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
    pub sender: tokio::sync::mpsc::UnboundedSender<String>,
}

impl Room {
    pub fn new(plan_id: Uuid) -> Self {
        Self {
            plan_id,
            users: RwLock::new(HashMap::new()),
        }
    }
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
}
