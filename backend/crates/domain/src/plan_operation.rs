use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

/// Who produced an operation. `Ai` means the AI agent made the change on behalf
/// of `actor_user_id` — the human who triggered the AI turn owns the undo stack.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ActorKind {
    User,
    Ai,
}

impl ActorKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            ActorKind::User => "user",
            ActorKind::Ai => "ai",
        }
    }
    pub fn from_str(s: &str) -> Option<Self> {
        match s {
            "user" => Some(ActorKind::User),
            "ai" => Some(ActorKind::Ai),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EntityType {
    Plan,
    Point,
    Connection,
}

impl EntityType {
    pub fn as_str(&self) -> &'static str {
        match self {
            EntityType::Plan => "plan",
            EntityType::Point => "point",
            EntityType::Connection => "connection",
        }
    }
    pub fn from_str(s: &str) -> Option<Self> {
        match s {
            "plan" => Some(EntityType::Plan),
            "point" => Some(EntityType::Point),
            "connection" => Some(EntityType::Connection),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpKind {
    Create,
    Update,
    Delete,
}

impl OpKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            OpKind::Create => "create",
            OpKind::Update => "update",
            OpKind::Delete => "delete",
        }
    }
    pub fn from_str(s: &str) -> Option<Self> {
        match s {
            "create" => Some(OpKind::Create),
            "update" => Some(OpKind::Update),
            "delete" => Some(OpKind::Delete),
            _ => None,
        }
    }
}

/// Ambient context for one logical edit action. Every mutation performed as part
/// of the same user action shares one `action_id`, so undo reverts them together.
#[derive(Debug, Clone, Copy)]
pub struct OpContext {
    pub action_id: Uuid,
    pub actor_user_id: Uuid,
    pub actor_kind: ActorKind,
}

impl OpContext {
    pub fn new(actor_user_id: Uuid, actor_kind: ActorKind) -> Self {
        Self {
            action_id: Uuid::new_v4(),
            actor_user_id,
            actor_kind,
        }
    }
    pub fn with_action_id(action_id: Uuid, actor_user_id: Uuid, actor_kind: ActorKind) -> Self {
        Self {
            action_id,
            actor_user_id,
            actor_kind,
        }
    }
}

/// One recorded entity mutation, appended atomically with the change it describes.
/// `before=None` means the entity did not exist (a create); `after=None` means it
/// was removed (a delete). Undo restores `before`; redo restores `after`.
#[derive(Debug, Clone)]
pub struct NewOperation {
    pub plan_id: Uuid,
    pub action_id: Uuid,
    pub actor_user_id: Uuid,
    pub actor_kind: ActorKind,
    pub entity_type: EntityType,
    pub entity_id: Uuid,
    pub op_kind: OpKind,
    pub before: Option<Value>,
    pub after: Option<Value>,
    pub expected_version: Option<i32>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn actor_kind_str_round_trips() {
        assert_eq!(ActorKind::User.as_str(), "user");
        assert_eq!(ActorKind::Ai.as_str(), "ai");
        assert_eq!(ActorKind::from_str("ai"), Some(ActorKind::Ai));
        assert_eq!(ActorKind::from_str("nope"), None);
    }

    #[test]
    fn entity_and_op_kind_str_round_trip() {
        assert_eq!(EntityType::Point.as_str(), "point");
        assert_eq!(EntityType::from_str("connection"), Some(EntityType::Connection));
        assert_eq!(OpKind::Delete.as_str(), "delete");
        assert_eq!(OpKind::from_str("create"), Some(OpKind::Create));
    }

    #[test]
    fn op_context_new_generates_distinct_action_ids() {
        let user = uuid::Uuid::new_v4();
        let a = OpContext::new(user, ActorKind::User);
        let b = OpContext::new(user, ActorKind::User);
        assert_ne!(a.action_id, b.action_id);
        assert_eq!(a.actor_user_id, user);
        assert_eq!(a.actor_kind, ActorKind::User);
    }
}
