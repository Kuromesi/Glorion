use async_trait::async_trait;
use chrono::NaiveDate;
use domain::user_memory::{Memory, MemoryCategory, TravelProfile, UpsertProfileRequest};
use domain::{
    ai_conversation::{AiConversation, AiMessage},
    error::DomainError,
    friend::{FeedEvent, FriendStatus, Friendship, UserSearchResult},
    map::{GeocodeResult, PlaceResult, PoiDetail, ReverseGeocodeResult},
    pagination::{PaginatedResult, PaginationParams},
    plan_connection::{CreateConnectionRequest, PlanConnection},
    plan_member::{MemberRole, MemberStatus, PlanCollaborator, PlanMember},
    plan_operation::{ActionGroup, OpContext},
    plan_point::{CreatePointRequest, PlanPoint, UpdatePointRequest},
    plan_route::{PlanRoute, RouteCalculationResult, RouteMode},
    trip_plan::{CreatePlanRequest, TripPlan, UpdatePlanRequest},
    user::User,
    user_settings::UserSettings,
    weather::WeatherData,
    web_search::WebSearchResult,
};
use uuid::Uuid;

#[async_trait]
pub trait UserRepository: Send + Sync {
    async fn create(
        &self,
        email: &str,
        password_hash: &str,
        display_name: &str,
        status: &str,
    ) -> Result<User, DomainError>;
    async fn find_by_id(&self, id: Uuid) -> Result<Option<User>, DomainError>;
    async fn find_by_email(&self, email: &str) -> Result<Option<User>, DomainError>;
    async fn find_by_phone(&self, phone: &str) -> Result<Option<User>, DomainError>;
    async fn find_by_friend_code(&self, code: &str) -> Result<Option<User>, DomainError>;
    async fn friend_code(&self, id: Uuid) -> Result<Option<String>, DomainError>;
    async fn rotate_friend_code(&self, _id: Uuid) -> Result<Option<String>, DomainError> {
        Err(DomainError::Internal(
            "friend code rotation is not supported".into(),
        ))
    }
    async fn search(&self, term: &str, limit: i64, offset: i64) -> Result<Vec<User>, DomainError>;
    async fn update_profile(
        &self,
        id: Uuid,
        display_name: Option<&str>,
        bio: Option<&str>,
        home_city: Option<&str>,
    ) -> Result<User, DomainError>;
    async fn update_avatar(
        &self,
        _id: Uuid,
        _avatar_url: &str,
    ) -> Result<(User, Option<String>), DomainError> {
        Err(DomainError::Internal(
            "avatar updates are not supported".into(),
        ))
    }
}

/// Minimal write port used by authenticated transports to record user activity.
/// Kept separate from `UserRepository` so auth/profile mocks do not need an
/// unrelated write method and activity failures never affect authentication.
#[async_trait]
pub trait UserActivityRepository: Send + Sync {
    async fn touch_last_seen(&self, user_id: Uuid) -> Result<(), DomainError>;
}

#[async_trait]
pub trait FriendRepository: Send + Sync {
    /// Atomically insert a pending request or accept an opposite pending request.
    async fn send_request(
        &self,
        requester_id: Uuid,
        addressee_id: Uuid,
        source: &str,
    ) -> Result<Friendship, DomainError>;
    async fn find_by_id(
        &self,
        id: Uuid,
        viewer_id: Uuid,
    ) -> Result<Option<Friendship>, DomainError>;
    async fn find_between(
        &self,
        first: Uuid,
        second: Uuid,
    ) -> Result<Option<Friendship>, DomainError>;
    async fn list_accepted(&self, user_id: Uuid) -> Result<Vec<Friendship>, DomainError>;
    async fn list_incoming(&self, user_id: Uuid) -> Result<Vec<Friendship>, DomainError>;
    async fn list_outgoing(&self, user_id: Uuid) -> Result<Vec<Friendship>, DomainError>;
    async fn respond(
        &self,
        id: Uuid,
        addressee_id: Uuid,
        status: FriendStatus,
    ) -> Result<Option<Friendship>, DomainError>;
    async fn delete(&self, id: Uuid, actor_id: Uuid) -> Result<bool, DomainError>;
    async fn list_suggestions(
        &self,
        user_id: Uuid,
        limit: i64,
    ) -> Result<Vec<UserSearchResult>, DomainError>;
    async fn search_users(
        &self,
        _viewer_id: Uuid,
        _display_name: &str,
        _limit: i64,
    ) -> Result<Vec<UserSearchResult>, DomainError> {
        Ok(Vec::new())
    }
    async fn shared_trip_count(&self, first: Uuid, second: Uuid) -> Result<i64, DomainError>;
    async fn mutual_friends(
        &self,
        a: Uuid,
        b: Uuid,
        limit: i64,
    ) -> Result<Vec<domain::friend::MutualFriend>, DomainError>;
    async fn list_feed(&self, user_id: Uuid, limit: i64) -> Result<Vec<FeedEvent>, DomainError>;
}

