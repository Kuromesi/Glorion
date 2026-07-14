//! Real-time collaborative editing over WebSocket.
//!
//! This module holds the wire protocol ([`message`]) and the live-room registry
//! ([`room`]). [`handle_socket`] drives one connection: it joins the plan's
//! [`room::Room`], sends the joining client an `init` snapshot, broadcasts
//! `user_joined` to the rest, then pumps frames until the socket closes and
//! broadcasts `user_left`.
//!
//! Connections are authenticated before joining a room: the client's first frame
//! must be a [`ClientMessage::Auth`] carrying the JWT (kept out of the URL so the
//! token never lands in proxy/WAF/browser-history logs). The token is verified,
//! the user's identity is resolved, and access to the plan (owner or accepted
//! editor) is confirmed. A short timeout bounds the unauthenticated window: a
//! socket that sends no auth frame in time is closed. The `init` snapshot then
//! carries the real plan, points, and connections loaded from the database.

pub mod handler;
pub mod message;
pub mod room;

use application::auth_service::AuthService;
use application::connection_service::ConnectionService;
use application::plan_service::PlanService;
use application::point_service::PointService;
use application::undo_service::UndoService;
use axum::{
    extract::{
        ConnectInfo, Path, State, WebSocketUpgrade,
        ws::{CloseFrame, Message, WebSocket, close_code},
    },
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use domain::error::DomainError;
use domain::plan_connection::PlanConnection;
use domain::plan_operation::EntityChangeKind;
use domain::plan_point::PlanPoint;
use domain::trip_plan::TripPlan;
use futures::{SinkExt, StreamExt};
use message::{ClientMessage, EntityChangeDto, ServerMessage};
use room::ConnectionTermination;
use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::sync::{OwnedSemaphorePermit, Semaphore};
use uuid::Uuid;

use crate::activity::ActivityTracker;

/// How long a freshly upgraded socket has to send its [`ClientMessage::Auth`]
/// frame before it is closed. Bounds how long an unauthenticated connection can
/// hold resources — the primary mitigation for anonymous connection floods now
/// that the collab route sits outside the per-request governor layer.
const AUTH_TIMEOUT: Duration = Duration::from_secs(3);
// Point updates can legitimately include rich notes and multiple photo URLs.
// Keep a hard ceiling against memory abuse without rejecting normal edits.
const MAX_WS_MESSAGE_SIZE: usize = 256 * 1024;
pub const MAX_COLLAB_CONNECTIONS: usize = 256;
const HANDSHAKE_BURST: u32 = 100;
const HANDSHAKES_PER_SECOND: f64 = 50.0;
const PER_IP_CONNECTIONS: u32 = 8;
const PER_IP_HANDSHAKE_BURST: u32 = 12;
const PER_IP_HANDSHAKES_PER_SECOND: f64 = 4.0;
const IP_STATE_RETENTION: Duration = Duration::from_secs(10 * 60);
const MAX_IP_STATES: usize = 10_000;

/// Outbound per-connection queue depth. Bounded so a slow client can't make
/// broadcast messages pile up without limit; a full queue drops messages.
const OUTBOUND_CHANNEL_CAPACITY: usize = 256;

/// Shared state injected into the WebSocket handler.
///
/// Owns the room registry, the [`handler::OpHandler`] that applies incoming point,
/// connection, and plan ops, plus the services used at connect time to
/// authenticate the user and load the initial plan snapshot.
pub struct CollabState {
    pub room_manager: Arc<room::RoomManager>,
    pub op_handler: Arc<handler::OpHandler>,
    pub auth_service: Arc<AuthService>,
    pub activity_tracker: Arc<ActivityTracker>,
    pub plan_service: Arc<PlanService>,
    pub point_service: Arc<PointService>,
    pub connection_service: Arc<ConnectionService>,
    pub undo_service: Arc<UndoService>,
    pub connection_limit: Arc<Semaphore>,
    pub handshake_limit: Arc<HandshakeRateLimiter>,
    pub per_ip_limit: Arc<PerIpAdmission>,
}

pub struct HandshakeRateLimiter {
    state: Mutex<HandshakeBucket>,
    capacity: f64,
    refill_per_second: f64,
}

pub struct PerIpAdmission {
    state: Mutex<HashMap<IpAddr, IpAdmissionState>>,
}

struct IpAdmissionState {
    tokens: f64,
    updated_at: Instant,
    active: u32,
    last_activity: Instant,
}

pub struct PerIpPermit {
    admission: Arc<PerIpAdmission>,
    ip: IpAddr,
}

impl PerIpAdmission {
    pub fn new() -> Self {
        Self {
            state: Mutex::new(HashMap::new()),
        }
    }

    fn try_acquire(self: &Arc<Self>, ip: IpAddr) -> Option<PerIpPermit> {
        self.try_acquire_at(ip, Instant::now())
    }

    fn try_acquire_at(self: &Arc<Self>, ip: IpAddr, now: Instant) -> Option<PerIpPermit> {
        let mut states = self.state.lock().expect("per-ip limiter poisoned");
        if states.len() >= MAX_IP_STATES && !states.contains_key(&ip) {
            states.retain(|_, state| {
                state.active > 0
                    || now.saturating_duration_since(state.last_activity) < IP_STATE_RETENTION
            });
            if states.len() >= MAX_IP_STATES {
                return None;
            }
        }
        let state = states.entry(ip).or_insert(IpAdmissionState {
            tokens: PER_IP_HANDSHAKE_BURST as f64,
            updated_at: now,
            active: 0,
            last_activity: now,
        });
        let elapsed = now
            .saturating_duration_since(state.updated_at)
            .as_secs_f64();
        state.tokens = (state.tokens + elapsed * PER_IP_HANDSHAKES_PER_SECOND)
            .min(PER_IP_HANDSHAKE_BURST as f64);
        state.updated_at = now;
        state.last_activity = now;
        if state.tokens < 1.0 || state.active >= PER_IP_CONNECTIONS {
            return None;
        }
        state.tokens -= 1.0;
        state.active += 1;
        Some(PerIpPermit {
            admission: self.clone(),
            ip,
        })
    }
}

impl Default for PerIpAdmission {
    fn default() -> Self {
        Self::new()
    }
}

impl Drop for PerIpPermit {
    fn drop(&mut self) {
        let mut states = self
            .admission
            .state
            .lock()
            .expect("per-ip limiter poisoned");
        if let Some(state) = states.get_mut(&self.ip) {
            state.active = state.active.saturating_sub(1);
            state.last_activity = Instant::now();
        }
    }
}

fn client_ip(headers: &HeaderMap, peer: IpAddr) -> IpAddr {
    // Only a reverse proxy on the same host is trusted to set the canonical
    // client IP. Direct clients cannot rotate a spoofed forwarding header.
    if peer.is_loopback() {
        return headers
            .get("x-real-ip")
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.trim().parse().ok())
            .unwrap_or(peer);
    }
    peer
}

