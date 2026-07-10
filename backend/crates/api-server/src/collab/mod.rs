//! Real-time collaborative editing over WebSocket.
//!
//! This module holds the wire protocol ([`message`]) and the live-room registry
//! ([`room`]). The socket handler below is a stub: the upgrade succeeds but no
//! frames are processed yet. Connection handling, auth, and broadcast land in
//! Task 5.

pub mod message;
pub mod room;

use axum::{
    extract::{Path, State, WebSocketUpgrade},
    response::IntoResponse,
};
use std::sync::Arc;
use uuid::Uuid;

/// Shared state injected into the WebSocket handler.
///
/// Service dependencies (plan/point/connection services for applying ops) are
/// added in later tasks; for now it only owns the room registry.
pub struct CollabState {
    pub room_manager: Arc<room::RoomManager>,
}

/// Upgrade an HTTP request on `/plans/{plan_id}/collab` to a WebSocket.
pub async fn ws_handler(
    Path(plan_id): Path<Uuid>,
    ws: WebSocketUpgrade,
    State(state): State<Arc<CollabState>>,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_socket(socket, plan_id, state))
}

async fn handle_socket(
    _socket: axum::extract::ws::WebSocket,
    _plan_id: Uuid,
    _state: Arc<CollabState>,
) {
    // TODO(Task 5): authenticate, join room, pump frames, broadcast.
}