#[async_trait]
pub trait PlanRepository: Send + Sync {
    async fn create(
        &self,
        owner_id: Uuid,
        req: &CreatePlanRequest,
    ) -> Result<TripPlan, DomainError>;
    async fn find_by_id(&self, id: Uuid) -> Result<Option<TripPlan>, DomainError>;
    async fn list_by_owner(
        &self,
        owner_id: Uuid,
        params: &PaginationParams,
    ) -> Result<PaginatedResult<TripPlan>, DomainError>;
    async fn update(
        &self,
        id: Uuid,
        req: &UpdatePlanRequest,
        ctx: &OpContext,
    ) -> Result<TripPlan, DomainError>;
    async fn list_public(
        &self,
        params: &PaginationParams,
        city: Option<&str>,
    ) -> Result<PaginatedResult<TripPlan>, DomainError>;
    /// Overwrite the plan's derived cities set. Called by PointService after any
    /// point mutation. Does not bump resource_version.
    async fn update_cities(&self, plan_id: Uuid, cities: &[String]) -> Result<(), DomainError>;
    async fn soft_delete(&self, id: Uuid, ctx: &OpContext) -> Result<(), DomainError>;
    async fn list_by_owner_visibility(
        &self,
        owner_id: Uuid,
        visibilities: &[domain::trip_plan::PlanVisibility],
    ) -> Result<Vec<domain::trip_plan::TripPlan>, DomainError>;
    /// Restore a plan's business columns from an undo snapshot. Does NOT write
    /// to `plan_operations`; the caller (UndoService) records the inverse op
    /// itself. Bumps `resource_version`, clears `deleted_at`, returns the new row.
    async fn restore_plan(
        &self,
        plan_id: Uuid,
        snapshot: &serde_json::Value,
    ) -> Result<TripPlan, DomainError>;
}

#[async_trait]
pub trait PointRepository: Send + Sync {
    async fn create(
        &self,
        plan_id: Uuid,
        created_by: Uuid,
        req: &CreatePointRequest,
        ctx: &OpContext,
    ) -> Result<PlanPoint, DomainError>;
    async fn create_many(
        &self,
        plan_id: Uuid,
        created_by: Uuid,
        reqs: &[CreatePointRequest],
        ctx: &OpContext,
    ) -> Result<Vec<PlanPoint>, DomainError>;
    async fn list_by_plan(&self, plan_id: Uuid) -> Result<Vec<PlanPoint>, DomainError>;
    /// Update a point. When `client_version` is `Some`, the write is guarded by
    /// `resource_version = client_version` (optimistic lock) and a mismatch/absent
    /// row yields `DomainError::VersionConflict`; when `None`, no version predicate
    /// is applied. `resource_version` is bumped on every successful write.
    async fn update(
        &self,
        plan_id: Uuid,
        point_id: Uuid,
        req: &UpdatePointRequest,
        client_version: Option<i32>,
        ctx: &OpContext,
    ) -> Result<PlanPoint, DomainError>;
    async fn append_photos(
        &self,
        plan_id: Uuid,
        point_id: Uuid,
        urls: &[String],
        ctx: &OpContext,
    ) -> Result<PlanPoint, DomainError>;
    async fn delete(
        &self,
        plan_id: Uuid,
        point_id: Uuid,
        ctx: &OpContext,
    ) -> Result<(), DomainError>;
    async fn reorder(
        &self,
        plan_id: Uuid,
        ordered_ids: &[Uuid],
        ctx: &OpContext,
    ) -> Result<(), DomainError>;
    /// Restore a point's business columns from an undo snapshot. Does NOT write
    /// to `plan_operations`. Bumps `resource_version`, clears `deleted_at`,
    /// returns the new row.
    async fn restore_point(
        &self,
        plan_id: Uuid,
        point_id: Uuid,
        snapshot: &serde_json::Value,
    ) -> Result<PlanPoint, DomainError>;
    /// Soft-delete a point as part of an undo action (inverse of create). Does
    /// NOT write to `plan_operations`. Bumps `resource_version`.
    async fn remove_point_for_undo(&self, plan_id: Uuid, point_id: Uuid)
    -> Result<(), DomainError>;
}

