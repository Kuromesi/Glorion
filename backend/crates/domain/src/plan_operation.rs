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
    pub fn parse(s: &str) -> Option<Self> {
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
    pub fn parse(s: &str) -> Option<Self> {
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
    pub fn parse(s: &str) -> Option<Self> {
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

// ---------------------------------------------------------------------------
// Read-side types consumed by the undo/redo engine (Phase 2)
// ---------------------------------------------------------------------------

/// A persisted operation row as loaded from storage. Mirrors `NewOperation` but
/// adds the row `id` and monotonically increasing `seq` within an action so the
/// undo engine can replay rows in deterministic order.
#[derive(Debug, Clone)]
pub struct OperationRow {
    pub id: Uuid,
    pub action_id: Uuid,
    pub seq: i64,
    pub actor_user_id: Uuid,
    pub entity_type: EntityType,
    pub entity_id: Uuid,
    pub op_kind: OpKind,
    pub before: Option<Value>,
    pub after: Option<Value>,
    pub expected_version: Option<i32>,
}

/// All operations belonging to one logical user action. Rows MUST be ordered by
/// `seq` ascending; the undo engine relies on this invariant when computing
/// inverse changes.
#[derive(Debug, Clone)]
pub struct ActionGroup {
    pub action_id: Uuid,
    pub actor_user_id: Uuid,
    pub rows: Vec<OperationRow>,
}

/// The materialised effect of undoing (or redoing) a single entity. `Upsert`
/// carries the restored JSON snapshot; `Remove` signals the entity should be
/// deleted.
#[derive(Debug, Clone)]
pub enum EntityChangeKind {
    Upsert(Value),
    Remove,
}

/// One entity-level change produced by the undo/redo engine.
#[derive(Debug, Clone)]
pub struct EntityChange {
    pub entity_type: EntityType,
    pub entity_id: Uuid,
    pub kind: EntityChangeKind,
}

/// Outcome returned by the undo/redo engine after applying an action reversal.
/// `changes` lists every entity mutation performed; `can_undo` / `can_redo`
/// describe whether further navigation in either direction is possible.
#[derive(Debug, Clone)]
pub struct UndoOutcome {
    pub changes: Vec<EntityChange>,
    pub can_undo: bool,
    pub can_redo: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn actor_kind_str_round_trips() {
        assert_eq!(ActorKind::User.as_str(), "user");
        assert_eq!(ActorKind::Ai.as_str(), "ai");
        assert_eq!(ActorKind::parse("ai"), Some(ActorKind::Ai));
        assert_eq!(ActorKind::parse("nope"), None);
    }

    #[test]
    fn entity_and_op_kind_str_round_trip() {
        assert_eq!(EntityType::Point.as_str(), "point");
        assert_eq!(
            EntityType::parse("connection"),
            Some(EntityType::Connection)
        );
        assert_eq!(OpKind::Delete.as_str(), "delete");
        assert_eq!(OpKind::parse("create"), Some(OpKind::Create));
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

    #[test]
    fn action_group_preserves_row_order() {
        let a = Uuid::new_v4();
        let rows = vec![
            OperationRow {
                id: Uuid::new_v4(),
                action_id: a,
                seq: 5,
                actor_user_id: a,
                entity_type: EntityType::Point,
                entity_id: Uuid::new_v4(),
                op_kind: OpKind::Update,
                before: Some(serde_json::json!({"x":1})),
                after: Some(serde_json::json!({"x":2})),
                expected_version: Some(3),
            },
            OperationRow {
                id: Uuid::new_v4(),
                action_id: a,
                seq: 6,
                actor_user_id: a,
                entity_type: EntityType::Connection,
                entity_id: Uuid::new_v4(),
                op_kind: OpKind::Delete,
                before: Some(serde_json::json!({})),
                after: None,
                expected_version: None,
            },
        ];
        let g = ActionGroup {
            action_id: a,
            actor_user_id: a,
            rows,
        };
        assert_eq!(g.rows[0].seq, 5);
        assert_eq!(g.rows[1].op_kind, OpKind::Delete);
    }
}