struct HandshakeBucket {
    tokens: f64,
    updated_at: Instant,
}

impl HandshakeRateLimiter {
    pub fn collab_default() -> Self {
        Self::new(HANDSHAKE_BURST, HANDSHAKES_PER_SECOND)
    }

    fn new(capacity: u32, refill_per_second: f64) -> Self {
        Self {
            state: Mutex::new(HandshakeBucket {
                tokens: capacity as f64,
                updated_at: Instant::now(),
            }),
            capacity: capacity as f64,
            refill_per_second,
        }
    }

    fn try_acquire(&self) -> bool {
        self.try_acquire_at(Instant::now())
    }

    fn try_acquire_at(&self, now: Instant) -> bool {
        let mut state = self.state.lock().expect("handshake limiter poisoned");
        let elapsed = now
            .saturating_duration_since(state.updated_at)
            .as_secs_f64();
        state.tokens = (state.tokens + elapsed * self.refill_per_second).min(self.capacity);
        state.updated_at = now;
        if state.tokens < 1.0 {
            return false;
        }
        state.tokens -= 1.0;
        true
    }
}

/// Everything resolved from a successful handshake: the authenticated identity and
/// the plan snapshot to seed the joining client with.
struct AuthContext {
    user_id: Uuid,
    display_name: String,
    plan: TripPlan,
    points: Vec<PlanPoint>,
    connections: Vec<PlanConnection>,
}