#[async_trait]
pub trait WeatherProvider: Send + Sync {
    async fn get_weather(&self, lat: f64, lng: f64) -> Result<WeatherData, DomainError>;
}

#[async_trait]
pub trait MapProvider: Send + Sync {
    async fn search_places(
        &self,
        keyword: &str,
        city: &str,
    ) -> Result<Vec<PlaceResult>, DomainError>;
    async fn poi_detail(&self, poi_id: &str) -> Result<PoiDetail, DomainError>;
    async fn geocode(&self, address: &str) -> Result<Vec<GeocodeResult>, DomainError>;
    async fn reverse_geocode(
        &self,
        longitude: f64,
        latitude: f64,
    ) -> Result<ReverseGeocodeResult, DomainError>;
    async fn calculate_route(
        &self,
        origin: (f64, f64),
        destination: (f64, f64),
        waypoints: &[(f64, f64)],
        mode: RouteMode,
    ) -> Result<RouteCalculationResult, DomainError>;
}

#[async_trait]
pub trait WebSearchProvider: Send + Sync {
    async fn search(
        &self,
        query: &str,
        max_results: u32,
    ) -> Result<Vec<WebSearchResult>, DomainError>;
}

#[async_trait]
pub trait RouteRepository: Send + Sync {
    async fn save(
        &self,
        plan_id: Uuid,
        day_index: i32,
        mode: RouteMode,
        result: &RouteCalculationResult,
        raw: &serde_json::Value,
    ) -> Result<PlanRoute, DomainError>;
    async fn find_by_plan(&self, plan_id: Uuid) -> Result<Vec<PlanRoute>, DomainError>;
    async fn delete_by_plan_day(&self, plan_id: Uuid, day_index: i32) -> Result<(), DomainError>;
}

#[async_trait]
pub trait MemberRepository: Send + Sync {
    async fn invite(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        role: MemberRole,
        invited_by: Uuid,
    ) -> Result<PlanMember, DomainError>;
    async fn find_by_id(&self, id: Uuid) -> Result<Option<PlanMember>, DomainError>;
    async fn list_by_plan(&self, plan_id: Uuid) -> Result<Vec<PlanMember>, DomainError>;
    /// Accepted members of the plan as privacy-safe collaborators (no email or
    /// invite metadata). Excludes the owner, who has no member row; callers add
    /// the owner separately.
    async fn list_accepted_collaborators(
        &self,
        plan_id: Uuid,
    ) -> Result<Vec<PlanCollaborator>, DomainError>;
    async fn update_status(&self, id: Uuid, status: MemberStatus) -> Result<(), DomainError>;
    /// Update role and/or status in a single statement so the two never land in a
    /// partially-applied state. `None` fields are left unchanged.
    async fn update_role_status(
        &self,
        id: Uuid,
        role: Option<MemberRole>,
        status: Option<MemberStatus>,
    ) -> Result<(), DomainError>;
    async fn delete(&self, id: Uuid) -> Result<(), DomainError>;
    async fn find_membership(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
    ) -> Result<Option<PlanMember>, DomainError>;
    /// Plans the user can access via an accepted membership, each paired with the
    /// role that grants access. Excludes plans the user owns (those come from
    /// `PlanRepository::list_by_owner`).
    async fn list_plans_for_user(
        &self,
        user_id: Uuid,
    ) -> Result<Vec<(TripPlan, MemberRole)>, DomainError>;
}

