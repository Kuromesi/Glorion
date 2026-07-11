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
use axum::{
    extract::{
        Path, State, WebSocketUpgrade,
        ws::{CloseFrame, Message, WebSocket, close_code},
    },
    response::IntoResponse,
};
use domain::error::DomainError;
use domain::plan_connection::PlanConnection;
use domain::plan_point::PlanPoint;
use domain::trip_plan::TripPlan;
use futures::{SinkExt, StreamExt};
use message::{ClientMessage, ServerMessage};
use room::ConnectionTermination;
use std::sync::Arc;
use std::time::Duration;
use uuid::Uuid;

use crate::activity::ActivityTracker;

/// How long a freshly upgraded socket has to send its [`ClientMessage::Auth`]
/// frame before it is closed. Bounds how long an unauthenticated connection can
/// hold resources — the primary mitigation for anonymous connection floods now
/// that the collab route sits outside the per-request governor layer.
const AUTH_TIMEOUT: Duration = Duration::from_secs(5);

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
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_socket(socket, plan_id, state))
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

async fn handle_socket(socket: WebSocket, plan_id: Uuid, state: Arc<CollabState>) {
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