/// Verify the JWT, resolve the user's display name, confirm plan access, and load
/// the plan snapshot. Returns a stable machine-readable reason on failure so the
/// caller can close the socket with a policy-violation frame.
async fn authenticate(
    state: &CollabState,
    plan_id: Uuid,
    token: &str,
) -> Result<AuthContext, &'static str> {
    let user_id = state
        .auth_service
        .verify_token(token)
        .map_err(|_| "unauthorized")?;
    if let Err(error) = state.activity_tracker.touch(user_id).await {
        // A presence write is observability, not an authorization gate.
        tracing::warn!(%user_id, %error, "failed to update websocket user activity");
    }
    let display_name = state
        .auth_service
        .get_profile(user_id)
        .await
        .map_err(|_| "unauthorized")?
        .display_name;
    // `get_plan` enforces owner-or-accepted-editor access and returns the plan, so
    // it doubles as the access gate and the first slice of the init snapshot.
    let plan = state
        .plan_service
        .get_plan(plan_id, user_id)
        .await
        .map_err(access_reason)?;
    let points = state
        .point_service
        .list_points(plan_id, user_id)
        .await
        .map_err(access_reason)?;
    let connections = state
        .connection_service
        .list_connections(plan_id, user_id)
        .await
        .map_err(access_reason)?;
    Ok(AuthContext {
        user_id,
        display_name,
        plan,
        points,
        connections,
    })
}

/// Map a domain error from the access/load path to a close-frame reason.
fn access_reason(err: DomainError) -> &'static str {
    match err {
        DomainError::NotFound(_) => "not_found",
        DomainError::Forbidden(_) => "forbidden",
        DomainError::Unauthorized => "unauthorized",
        _ => "internal",
    }
}

fn logged_op_type(op_type: &str) -> &'static str {
    match op_type {
        "point.add" => "point.add",
        "point.update" => "point.update",
        "point.delete" => "point.delete",
        "point.reorder" => "point.reorder",
        "point.move_day" => "point.move_day",
        "connection.add" => "connection.add",
        "connection.update_mode" => "connection.update_mode",
        "connection.delete" => "connection.delete",
        "plan.update" => "plan.update",
        _ => "unknown",
    }
}

/// Upgrade an HTTP request on `/plans/{plan_id}/collab` to a WebSocket. No token
/// rides on the handshake URL; authentication happens over the socket via the
/// client's first frame (see [`handle_socket`]).
pub async fn ws_handler(
    Path(plan_id): Path<Uuid>,
    ws: WebSocketUpgrade,
    State(state): State<Arc<CollabState>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Response {
    if !state.handshake_limit.try_acquire() {
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    }
    let Some(ip_permit) = state
        .per_ip_limit
        .try_acquire(client_ip(&headers, peer.ip()))
    else {
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    };
    let permit = match state.connection_limit.clone().try_acquire_owned() {
        Ok(permit) => permit,
        Err(_) => return StatusCode::SERVICE_UNAVAILABLE.into_response(),
    };
    ws.max_message_size(MAX_WS_MESSAGE_SIZE)
        .max_frame_size(MAX_WS_MESSAGE_SIZE)
        .on_upgrade(move |socket| handle_socket(socket, plan_id, state, permit, ip_permit))
        .into_response()
}

/// Close the socket with a policy-violation frame carrying `reason`, then return.
async fn close_policy(
    sink: &mut futures::stream::SplitSink<WebSocket, Message>,
    reason: &'static str,
) {
    let _ = sink
        .send(Message::Close(Some(CloseFrame {
            code: close_code::POLICY,
            reason: reason.into(),
        })))
        .await;
}

/// Read the first frame within [`AUTH_TIMEOUT`] and extract the JWT from a
/// [`ClientMessage::Auth`]. Any other outcome (timeout, closed/errored socket,
/// non-text or non-auth frame) yields a machine-readable close reason.
async fn read_auth_token(
    stream: &mut futures::stream::SplitStream<WebSocket>,
) -> Result<String, &'static str> {
    let frame = tokio::time::timeout(AUTH_TIMEOUT, stream.next())
        .await
        .map_err(|_| "auth_timeout")?;
    match frame {
        Some(Ok(Message::Text(text))) => match serde_json::from_str::<ClientMessage>(&text) {
            Ok(ClientMessage::Auth { token }) => Ok(token),
            _ => Err("auth_required"),
        },
        // Socket closed or errored before authenticating: nothing to report back.
        _ => Err("auth_required"),
    }
}