#[async_trait]
pub trait ConnectionRepository: Send + Sync {
    async fn create(
        &self,
        plan_id: Uuid,
        created_by: Uuid,
        req: &CreateConnectionRequest,
        ctx: &OpContext,
    ) -> Result<PlanConnection, DomainError>;
    async fn list_by_plan(&self, plan_id: Uuid) -> Result<Vec<PlanConnection>, DomainError>;
    /// Update a connection's mode. When `client_version` is `Some`, the write is
    /// guarded by `resource_version = client_version` (optimistic lock) and a
    /// mismatch/absent row yields `DomainError::VersionConflict`; when `None`, no
    /// version predicate is applied. `resource_version` is bumped on success.
    async fn update_mode(
        &self,
        plan_id: Uuid,
        id: Uuid,
        mode: &str,
        client_version: Option<i32>,
        ctx: &OpContext,
    ) -> Result<PlanConnection, DomainError>;
    async fn delete(&self, plan_id: Uuid, id: Uuid, ctx: &OpContext) -> Result<(), DomainError>;
    /// Restore a connection's business columns from an undo snapshot. Does NOT
    /// write to `plan_operations`. Bumps `resource_version`, clears `deleted_at`,
    /// returns the new row.
    async fn restore_connection(
        &self,
        plan_id: Uuid,
        id: Uuid,
        snapshot: &serde_json::Value,
    ) -> Result<PlanConnection, DomainError>;
    /// Soft-delete a connection as part of an undo action (inverse of create).
    /// Does NOT write to `plan_operations`. Bumps `resource_version`.
    async fn remove_connection_for_undo(&self, plan_id: Uuid, id: Uuid) -> Result<(), DomainError>;
}

#[async_trait]
pub trait RatingRepository: Send + Sync {
    async fn upsert(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        score: i32,
    ) -> Result<domain::rating::Rating, DomainError>;
    async fn get_average(&self, plan_id: Uuid) -> Result<Option<f64>, DomainError>;
}

#[async_trait]
pub trait CommentRepository: Send + Sync {
    async fn create(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        content: &str,
    ) -> Result<domain::comment::Comment, DomainError>;
    async fn find_by_id(&self, id: Uuid) -> Result<Option<domain::comment::Comment>, DomainError>;
    async fn list_by_plan(
        &self,
        plan_id: Uuid,
        params: &PaginationParams,
    ) -> Result<PaginatedResult<domain::comment::Comment>, DomainError>;
    async fn delete(&self, id: Uuid) -> Result<(), DomainError>;
}

#[async_trait]
pub trait SettingsRepository: Send + Sync {
    async fn get(&self, user_id: Uuid) -> Result<Option<UserSettings>, DomainError>;
    async fn upsert(
        &self,
        user_id: Uuid,
        default_model: &str,
        ai_memory_enabled: bool,
    ) -> Result<UserSettings, DomainError>;
}

#[async_trait]
pub trait ConversationRepository: Send + Sync {
    async fn create(
        &self,
        user_id: Uuid,
        plan_id: Option<Uuid>,
        conv_type: &str,
        model: &str,
    ) -> Result<AiConversation, DomainError>;
    async fn find_by_id(&self, id: Uuid) -> Result<Option<AiConversation>, DomainError>;
    async fn list_by_user(
        &self,
        user_id: Uuid,
        limit: i64,
    ) -> Result<Vec<AiConversation>, DomainError>;
    async fn find_by_plan(
        &self,
        user_id: Uuid,
        plan_id: Uuid,
        conv_type: &str,
    ) -> Result<Option<AiConversation>, DomainError>;
    async fn delete(&self, id: Uuid) -> Result<(), DomainError>;
    async fn update_summary(&self, id: Uuid, summary: Option<&str>) -> Result<(), DomainError>;
}

#[async_trait]
pub trait TravelProfileRepository: Send + Sync {
    async fn get(&self, user_id: Uuid) -> Result<Option<TravelProfile>, DomainError>;
    async fn upsert(
        &self,
        user_id: Uuid,
        patch: &UpsertProfileRequest,
    ) -> Result<TravelProfile, DomainError>;
}

#[async_trait]
pub trait MemoryRepository: Send + Sync {
    async fn save(
        &self,
        user_id: Uuid,
        category: &str,
        content: &str,
        tags: &[String],
        source: &str,
        confidence: f32,
    ) -> Result<Memory, DomainError>;
    async fn list_by_user(
        &self,
        user_id: Uuid,
        category: Option<MemoryCategory>,
    ) -> Result<Vec<Memory>, DomainError>;
    async fn count_by_user(&self, user_id: Uuid) -> Result<i64, DomainError>;
    async fn update(
        &self,
        id: Uuid,
        user_id: Uuid,
        content: &str,
        tags: &[String],
    ) -> Result<Memory, DomainError>;
    async fn delete(&self, id: Uuid, user_id: Uuid) -> Result<(), DomainError>;
}

/// 记忆检索抽象。MVP 用 KeywordMemorySearch；未来加 VectorMemorySearch 实现同 trait 即可，
/// recall_memory 工具与 build_preamble 均无需改动。
#[async_trait]
pub trait MemorySearch: Send + Sync {
    async fn search(
        &self,
        user_id: Uuid,
        query: &str,
        categories: Option<Vec<MemoryCategory>>,
        limit: i64,
    ) -> Result<Vec<Memory>, DomainError>;
}

