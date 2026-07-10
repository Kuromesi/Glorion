//! Wire protocol for the collaborative-editing WebSocket channel.
//!
//! `ClientMessage` / `ServerMessage` are the exact JSON contract the frontend
//! depends on: both use an internally-tagged `"type"` field so a single socket
//! carries every message variant. Field names here MUST stay in sync with the
//! frontend `useCollab` hook — renaming one without the other breaks the wire.

use domain::{plan_connection::PlanConnection, plan_point::PlanPoint, trip_plan::TripPlan};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// Messages sent from a browser client to the server.
#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum ClientMessage {
    /// First frame on a fresh socket: carries the JWT so the token never rides in
    /// the URL query string (proxy/WAF/browser-history leak). The server verifies
    /// this before the connection joins a room; see [`super::handle_socket`].
    #[serde(rename = "auth")]
    Auth { token: String },
    #[serde(rename = "op")]
    Op {
        op_type: String,
        resource_id: Uuid,
        resource_version: i32,
        client_op_id: String,
        payload: serde_json::Value,
    },
    #[serde(rename = "presence")]
    Presence { focus: Option<Uuid> },
    #[serde(rename = "ping")]
    Ping,
    /// Request a room-wide re-init. Sent by a client after an out-of-band REST
    /// batch (e.g. AI adopt-plan) the op stream never emitted: the server reloads
    /// the plan and broadcasts a fresh [`ServerMessage::Init`] to every client so
    /// peers reconcile too, not just the writer's own socket.
    #[serde(rename = "refresh")]
    Refresh,
}

/// Messages broadcast from the server to browser clients.
#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum ServerMessage {
    #[serde(rename = "init")]
    Init {
        plan: TripPlan,
        points: Vec<PlanPoint>,
        connections: Vec<PlanConnection>,
        users_online: Vec<OnlineUser>,
    },
    #[serde(rename = "op_ack")]
    OpAck {
        client_op_id: String,
        op_type: String,
        resource_id: Uuid,
        result: serde_json::Value,
        resource_version: i32,
        user_id: Uuid,
        user_display_name: String,
    },
    #[serde(rename = "op_reject")]
    OpReject {
        client_op_id: String,
        op_type: String,
        resource_id: Uuid,
        reason: String,
        current: serde_json::Value,
    },
    #[serde(rename = "presence")]
    Presence {
        user_id: Uuid,
        display_name: String,
        focus: Option<Uuid>,
    },
    #[serde(rename = "user_joined")]
    UserJoined {
        user_id: Uuid,
        display_name: String,
        users_online: Vec<OnlineUser>,
    },
    #[serde(rename = "user_left")]
    UserLeft {
        user_id: Uuid,
        display_name: String,
        users_online: Vec<OnlineUser>,
    },
}

/// A user currently connected to a plan's editing room.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OnlineUser {
    pub user_id: Uuid,
    pub display_name: String,
    pub focus: Option<Uuid>,
    pub color: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn client_ping_serializes_to_tagged_object() {
        let value = serde_json::to_value(ClientMessage::Ping).unwrap();
        assert_eq!(value, json!({ "type": "ping" }));
    }

    #[test]
    fn client_auth_round_trips() {
        let wire = json!({ "type": "auth", "token": "jwt-abc" });
        let msg: ClientMessage = serde_json::from_value(wire.clone()).unwrap();
        match &msg {
            ClientMessage::Auth { token } => assert_eq!(token, "jwt-abc"),
            other => panic!("expected Auth, got {other:?}"),
        }
        assert_eq!(serde_json::to_value(&msg).unwrap(), wire);
    }

    #[test]
    fn client_refresh_deserializes_from_tag() {
        let msg: ClientMessage =
            serde_json::from_value(json!({ "type": "refresh" })).unwrap();
        assert!(matches!(msg, ClientMessage::Refresh));
    }

    #[test]
    fn client_op_round_trips() {
        let resource_id = Uuid::new_v4();
        let wire = json!({
            "type": "op",
            "op_type": "update_point",
            "resource_id": resource_id,
            "resource_version": 3,
            "client_op_id": "abc-123",
            "payload": { "name": "新地点" }
        });
        let msg: ClientMessage = serde_json::from_value(wire.clone()).unwrap();
        match &msg {
            ClientMessage::Op {
                op_type,
                resource_id: rid,
                resource_version,
                client_op_id,
                payload,
            } => {
                assert_eq!(op_type, "update_point");
                assert_eq!(*rid, resource_id);
                assert_eq!(*resource_version, 3);
                assert_eq!(client_op_id, "abc-123");
                assert_eq!(payload["name"], "新地点");
            }
            other => panic!("expected Op, got {other:?}"),
        }
        // Re-serializing yields the same tagged shape the frontend expects.
        assert_eq!(serde_json::to_value(&msg).unwrap(), wire);
    }

    #[test]
    fn client_presence_allows_null_focus() {
        let msg: ClientMessage =
            serde_json::from_value(json!({ "type": "presence", "focus": null })).unwrap();
        assert!(matches!(msg, ClientMessage::Presence { focus: None }));
    }

    #[test]
    fn server_user_joined_carries_online_roster() {
        let user_id = Uuid::new_v4();
        let msg = ServerMessage::UserJoined {
            user_id,
            display_name: "Ada".into(),
            users_online: vec![OnlineUser {
                user_id,
                display_name: "Ada".into(),
                focus: None,
                color: "#ff0000".into(),
            }],
        };
        let value = serde_json::to_value(&msg).unwrap();
        assert_eq!(value["type"], "user_joined");
        assert_eq!(value["display_name"], "Ada");
        assert_eq!(value["users_online"][0]["color"], "#ff0000");
    }

    #[test]
    fn server_op_reject_tag_is_snake_case() {
        let msg = ServerMessage::OpReject {
            client_op_id: "op-1".into(),
            op_type: "update_point".into(),
            resource_id: Uuid::new_v4(),
            reason: "version_conflict".into(),
            current: json!({ "resource_version": 5 }),
        };
        assert_eq!(serde_json::to_value(&msg).unwrap()["type"], "op_reject");
    }
}