async fn handle_socket(
    socket: WebSocket,
    plan_id: Uuid,
    state: Arc<CollabState>,
    _connection_permit: OwnedSemaphorePermit,
    _ip_permit: PerIpPermit,
) {
    let (mut sink, mut stream) = socket.split();

    // Auth-first-message: the JWT arrives in the first frame, not the URL. A
    // bounded timeout keeps unauthenticated sockets short-lived.
    let token = match read_auth_token(&mut stream).await {
        Ok(token) => token,
        Err(reason) => {
            close_policy(&mut sink, reason).await;
            return;
        }
    };

    // Authenticate and load the plan snapshot before joining the room. Any failure
    // closes the socket with a policy-violation frame carrying the reason, so the
    // client never joins the room or receives an init frame.
    let AuthContext {
        user_id,
        display_name,
        plan,
        points,
        connections,
    } = match authenticate(&state, plan_id, &token).await {
        Ok(ctx) => ctx,
        Err(reason) => {
            close_policy(&mut sink, reason).await;
            return;
        }
    };

    tracing::debug!(
        %plan_id,
        %user_id,
        point_count = points.len(),
        connection_count = connections.len(),
        "collab authentication and init snapshot loaded"
    );

    // Per-connection outbound channel: anything pushed here is forwarded to this
    // user's socket by the send task below. Bounded so a slow client can't make
    // the queue grow without limit; a full queue drops messages.
    let (tx, mut rx) = tokio::sync::mpsc::channel::<String>(OUTBOUND_CHANNEL_CAPACITY);

    // A clone of the outbound sender for the receive task, so op rejects (which go
    // only to the originating client) can be pushed without touching the room.
    let tx_for_ops = tx.clone();
    let connection_sender = tx.clone();

    let (room, mut superseded) = state
        .room_manager
        .join_user(plan_id, user_id, display_name.clone(), tx)
        .await;

    // Close the authenticate-before-join revocation window. If membership was
    // removed after the first snapshot load but before registration, this final
    // access check catches it. A later revoke sees the registered room entry and
    // `evict_user` cancels this socket.
    if state.plan_service.get_plan(plan_id, user_id).await.is_err() {
        state
            .room_manager
            .leave_user_if_current(plan_id, &room, user_id, &connection_sender)
            .await;
        close_policy(&mut sink, "forbidden").await;
        return;
    }

    // Send the joining client its initial snapshot: the real plan, points, and
    // connections loaded during authentication, plus the current roster.
    let init_msg = ServerMessage::Init {
        plan,
        points,
        connections,
        users_online: room.get_online_users().await,
    };
    if !room
        .send_to_user_if_current(user_id, &connection_sender, &init_msg)
        .await
    {
        close_policy(&mut sink, "forbidden").await;
        return;
    }

    // Seed the joining client with their personal undo/redo availability so the
    // toolbar buttons render correctly on first paint. Best-effort: a failure here
    // is logged but doesn't block the join (the user can still operate; the UI
    // will reconcile on the next forward op's undo_state frame).
    match state.undo_service.undo_state(plan_id, user_id).await {
        Ok((can_undo, can_redo)) => {
            let undo_state_msg = ServerMessage::UndoState { can_undo, can_redo };
            if !room
                .send_to_user_if_current(user_id, &connection_sender, &undo_state_msg)
                .await
            {
                tracing::debug!(
                    %plan_id,
                    %user_id,
                    "failed to send initial undo_state to joining client"
                );
            }
        }
        Err(err) => {
            tracing::warn!(
                %plan_id,
                %user_id,
                %err,
                "failed to load initial undo_state for joining client"
            );
        }
    }

    // Tell everyone else the roster changed.
    let joined_msg = ServerMessage::UserJoined {
        user_id,
        display_name: display_name.clone(),
        users_online: room.get_online_users().await,
    };
    room.broadcast(&joined_msg, Some(user_id)).await;

    // Inbound task: read frames until the client closes or errors, applying each
    // decoded op. An `OpAck` is broadcast to the whole room; an `OpReject` is sent
    // back to this client only.
    let ops_state = state.clone();
    let ops_room = room.clone();
    let ops_display_name = display_name.clone();
    let ops_connection_sender = connection_sender.clone();
    let mut recv_task = tokio::spawn(async move {
        while let Some(frame) = stream.next().await {
            // A reconnect replaces the sender for this user. Stop accepting
            // frames from the superseded socket once the new one is registered.
            if !ops_room
                .is_current_connection(user_id, &ops_connection_sender)
                .await
            {
                break;
            }
            match frame {
                Ok(Message::Text(text)) => {
                    let Ok(client_msg) = serde_json::from_str::<ClientMessage>(&text) else {
                        // Ignore undecodable frames rather than dropping the socket.
                        continue;
                    };
                    match client_msg {
                        ClientMessage::Op {
                            op_type,
                            resource_id,
                            resource_version,
                            client_op_id,
                            payload,
                        } => {
                            // Route by op namespace: point.* / connection.* / plan.*.
                            let handler = &ops_state.op_handler;
                            let outcome = if op_type.starts_with("point.") {
                                handler
                                    .handle_point_op(
                                        user_id,
                                        plan_id,
                                        &op_type,
                                        resource_id,
                                        resource_version,
                                        payload,
                                    )
                                    .await
                            } else if op_type.starts_with("connection.") {
                                handler
                                    .handle_connection_op(
                                        user_id,
                                        plan_id,
                                        &op_type,
                                        resource_id,
                                        resource_version,
                                        payload,
                                    )
                                    .await
                            } else if op_type.starts_with("plan.") {
                                handler
                                    .handle_plan_op(
                                        user_id,
                                        plan_id,
                                        &op_type,
                                        resource_version,
                                        payload,
                                    )
                                    .await
                            } else {
                                Err(ServerMessage::OpReject {
                                    client_op_id: String::new(),
                                    op_type: op_type.clone(),
                                    resource_id,
                                    reason: "unknown_op_type".to_string(),
                                    current: serde_json::Value::Null,
                                })
                            };

                            match outcome {
                                // Success: stamp the echoed op id and this user's
                                // display name, then broadcast to everyone.
                                Ok(mut ack) => {
                                    if let ServerMessage::OpAck {
                                        client_op_id: id,
                                        user_display_name,
                                        ..
                                    } = &mut ack
                                    {
                                        *id = client_op_id;
                                        *user_display_name = ops_display_name.clone();
                                    }
                                    ops_room.broadcast(&ack, None).await;

                                    // CASCADE fan-out: a point.delete takes down
                                    // every connection that referenced the point
                                    // (DB ON DELETE CASCADE). Replay each removed
                                    // connection to the room as a synthetic
                                    // connection.delete ack so clients drop the
                                    // now-dangling edges.
                                    if let ServerMessage::OpAck {
                                        op_type,
                                        resource_id: point_id,
                                        result,
                                        ..
                                    } = &ack
                                        && op_type == "point.delete"
                                    {
                                        let cascaded = result
                                            .get("cascaded_connections")
                                            .and_then(|v| v.as_array());
                                        if let Some(cascaded) = cascaded {
                                            for conn in cascaded {
                                                let Some(conn_id) = conn
                                                    .as_str()
                                                    .and_then(|s| Uuid::parse_str(s).ok())
                                                else {
                                                    continue;
                                                };
                                                let cascade_ack = ServerMessage::OpAck {
                                                    client_op_id: String::new(),
                                                    op_type: "connection.delete".to_string(),
                                                    resource_id: conn_id,
                                                    result: serde_json::json!({
                                                        "deleted": true,
                                                        "cascaded_by": point_id,
                                                    }),
                                                    resource_version: 0,
                                                    user_id,
                                                    user_display_name: ops_display_name.clone(),
                                                };
                                                ops_room.broadcast(&cascade_ack, None).await;
                                            }
                                        }
                                    }

                                    // Redo-invalidation: a successful forward edit
                                    // forks the user's timeline, so their redo stack
                                    // is obsolete. Best-effort — never fail the op
                                    // over undo bookkeeping. On success, send this
                                    // user fresh (can_undo, can_redo) so the toolbar
                                    // reflects the new state immediately.
                                    match ops_state
                                        .undo_service
                                        .note_forward_edit(plan_id, user_id)
                                        .await
                                    {
                                        Ok((cu, cr)) => {
                                            let undo_msg = ServerMessage::UndoState {
                                                can_undo: cu,
                                                can_redo: cr,
                                            };
                                            if let Ok(json) = serde_json::to_string(&undo_msg) {
                                                let _ = tx_for_ops.try_send(json);
                                            }
                                        }
                                        Err(err) => {
                                            tracing::warn!(
                                                %plan_id,
                                                %user_id,
                                                %err,
                                                "note_forward_edit failed after successful op"
                                            );
                                        }
                                    }
                                }
                                // Failure: echo the op id and send only to this client.
                                Err(mut reject) => {
                                    if let ServerMessage::OpReject { reason, .. } = &reject {
                                        tracing::debug!(
                                            %plan_id,
                                            %user_id,
                                            op_type = logged_op_type(&op_type),
                                            reason = %reason,
                                            "collab op rejected"
                                        );
                                    }
                                    if let ServerMessage::OpReject {
                                        client_op_id: id, ..
                                    } = &mut reject
                                    {
                                        *id = client_op_id;
                                    }
                                    if let Ok(json) = serde_json::to_string(&reject) {
                                        // Non-blocking: drop the reject if this
                                        // client's queue is full (too slow).
                                        let _ = tx_for_ops.try_send(json);
                                    }
                                }
                            }
                        }
                        // Undo/Redo: apply via the undo service, broadcast the
                        // resulting entity mutations to the whole room (so every
                        // peer's local model stays in sync), and send only the
                        // originator their updated stack availability. Stale-undo
                        // conflicts come back as OpReject to the originator only.
                        ClientMessage::Undo | ClientMessage::Redo => {
                            let is_undo = matches!(client_msg, ClientMessage::Undo);
                            let op_label: &'static str = if is_undo { "undo" } else { "redo" };
                            let outcome = if is_undo {
                                ops_state.undo_service.undo(plan_id, user_id).await
                            } else {
                                ops_state.undo_service.redo(plan_id, user_id).await
                            };
                            match outcome {
                                Ok(result) => {
                                    let changes: Vec<EntityChangeDto> = result
                                        .changes
                                        .iter()
                                        .map(|c| match &c.kind {
                                            EntityChangeKind::Upsert(v) => EntityChangeDto {
                                                entity_type: c.entity_type.as_str().to_string(),
                                                entity_id: c.entity_id,
                                                action: "upsert".into(),
                                                entity: Some(v.clone()),
                                            },
                                            EntityChangeKind::Remove => EntityChangeDto {
                                                entity_type: c.entity_type.as_str().to_string(),
                                                entity_id: c.entity_id,
                                                action: "remove".into(),
                                                entity: None,
                                            },
                                        })
                                        .collect();
                                    if !changes.is_empty() {
                                        let state_change = ServerMessage::StateChange { changes };
                                        ops_room.broadcast(&state_change, None).await;
                                    }
                                    let undo_msg = ServerMessage::UndoState {
                                        can_undo: result.can_undo,
                                        can_redo: result.can_redo,
                                    };
                                    if let Ok(json) = serde_json::to_string(&undo_msg) {
                                        let _ = tx_for_ops.try_send(json);
                                    }
                                }
                                Err(DomainError::Conflict(reason)) => {
                                    tracing::debug!(
                                        %plan_id,
                                        %user_id,
                                        op_type = op_label,
                                        reason = %reason,
                                        "collab undo/redo conflict"
                                    );
                                    let reject = ServerMessage::OpReject {
                                        client_op_id: String::new(),
                                        op_type: op_label.to_string(),
                                        resource_id: Uuid::nil(),
                                        reason,
                                        current: serde_json::Value::Null,
                                    };
                                    if let Ok(json) = serde_json::to_string(&reject) {
                                        let _ = tx_for_ops.try_send(json);
                                    }
                                }
                                Err(err) => {
                                    tracing::warn!(
                                        %plan_id,
                                        %user_id,
                                        op_type = op_label,
                                        %err,
                                        "collab undo/redo failed"
                                    );
                                    let reject = ServerMessage::OpReject {
                                        client_op_id: String::new(),
                                        op_type: op_label.to_string(),
                                        resource_id: Uuid::nil(),
                                        reason: "internal".to_string(),
                                        current: serde_json::Value::Null,
                                    };
                                    if let Ok(json) = serde_json::to_string(&reject) {
                                        let _ = tx_for_ops.try_send(json);
                                    }
                                }
                            }
                        }
                        // Presence: record this user's new focus and tell the
                        // rest of the room, skipping the sender (they already
                        // know their own focus).
                        ClientMessage::Presence { focus } => {
                            ops_room.update_focus(user_id, focus).await;
                            let presence_msg = ServerMessage::Presence {
                                user_id,
                                display_name: ops_display_name.clone(),
                                focus,
                            };
                            ops_room.broadcast(&presence_msg, Some(user_id)).await;
                        }
                        // Auth is only valid as the first frame (already consumed
                        // before the room join); ignore any later auth frames.
                        ClientMessage::Auth { .. } => {}
                        // Refresh: reload the full snapshot and broadcast a fresh
                        // `init` to the whole room so every peer reconciles after
                        // an out-of-band REST batch (e.g. AI adopt-plan).
                        ClientMessage::Refresh => {
                            let plan = ops_state.plan_service.get_plan(plan_id, user_id).await;
                            let points =
                                ops_state.point_service.list_points(plan_id, user_id).await;
                            let connections = ops_state
                                .connection_service
                                .list_connections(plan_id, user_id)
                                .await;
                            if let (Ok(plan), Ok(points), Ok(connections)) =
                                (plan, points, connections)
                            {
                                let init = ServerMessage::Init {
                                    plan,
                                    points,
                                    connections,
                                    users_online: ops_room.get_online_users().await,
                                };
                                ops_room.broadcast(&init, None).await;

                                // Re-send undo_state to the requesting user so
                                // their toolbar buttons reflect current stack
                                // availability after the refresh. Best-effort:
                                // failure is logged but does not fail the refresh.
                                match ops_state.undo_service.undo_state(plan_id, user_id).await {
                                    Ok((can_undo, can_redo)) => {
                                        let undo_state_msg =
                                            ServerMessage::UndoState { can_undo, can_redo };
                                        if !ops_room
                                            .send_to_user_if_current(
                                                user_id,
                                                &ops_connection_sender,
                                                &undo_state_msg,
                                            )
                                            .await
                                        {
                                            tracing::debug!(
                                                %plan_id,
                                                %user_id,
                                                "failed to send undo_state after refresh"
                                            );
                                        }
                                    }
                                    Err(err) => {
                                        tracing::warn!(
                                            %plan_id,
                                            %user_id,
                                            %err,
                                            "failed to load undo_state after refresh"
                                        );
                                    }
                                }
                            }
                        }
                        // Ping is handled in a later task.
                        ClientMessage::Ping => {}
                    }
                }
                Ok(Message::Close(_)) | Err(_) => break,
                _ => {}
            }
        }
    });

    // Outbound task: forward queued messages to the socket until the channel or
    // socket closes.
    let mut send_task = tokio::spawn(async move {
        loop {
            tokio::select! {
                queued = rx.recv() => {
                    let Some(msg) = queued else { break };
                    if sink.send(Message::Text(msg.into())).await.is_err() {
                        break;
                    }
                }
                changed = superseded.changed() => {
                    if changed.is_ok() {
                        let reason = match *superseded.borrow() {
                            Some(ConnectionTermination::Superseded) => "superseded",
                            Some(ConnectionTermination::AccessRevoked) => "access_revoked",
                            None => "access_revoked",
                        };
                        close_policy(&mut sink, reason).await;
                    }
                    break;
                }
            }
        }
    });

    // When either half ends (socket closed, or the outbound channel dropped on
    // disconnect), abort the other so no task leaks for a dead connection.
    tokio::select! {
        _ = &mut recv_task => send_task.abort(),
        _ = &mut send_task => recv_task.abort(),
    }

    // Departure cleanup runs unconditionally once, regardless of which half
    // ended first, so the roster never leaks a ghost user and `UserLeft` is
    // always broadcast.
    if state
        .room_manager
        .leave_user_if_current(plan_id, &room, user_id, &connection_sender)
        .await
    {
        let left_msg = ServerMessage::UserLeft {
            user_id,
            display_name,
            users_online: room.get_online_users().await,
        };
        room.broadcast(&left_msg, None).await;
    }
}