#[async_trait]
pub trait MessageRepository: Send + Sync {
    /// Persist one conversation turn (user message + assistant reply) atomically,
    /// bumping the conversation's message_count. All-or-nothing to avoid orphaned
    /// messages and count drift.
    async fn record_turn(
        &self,
        conversation_id: Uuid,
        user_content: &str,
        assistant_content: &str,
        assistant_tool_calls: Option<&serde_json::Value>,
    ) -> Result<(), DomainError>;
    async fn list_by_conversation(
        &self,
        conversation_id: Uuid,
    ) -> Result<Vec<AiMessage>, DomainError>;
}

#[async_trait]
#[allow(clippy::too_many_arguments)]
pub trait CustomModelRepository: Send + Sync {
    async fn list_by_user(
        &self,
        user_id: Uuid,
    ) -> Result<Vec<domain::custom_model::CustomModel>, DomainError>;
    async fn find_by_id(
        &self,
        id: Uuid,
        user_id: Uuid,
    ) -> Result<Option<domain::custom_model::CustomModel>, DomainError>;
    async fn create(
        &self,
        user_id: Uuid,
        model_id: &str,
        display_name: Option<&str>,
        api_format: &str,
        base_url: Option<&str>,
        encrypted_key: &[u8],
        key_hint: &str,
    ) -> Result<domain::custom_model::CustomModel, DomainError>;
    async fn update(
        &self,
        id: Uuid,
        user_id: Uuid,
        model_id: Option<&str>,
        display_name: Option<Option<&str>>,
        api_format: Option<&str>,
        base_url: Option<Option<&str>>,
        encrypted_key: Option<&[u8]>,
        key_hint: Option<&str>,
    ) -> Result<domain::custom_model::CustomModel, DomainError>;
    async fn delete(&self, id: Uuid, user_id: Uuid) -> Result<(), DomainError>;
    async fn find_encrypted_key(
        &self,
        id: Uuid,
        user_id: Uuid,
    ) -> Result<Option<Vec<u8>>, DomainError>;
}

#[async_trait]
pub trait SystemSettingsRepository: Send + Sync {
    /// Return the stored bool for `key`, or `default` when the key is absent.
    async fn get_bool(&self, key: &str, default: bool) -> Result<bool, DomainError>;
    /// Upsert `key` = `value`.
    async fn set_bool(&self, key: &str, value: bool) -> Result<(), DomainError>;
}

#[derive(Debug, Clone)]
pub struct AdminStats {
    pub total_users: i64,
    pub new_users_this_week: i64,
    pub total_plans: i64,
    pub public_plans: i64,
    pub ai_calls_today: i64,
    pub custom_models: i64,
}

#[async_trait]
pub trait AdminRepository: Send + Sync {
    async fn stats(&self) -> Result<AdminStats, DomainError>;
    async fn list_users(
        &self,
        search: Option<&str>,
        limit: i64,
        offset: i64,
    ) -> Result<Vec<User>, DomainError>;
    async fn count_users(&self, search: Option<&str>) -> Result<i64, DomainError>;
    async fn update_user_role_status(
        &self,
        id: Uuid,
        role: Option<&str>,
        status: Option<&str>,
    ) -> Result<User, DomainError>;
}

// ── Audit Logs ──

#[derive(Debug, Clone, serde::Serialize)]
pub struct AuditLogEntry {
    pub id: Uuid,
    pub actor_user_id: Option<Uuid>,
    pub actor_type: String,
    pub actor_name: String,
    pub action: String,
    pub target_type: String,
    pub target_id: Option<String>,
    pub target_name: Option<String>,
    pub metadata: serde_json::Value,
    pub created_at: chrono::DateTime<chrono::Utc>,
}

#[async_trait]
pub trait AuditLogRepository: Send + Sync {
    async fn list(
        &self,
        search: Option<&str>,
        action: Option<&str>,
        limit: i64,
        offset: i64,
    ) -> Result<Vec<AuditLogEntry>, DomainError>;
    async fn count(&self, search: Option<&str>, action: Option<&str>) -> Result<i64, DomainError>;
    async fn insert(&self, entry: &AuditLogEntry) -> Result<(), DomainError>;
}

// ── App Logs (in-memory ring buffer) ──

