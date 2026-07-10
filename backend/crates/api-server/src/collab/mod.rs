//! Real-time collaborative editing over WebSocket.
//!
//! This module holds the wire protocol ([`message`]) and the live-room registry
//! ([`room`]). [`handle_socket`] drives one connection: it joins the plan's
//! [`room::Room`], sends the joining client an `init` snapshot, broadcasts
//! `user_joined` to the rest, then pumps frames until the socket closes and
//! broadcasts `user_left`.
//!
//! Two placeholders remain for later tasks: identity is stubbed (real JWT auth
//! is wired later), and the `init` snapshot carries empty plan data until the
//! op-handling tasks (6-8) load it from the database.

pub mod handler;
pub mod message;
pub mod room;

use axum::{
    extract::{
        ws::{Message, WebSocket},
        Path, State, WebSocketUpgrade,
    },
    response::IntoResponse,
};
use chrono::Utc;
use domain::trip_plan::{PlanVisibility, TripPlan};
use futures::{SinkExt, StreamExt};
use message::{ClientMessage, ServerMessage};
use std::sync::Arc;
use uuid::Uuid;

/// Shared state injected into the WebSocket handler.
///
/// Owns the room registry plus the [`handler::OpHandler`] that applies incoming
/// point, connection, and plan ops.
pub struct CollabState {
    pub room_manager: Arc<room::RoomManager>,
    pub op_handler: Arc<handler::OpHandler>,
}

/// Upgrade an HTTP request on `/plans/{plan_id}/collab` to a WebSocket.
pub async fn ws_handler(
    Path(plan_id): Path<Uuid>,
    ws: WebSocketUpgrade,
    State(state): State<Arc<CollabState>>,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_socket(socket, plan_id, state))
}

async fn handle_socket(socket: WebSocket, plan_id: Uuid, state: Arc<CollabState>) {
    let (mut sink, mut stream) = socket.split();

    // TODO(auth): identity is stubbed. Extract the real user from the JWT once
    // WebSocket authentication is wired up.
    let user_id = Uuid::new_v4();
    let display_name = "Test User".to_string();

    // Per-connection outbound channel: anything pushed here is forwarded to this
    // user's socket by the send task below.
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<String>();

    // A clone of the outbound sender for the receive task, so op rejects (which go
    // only to the originating client) can be pushed without touching the room.
    let tx_for_ops = tx.clone();

    let room = state.room_manager.get_or_create(plan_id).await;
    room.add_user(user_id, display_name.clone(), tx).await;

    // Send the joining client its initial snapshot. Plan data is a placeholder
    // until Tasks 6-8 load the real plan/points/connections from the database.
    let init_msg = ServerMessage::Init {
        plan: placeholder_plan(plan_id),
        points: vec![],
        connections: vec![],
        users_online: room.get_online_users().await,
    };
    if let Ok(init_json) = serde_json::to_string(&init_msg) {
        let _ = sink.send(Message::Text(init_json.into())).await;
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
    let mut recv_task = tokio::spawn(async move {
        while let Some(frame) = stream.next().await {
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
                                    if let ServerMessage::OpReject { client_op_id: id, .. } =
                                        &mut reject
                                    {
                                        *id = client_op_id;
                                    }
                                    if let Ok(json) = serde_json::to_string(&reject) {
                                        let _ = tx_for_ops.send(json);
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
        while let Some(msg) = rx.recv().await {
            if sink.send(Message::Text(msg.into())).await.is_err() {
                break;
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
    room.remove_user(user_id).await;
    let left_msg = ServerMessage::UserLeft {
        user_id,
        display_name,
        users_online: room.get_online_users().await,
    };
    room.broadcast(&left_msg, None).await;
}

/// Empty stand-in plan for the `init` snapshot, carrying only the known
/// `plan_id`. Replaced by a real database load in Tasks 6-8.
fn placeholder_plan(plan_id: Uuid) -> TripPlan {
    let now = Utc::now();
    TripPlan {
        id: plan_id,
        owner_id: Uuid::nil(),
        title: String::new(),
        destination_city: String::new(),
        start_date: None,
        end_date: None,
        description: None,
        visibility: PlanVisibility::Private,
        cover_image_url: None,
        day_count: 0,
        resource_version: 0,
        published_at: None,
        created_at: now,
        updated_at: now,
        deleted_at: None,
    }
}