#[cfg(test)]
mod admission_tests {
    use super::*;

    #[test]
    fn handshake_limiter_caps_burst_and_refills() {
        let limiter = HandshakeRateLimiter::new(2, 1.0);
        let start = Instant::now();
        assert!(limiter.try_acquire_at(start));
        assert!(limiter.try_acquire_at(start));
        assert!(!limiter.try_acquire_at(start));
        assert!(limiter.try_acquire_at(start + Duration::from_secs(1)));
    }

    #[test]
    fn per_ip_limiter_prevents_one_source_from_occupying_every_slot() {
        let limiter = Arc::new(PerIpAdmission::new());
        let ip: IpAddr = "203.0.113.4".parse().unwrap();
        let start = Instant::now();
        let permits: Vec<_> = (0..PER_IP_CONNECTIONS)
            .map(|_| limiter.try_acquire_at(ip, start).unwrap())
            .collect();
        assert!(limiter.try_acquire_at(ip, start).is_none());
        drop(permits);
        assert!(
            limiter
                .try_acquire_at(ip, start + Duration::from_secs(1))
                .is_some()
        );
    }

    #[test]
    fn forwarded_ip_is_only_trusted_from_local_proxy() {
        let mut headers = HeaderMap::new();
        headers.insert("x-real-ip", "198.51.100.8".parse().unwrap());
        let public_peer: IpAddr = "203.0.113.9".parse().unwrap();
        let local_peer: IpAddr = "127.0.0.1".parse().unwrap();
        assert_eq!(client_ip(&headers, public_peer), public_peer);
        assert_eq!(
            client_ip(&headers, local_peer),
            "198.51.100.8".parse::<IpAddr>().unwrap()
        );
    }

    #[test]
    fn per_ip_state_is_pruned_before_accepting_new_sources() {
        let limiter = Arc::new(PerIpAdmission::new());
        let now = Instant::now();
        let stale = now - IP_STATE_RETENTION - Duration::from_secs(1);
        {
            let mut states = limiter.state.lock().unwrap();
            for index in 0..MAX_IP_STATES {
                states.insert(
                    IpAddr::V6(std::net::Ipv6Addr::from(index as u128)),
                    IpAdmissionState {
                        tokens: 0.0,
                        updated_at: stale,
                        active: 0,
                        last_activity: stale,
                    },
                );
            }
        }
        let fresh: IpAddr = "203.0.113.10".parse().unwrap();
        assert!(limiter.try_acquire_at(fresh, now).is_some());
        assert!(limiter.state.lock().unwrap().len() < MAX_IP_STATES);
    }
}