#[derive(Debug, Clone, serde::Serialize)]
pub struct AppLogEntry {
    pub timestamp: String,
    pub level: String,
    pub module: String,
    pub message: String,
}

#[async_trait]
pub trait AiUsageRepository: Send + Sync {
    /// Atomically bump today's counter and return the post-increment value.
    async fn increment_and_get(&self, user_id: Uuid, day: NaiveDate) -> Result<i32, DomainError>;
}

// ── Undo Transactional Apply ──

use domain::plan_operation::EntityType;

#[derive(Debug, Clone)]
pub enum UndoTxApply {
    Restore(serde_json::Value),
    Remove,
}

#[derive(Debug, Clone)]
pub struct UndoTxOp {
    pub op_row_id: Uuid,
    pub entity_type: EntityType,
    pub entity_id: Uuid,
    /// Some(v): in-tx verify current LIVE version == v, else VersionConflict.
    /// None: skip verify (entity legitimately absent).
    pub expected_version: Option<i32>,
    pub apply: UndoTxApply,
}

#[async_trait]
pub trait UndoTxRepository: Send + Sync {
    /// Single DB transaction, all-or-nothing:
    /// 1. For each op with expected_version=Some(v): SELECT the entity row FOR UPDATE
    ///    (live only, deleted_at IS NULL) and if its resource_version != v (or it's
    ///    absent), roll back and return DomainError::Conflict("stale_undo").
    /// 2. Apply each op in the given order (restore/remove + cascade + endpoint skip).
    /// 3. For each RESTORE op, UPDATE plan_operations SET expected_version = new version.
    /// 4. If recompute_cities: derive from live points, UPDATE trip_plans, push Plan Upsert.
    /// 5. UPDATE plan_operations SET status=new_status, undo_seq=$undo_seq WHERE action_id=$action_id.
    /// 6. commit. Any error → rollback. Return collected EntityChanges.
    async fn commit_action(
        &self,
        plan_id: Uuid,
        action_id: Uuid,
        ops: Vec<UndoTxOp>,
        new_status: &str,
        undo_seq: Option<i64>,
        recompute_cities: bool,
    ) -> Result<Vec<domain::plan_operation::EntityChange>, DomainError>;
}

// ── Operation Log (undo/redo read side) ──

#[async_trait]
pub trait OperationLogRepository: Send + Sync {
    /// Top of the user's undo stack: the most recent `action_id` whose rows are
    /// all `status='applied'`, excluding plan-delete actions. Returns the full
    /// action group ordered by `seq` ascending, or `None` when nothing is
    /// undoable.
    async fn undo_target(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
    ) -> Result<Option<ActionGroup>, DomainError>;
    /// Top of the user's redo stack: the most recent `action_id` whose rows are
    /// all `status='undone'`, ordered by `undo_seq` descending. Returns `None`
    /// when nothing is redoable.
    async fn redo_target(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
    ) -> Result<Option<ActionGroup>, DomainError>;
    /// Flip an entire action group to `status='undone'` and stamp every row with
    /// the same `undo_seq` (allocated via `next_undo_seq`).
    async fn mark_undone(&self, action_id: Uuid, undo_seq: i64) -> Result<(), DomainError>;
    /// Flip an entire action group back to `status='applied'` and clear
    /// `undo_seq`.
    async fn mark_applied(&self, action_id: Uuid) -> Result<(), DomainError>;
    /// After a new forward edit, invalidate the user's redo history by marking
    /// every `status='undone'` row for this `(plan_id, actor_user_id)` as
    /// `'obsolete'`.
    async fn mark_user_undone_obsolete(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
    ) -> Result<(), DomainError>;
    async fn can_undo(&self, plan_id: Uuid, user_id: Uuid) -> Result<bool, DomainError>;
    async fn can_redo(&self, plan_id: Uuid, user_id: Uuid) -> Result<bool, DomainError>;
    /// Monotonically increasing undo sequence number scoped to a plan. Uses
    /// `SELECT COALESCE(MAX(undo_seq),0)+1 FROM plan_operations WHERE plan_id=$1`.
    async fn next_undo_seq(&self, plan_id: Uuid) -> Result<i64, DomainError>;
    /// Re-stamp an existing op-log row's `expected_version` after the undo
    /// engine has restored the entity. Used by UndoService to re-prove the
    /// version it recorded at record time matches the freshly-restored row.
    async fn set_expected_version(&self, op_row_id: Uuid, version: i32) -> Result<(), DomainError>;
}
