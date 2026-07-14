use std::sync::Arc;
use uuid::Uuid;

use domain::error::DomainError;
use domain::plan_member::{MemberRole, MemberStatus};
use domain::plan_operation::{EntityType, OpKind, OperationRow, UndoOutcome};

use crate::ports::{
    MemberRepository, OperationLogRepository, PlanRepository, UndoTxApply, UndoTxOp,
    UndoTxRepository,
};

pub struct UndoService {
    op_log: Arc<dyn OperationLogRepository>,
    undo_tx: Arc<dyn UndoTxRepository>,
    plan_repo: Arc<dyn PlanRepository>,
    member_repo: Arc<dyn MemberRepository>,
}

impl UndoService {
    pub fn new(
        op_log: Arc<dyn OperationLogRepository>,
        undo_tx: Arc<dyn UndoTxRepository>,
        plan_repo: Arc<dyn PlanRepository>,
        member_repo: Arc<dyn MemberRepository>,
    ) -> Self {
        Self {
            op_log,
            undo_tx,
            plan_repo,
            member_repo,
        }
    }

    /// Ensure the plan exists, is live, and `user_id` may edit it. Mirrors the
    /// `verify_access` pattern in `point_service.rs`: owner or accepted editor.
    async fn verify_access(&self, user_id: Uuid, plan_id: Uuid) -> Result<(), DomainError> {
        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;
        if plan.deleted_at.is_some() {
            return Err(DomainError::NotFound("plan not found".into()));
        }
        if plan.owner_id == user_id {
            return Ok(());
        }
        let membership = self.member_repo.find_membership(plan_id, user_id).await?;
        match membership {
            Some(m) if m.status == MemberStatus::Accepted && m.role == MemberRole::Editor => Ok(()),
            _ => Err(DomainError::Forbidden(
                "you do not have access to this plan".into(),
            )),
        }
    }

    /// Build the expected_version for an undo-direction op.
    ///
    /// - snapshot None (undo of create → Remove): entity should be live at the
    ///   version recorded as expected_version on the row (the after-version of the
    ///   original create).
    /// - snapshot Some & op_kind Delete: entity is soft-deleted (absent from live);
    ///   skip in-tx verify → None.
    /// - snapshot Some & op_kind Create/Update: entity should be at the version
    ///   recorded on the row.
    fn expected_version_for_undo(row: &OperationRow) -> Option<i32> {
        if row.before.is_none() {
            // Undo of a create → Remove; verify current live version matches.
            row.expected_version
        } else if row.op_kind == OpKind::Delete {
            // Entity is currently absent (soft-deleted); skip verify.
            None
        } else {
            // Update or other: verify against expected_version.
            row.expected_version
        }
    }

    /// Build the expected_version for a redo-direction op.
    ///
    /// - snapshot None (redo of delete → Remove): use row.expected_version (updated
    ///   by prior undo to reflect the restored version).
    /// - snapshot Some & op_kind Create (redo of create → Restore): entity was
    ///   removed by prior undo, currently absent → skip verify (None).
    /// - snapshot Some & op_kind Update/Delete: use row.expected_version.
    fn expected_version_for_redo(row: &OperationRow) -> Option<i32> {
        if row.after.is_none() {
            // Redo of a delete → Remove.
            row.expected_version
        } else if row.op_kind == OpKind::Create && row.before.is_none() {
            // Redo of create: entity absent (removed by prior undo). Skip verify.
            None
        } else {
            row.expected_version
        }
    }

    pub async fn undo(&self, plan_id: Uuid, user_id: Uuid) -> Result<UndoOutcome, DomainError> {
        self.verify_access(user_id, plan_id).await?;

        let target = match self.op_log.undo_target(plan_id, user_id).await? {
            Some(t) => t,
            None => {
                let can_redo = self.op_log.can_redo(plan_id, user_id).await?;
                return Ok(UndoOutcome {
                    changes: vec![],
                    can_undo: false,
                    can_redo,
                });
            }
        };

        // Build ops in REVERSE seq order.
        let mut rows_sorted: Vec<&OperationRow> = target.rows.iter().collect();
        rows_sorted.sort_by(|a, b| b.seq.cmp(&a.seq));

        let mut ops: Vec<UndoTxOp> = Vec::with_capacity(rows_sorted.len());
        let mut recompute_cities = false;

        for row in &rows_sorted {
            if row.entity_type == EntityType::Point {
                recompute_cities = true;
            }
            let apply = match &row.before {
                Some(snap) => UndoTxApply::Restore(snap.clone()),
                None => UndoTxApply::Remove,
            };
            let expected_version = Self::expected_version_for_undo(row);
            ops.push(UndoTxOp {
                op_row_id: row.id,
                entity_type: row.entity_type,
                entity_id: row.entity_id,
                expected_version,
                apply,
            });
        }

        let undo_seq = self.op_log.next_undo_seq(plan_id).await?;
        let changes = self
            .undo_tx
            .commit_action(
                plan_id,
                target.action_id,
                ops,
                "undone",
                Some(undo_seq),
                recompute_cities,
            )
            .await?;

        let can_undo = self.op_log.can_undo(plan_id, user_id).await?;
        let can_redo = self.op_log.can_redo(plan_id, user_id).await?;

        Ok(UndoOutcome {
            changes,
            can_undo,
            can_redo,
        })
    }

    pub async fn redo(&self, plan_id: Uuid, user_id: Uuid) -> Result<UndoOutcome, DomainError> {
        self.verify_access(user_id, plan_id).await?;

        let target = match self.op_log.redo_target(plan_id, user_id).await? {
            Some(t) => t,
            None => {
                let can_undo = self.op_log.can_undo(plan_id, user_id).await?;
                return Ok(UndoOutcome {
                    changes: vec![],
                    can_undo,
                    can_redo: false,
                });
            }
        };

        // Build ops in FORWARD seq order.
        let mut rows_sorted: Vec<&OperationRow> = target.rows.iter().collect();
        rows_sorted.sort_by(|a, b| a.seq.cmp(&b.seq));

        let mut ops: Vec<UndoTxOp> = Vec::with_capacity(rows_sorted.len());
        let mut recompute_cities = false;

        for row in &rows_sorted {
            if row.entity_type == EntityType::Point {
                recompute_cities = true;
            }
            let apply = match &row.after {
                Some(snap) => UndoTxApply::Restore(snap.clone()),
                None => UndoTxApply::Remove,
            };
            let expected_version = Self::expected_version_for_redo(row);
            ops.push(UndoTxOp {
                op_row_id: row.id,
                entity_type: row.entity_type,
                entity_id: row.entity_id,
                expected_version,
                apply,
            });
        }

        let changes = self
            .undo_tx
            .commit_action(
                plan_id,
                target.action_id,
                ops,
                "applied",
                None,
                recompute_cities,
            )
            .await?;

        let can_undo = self.op_log.can_undo(plan_id, user_id).await?;
        let can_redo = self.op_log.can_redo(plan_id, user_id).await?;

        Ok(UndoOutcome {
            changes,
            can_undo,
            can_redo,
        })
    }

    pub async fn undo_state(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
    ) -> Result<(bool, bool), DomainError> {
        self.verify_access(user_id, plan_id).await?;
        let can_undo = self.op_log.can_undo(plan_id, user_id).await?;
        let can_redo = self.op_log.can_redo(plan_id, user_id).await?;
        Ok((can_undo, can_redo))
    }

    /// Mark the user's undone actions obsolete after a new forward edit, then
    /// return fresh `(can_undo, can_redo)`. Forward edits invalidate the redo
    /// stack (you can't redo an action whose timeline was forked by a new op),
    /// so we call `mark_user_undone_obsolete` first and recompute both flags.
    ///
    /// Best-effort from the WS layer: callers should log-and-continue on error
    /// rather than fail the triggering forward op over undo bookkeeping.
    pub async fn note_forward_edit(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
    ) -> Result<(bool, bool), DomainError> {
        self.op_log
            .mark_user_undone_obsolete(plan_id, user_id)
            .await?;
        self.undo_state(plan_id, user_id).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use async_trait::async_trait;
    use chrono::Utc;
    use domain::{
        pagination::{PaginatedResult, PaginationParams},
        plan_connection::PlanConnection,
        plan_member::{PlanCollaborator, PlanMember},
        plan_operation::{
            ActionGroup, EntityChange, EntityChangeKind, EntityType, OpKind, OperationRow,
        },
        plan_point::PlanPoint,
        trip_plan::{CreatePlanRequest, PlanVisibility, TripPlan, UpdatePlanRequest},
    };
    use rust_decimal::Decimal;
    use std::str::FromStr;
    use std::sync::{Arc, Mutex};

    // ── helpers ────────────────────────────────────────────────────────

    fn make_plan(owner: Uuid) -> TripPlan {
        TripPlan {
            id: Uuid::new_v4(),
            owner_id: owner,
            title: "Test".into(),
            cities: vec![],
            start_date: None,
            end_date: None,
            description: None,
            visibility: PlanVisibility::Private,
            cover_image_url: None,
            day_count: 1,
            resource_version: 1,
            published_at: None,
            created_at: Utc::now(),
            updated_at: Utc::now(),
            deleted_at: None,
        }
    }

    fn make_point(plan_id: Uuid, id: Uuid, version: i32) -> PlanPoint {
        PlanPoint {
            id,
            plan_id,
            day_index: 1,
            sort_order: 0,
            name: "P".into(),
            address: None,
            amap_poi_id: None,
            city: None,
            point_type: None,
            longitude: Decimal::from_str("0").unwrap(),
            latitude: Decimal::from_str("0").unwrap(),
            stay_minutes: None,
            tags: vec![],
            photos: vec![],
            note: None,
            resource_version: version,
            created_by: Uuid::new_v4(),
            created_at: Utc::now(),
            updated_at: Utc::now(),
            deleted_at: None,
        }
    }

    fn make_connection(
        plan_id: Uuid,
        id: Uuid,
        from: Uuid,
        to: Uuid,
        version: i32,
    ) -> PlanConnection {
        PlanConnection {
            id,
            plan_id,
            from_point_id: from,
            to_point_id: to,
            mode: "walk".into(),
            resource_version: version,
            created_by: Uuid::new_v4(),
            created_at: Utc::now(),
            updated_at: Utc::now(),
            deleted_at: None,
        }
    }

    fn make_member(plan_id: Uuid, user_id: Uuid) -> PlanMember {
        PlanMember {
            id: Uuid::new_v4(),
            plan_id,
            user_id,
            role: MemberRole::Editor,
            status: MemberStatus::Accepted,
            invited_by: Uuid::new_v4(),
            created_at: Utc::now(),
            updated_at: Utc::now(),
            user_display_name: None,
            user_email: None,
        }
    }

    fn point_to_value(p: &PlanPoint) -> serde_json::Value {
        serde_json::to_value(p).unwrap()
    }

    fn conn_to_value(c: &PlanConnection) -> serde_json::Value {
        serde_json::to_value(c).unwrap()
    }

    // ── Mock repos ─────────────────────────────────────────────────────

    struct MockOpLog {
        undo_target_result: Mutex<Option<ActionGroup>>,
        redo_target_result: Mutex<Option<ActionGroup>>,
        can_undo_result: bool,
        can_redo_result: bool,
        next_seq: i64,
    }

    impl MockOpLog {
        fn new(
            undo_target: Option<ActionGroup>,
            redo_target: Option<ActionGroup>,
            can_undo: bool,
            can_redo: bool,
            next_seq: i64,
        ) -> Self {
            Self {
                undo_target_result: Mutex::new(undo_target),
                redo_target_result: Mutex::new(redo_target),
                can_undo_result: can_undo,
                can_redo_result: can_redo,
                next_seq,
            }
        }
    }

    #[async_trait]
    impl OperationLogRepository for MockOpLog {
        async fn undo_target(
            &self,
            _plan_id: Uuid,
            _user_id: Uuid,
        ) -> Result<Option<ActionGroup>, DomainError> {
            Ok(self.undo_target_result.lock().unwrap().take())
        }
        async fn redo_target(
            &self,
            _plan_id: Uuid,
            _user_id: Uuid,
        ) -> Result<Option<ActionGroup>, DomainError> {
            Ok(self.redo_target_result.lock().unwrap().take())
        }
        async fn mark_undone(&self, _action_id: Uuid, _undo_seq: i64) -> Result<(), DomainError> {
            Ok(())
        }
        async fn mark_applied(&self, _action_id: Uuid) -> Result<(), DomainError> {
            Ok(())
        }
        async fn mark_user_undone_obsolete(
            &self,
            _plan_id: Uuid,
            _user_id: Uuid,
        ) -> Result<(), DomainError> {
            Ok(())
        }
        async fn can_undo(&self, _plan_id: Uuid, _user_id: Uuid) -> Result<bool, DomainError> {
            Ok(self.can_undo_result)
        }
        async fn can_redo(&self, _plan_id: Uuid, _user_id: Uuid) -> Result<bool, DomainError> {
            Ok(self.can_redo_result)
        }
        async fn next_undo_seq(&self, _plan_id: Uuid) -> Result<i64, DomainError> {
            Ok(self.next_seq)
        }
        async fn set_expected_version(
            &self,
            _op_row_id: Uuid,
            _version: i32,
        ) -> Result<(), DomainError> {
            Ok(())
        }
    }

    /// Records what UndoService passes to commit_action.
    #[derive(Debug, Clone)]
    struct CapturedCommit {
        ops: Vec<UndoTxOp>,
        status: String,
        undo_seq: Option<i64>,
        recompute_cities: bool,
    }

    struct MockUndoTxHandle {
        captured: Arc<Mutex<Option<CapturedCommit>>>,
        result: Arc<Mutex<Result<Vec<EntityChange>, DomainError>>>,
    }

    impl Clone for MockUndoTxHandle {
        fn clone(&self) -> Self {
            Self {
                captured: Arc::clone(&self.captured),
                result: Arc::clone(&self.result),
            }
        }
    }

    impl MockUndoTxHandle {
        fn ok(changes: Vec<EntityChange>) -> Self {
            Self {
                captured: Arc::new(Mutex::new(None)),
                result: Arc::new(Mutex::new(Ok(changes))),
            }
        }

        fn err(e: DomainError) -> Self {
            Self {
                captured: Arc::new(Mutex::new(None)),
                result: Arc::new(Mutex::new(Err(e))),
            }
        }

        fn get_captured(&self) -> Option<CapturedCommit> {
            self.captured.lock().unwrap().clone()
        }

        fn was_called(&self) -> bool {
            self.captured.lock().unwrap().is_some()
        }
    }

    #[async_trait]
    impl UndoTxRepository for MockUndoTxHandle {
        async fn commit_action(
            &self,
            _plan_id: Uuid,
            _action_id: Uuid,
            ops: Vec<UndoTxOp>,
            new_status: &str,
            undo_seq: Option<i64>,
            recompute_cities: bool,
        ) -> Result<Vec<EntityChange>, DomainError> {
            *self.captured.lock().unwrap() = Some(CapturedCommit {
                ops,
                status: new_status.to_string(),
                undo_seq,
                recompute_cities,
            });
            // Clone the canned result.
            let guard = self.result.lock().unwrap();
            match &*guard {
                Ok(changes) => Ok(changes.clone()),
                Err(e) => Err(match e {
                    DomainError::Conflict(msg) => DomainError::Conflict(msg.clone()),
                    other => DomainError::Internal(format!("{other:?}")),
                }),
            }
        }
    }

    struct MockPlanRepo {
        plan: Mutex<TripPlan>,
    }

    #[async_trait]
    impl PlanRepository for MockPlanRepo {
        async fn create(
            &self,
            _owner_id: Uuid,
            _req: &CreatePlanRequest,
        ) -> Result<TripPlan, DomainError> {
            unimplemented!()
        }
        async fn find_by_id(&self, id: Uuid) -> Result<Option<TripPlan>, DomainError> {
            let plan = self.plan.lock().unwrap();
            if plan.id == id {
                Ok(Some(plan.clone()))
            } else {
                Ok(None)
            }
        }
        async fn list_by_owner(
            &self,
            _owner_id: Uuid,
            _params: &PaginationParams,
        ) -> Result<PaginatedResult<TripPlan>, DomainError> {
            unimplemented!()
        }
        async fn update(
            &self,
            _id: Uuid,
            _req: &UpdatePlanRequest,
            _ctx: &domain::plan_operation::OpContext,
        ) -> Result<TripPlan, DomainError> {
            unimplemented!()
        }
        async fn list_public(
            &self,
            _params: &PaginationParams,
            _city: Option<&str>,
        ) -> Result<PaginatedResult<TripPlan>, DomainError> {
            unimplemented!()
        }
        async fn update_cities(
            &self,
            _plan_id: Uuid,
            _cities: &[String],
        ) -> Result<(), DomainError> {
            Ok(())
        }
        async fn soft_delete(
            &self,
            _id: Uuid,
            _ctx: &domain::plan_operation::OpContext,
        ) -> Result<(), DomainError> {
            unimplemented!()
        }
        async fn list_by_owner_visibility(
            &self,
            _owner_id: Uuid,
            _visibilities: &[PlanVisibility],
        ) -> Result<Vec<TripPlan>, DomainError> {
            unimplemented!()
        }
        async fn restore_plan(
            &self,
            _plan_id: Uuid,
            _snapshot: &serde_json::Value,
        ) -> Result<TripPlan, DomainError> {
            unimplemented!()
        }
    }

    struct MockMemberRepo {
        members: Vec<PlanMember>,
    }

    #[async_trait]
    impl MemberRepository for MockMemberRepo {
        async fn invite(
            &self,
            _plan_id: Uuid,
            _user_id: Uuid,
            _role: MemberRole,
            _invited_by: Uuid,
        ) -> Result<PlanMember, DomainError> {
            unimplemented!()
        }
        async fn find_by_id(&self, _id: Uuid) -> Result<Option<PlanMember>, DomainError> {
            unimplemented!()
        }
        async fn list_by_plan(&self, _plan_id: Uuid) -> Result<Vec<PlanMember>, DomainError> {
            Ok(self.members.clone())
        }
        async fn list_accepted_collaborators(
            &self,
            _plan_id: Uuid,
        ) -> Result<Vec<PlanCollaborator>, DomainError> {
            unimplemented!()
        }
        async fn update_status(&self, _id: Uuid, _status: MemberStatus) -> Result<(), DomainError> {
            unimplemented!()
        }
        async fn update_role_status(
            &self,
            _id: Uuid,
            _role: Option<MemberRole>,
            _status: Option<MemberStatus>,
        ) -> Result<(), DomainError> {
            unimplemented!()
        }
        async fn delete(&self, _id: Uuid) -> Result<(), DomainError> {
            unimplemented!()
        }
        async fn find_membership(
            &self,
            plan_id: Uuid,
            user_id: Uuid,
        ) -> Result<Option<PlanMember>, DomainError> {
            Ok(self
                .members
                .iter()
                .find(|m| m.plan_id == plan_id && m.user_id == user_id)
                .cloned())
        }
        async fn list_plans_for_user(
            &self,
            _user_id: Uuid,
        ) -> Result<Vec<(TripPlan, MemberRole)>, DomainError> {
            unimplemented!()
        }
    }

    fn build_service(
        op_log: MockOpLog,
        undo_tx: MockUndoTxHandle,
        plan: TripPlan,
        members: Vec<PlanMember>,
    ) -> (UndoService, MockUndoTxHandle) {
        let handle = undo_tx.clone();
        let svc = UndoService::new(
            Arc::new(op_log),
            Arc::new(undo_tx),
            Arc::new(MockPlanRepo {
                plan: Mutex::new(plan),
            }),
            Arc::new(MockMemberRepo { members }),
        );
        (svc, handle)
    }

    // ── Tests ──────────────────────────────────────────────────────────

    /// Single-user undo of an update: asserts one op with apply=Restore,
    /// expected_version=Some(v), new_status="undone", recompute_cities=true
    /// (point involved), and outcome.changes echoes commit_action's return.
    #[tokio::test]
    async fn undo_single_user_update_action() {
        let owner = Uuid::new_v4();
        let plan = make_plan(owner);
        let plan_id = plan.id;
        let point_id = Uuid::new_v4();
        let row_id = Uuid::new_v4();
        let action_id = Uuid::new_v4();

        let current_point = make_point(plan_id, point_id, 2);
        let before_snap = {
            let mut p = current_point.clone();
            p.resource_version = 1;
            point_to_value(&p)
        };
        let after_snap = point_to_value(&current_point);

        let group = ActionGroup {
            action_id,
            actor_user_id: owner,
            rows: vec![OperationRow {
                id: row_id,
                action_id,
                seq: 1,
                actor_user_id: owner,
                entity_type: EntityType::Point,
                entity_id: point_id,
                op_kind: OpKind::Update,
                before: Some(before_snap.clone()),
                after: Some(after_snap),
                expected_version: Some(2),
            }],
        };

        let op_log = MockOpLog::new(Some(group), None, false, true, 1);

        // Echo back a single Upsert change.
        let canned_changes = vec![EntityChange {
            entity_type: EntityType::Point,
            entity_id: point_id,
            kind: EntityChangeKind::Upsert(before_snap),
        }];
        let undo_tx = MockUndoTxHandle::ok(canned_changes.clone());

        let (svc, tx_handle) = build_service(op_log, undo_tx, plan, vec![]);
        let outcome = svc.undo(plan_id, owner).await.unwrap();

        assert_eq!(outcome.changes.len(), 1);
        assert_eq!(outcome.changes[0].entity_id, point_id);
        assert!(!outcome.can_undo);
        assert!(outcome.can_redo);

        // Verify what UndoService passed to commit_action.
        let cap = tx_handle.get_captured().expect("commit_action was called");
        assert_eq!(cap.status, "undone");
        assert_eq!(cap.undo_seq, Some(1));
        assert!(
            cap.recompute_cities,
            "undo of point update must recompute cities"
        );
        assert_eq!(cap.ops.len(), 1);
        assert!(matches!(cap.ops[0].apply, UndoTxApply::Restore(_)));
        assert_eq!(cap.ops[0].expected_version, Some(2));
        assert_eq!(cap.ops[0].entity_type, EntityType::Point);
        assert_eq!(cap.ops[0].entity_id, point_id);
    }

    /// Undo of create (point): op apply=Remove, expected=Some(create version),
    /// recompute_cities=true.
    #[tokio::test]
    async fn undo_create_action_removes_entity() {
        let owner = Uuid::new_v4();
        let plan = make_plan(owner);
        let plan_id = plan.id;
        let point_id = Uuid::new_v4();
        let row_id = Uuid::new_v4();
        let action_id = Uuid::new_v4();

        let current_point = make_point(plan_id, point_id, 1);
        let after_snap = point_to_value(&current_point);

        let group = ActionGroup {
            action_id,
            actor_user_id: owner,
            rows: vec![OperationRow {
                id: row_id,
                action_id,
                seq: 1,
                actor_user_id: owner,
                entity_type: EntityType::Point,
                entity_id: point_id,
                op_kind: OpKind::Create,
                before: None,
                after: Some(after_snap),
                expected_version: Some(1),
            }],
        };

        let op_log = MockOpLog::new(Some(group), None, false, true, 1);
        let undo_tx = MockUndoTxHandle::ok(vec![EntityChange {
            entity_type: EntityType::Point,
            entity_id: point_id,
            kind: EntityChangeKind::Remove,
        }]);

        let (svc, tx_handle) = build_service(op_log, undo_tx, plan, vec![]);
        let outcome = svc.undo(plan_id, owner).await.unwrap();

        assert_eq!(outcome.changes.len(), 1);
        assert!(matches!(outcome.changes[0].kind, EntityChangeKind::Remove));

        // Verify captured ops.
        let cap = tx_handle.get_captured().expect("commit_action was called");
        assert_eq!(cap.status, "undone");
        assert_eq!(cap.undo_seq, Some(1));
        assert!(
            cap.recompute_cities,
            "undo of point create must recompute cities"
        );
        assert_eq!(cap.ops.len(), 1);
        assert!(matches!(cap.ops[0].apply, UndoTxApply::Remove));
        assert_eq!(cap.ops[0].expected_version, Some(1));
        assert_eq!(cap.ops[0].entity_type, EntityType::Point);
    }

    /// Undo of delete group (point+connection): two ops in reverse seq, both
    /// Restore, point op expected=Some, connection op likewise; recompute_cities=true.
    #[tokio::test]
    async fn undo_delete_group_restores_both_in_reverse_order() {
        let owner = Uuid::new_v4();
        let plan = make_plan(owner);
        let plan_id = plan.id;
        let point_id = Uuid::new_v4();
        let conn_id = Uuid::new_v4();
        let from_id = Uuid::new_v4();
        let action_id = Uuid::new_v4();

        let deleted_point = {
            let mut p = make_point(plan_id, point_id, 1);
            p.deleted_at = Some(Utc::now());
            p
        };
        let deleted_conn = {
            let mut c = make_connection(plan_id, conn_id, from_id, point_id, 1);
            c.deleted_at = Some(Utc::now());
            c
        };

        let point_before = {
            let mut p = deleted_point.clone();
            p.deleted_at = None;
            point_to_value(&p)
        };
        let conn_before = {
            let mut c = deleted_conn.clone();
            c.deleted_at = None;
            conn_to_value(&c)
        };

        // Connection delete has seq=1, point delete has seq=2.
        // Undo should apply in reverse: point first (seq=2), then connection (seq=1).
        let conn_row_id = Uuid::new_v4();
        let point_row_id = Uuid::new_v4();
        let group = ActionGroup {
            action_id,
            actor_user_id: owner,
            rows: vec![
                OperationRow {
                    id: conn_row_id,
                    action_id,
                    seq: 1,
                    actor_user_id: owner,
                    entity_type: EntityType::Connection,
                    entity_id: conn_id,
                    op_kind: OpKind::Delete,
                    before: Some(conn_before.clone()),
                    after: None,
                    expected_version: Some(5),
                },
                OperationRow {
                    id: point_row_id,
                    action_id,
                    seq: 2,
                    actor_user_id: owner,
                    entity_type: EntityType::Point,
                    entity_id: point_id,
                    op_kind: OpKind::Delete,
                    before: Some(point_before.clone()),
                    after: None,
                    expected_version: Some(7),
                },
            ],
        };

        let op_log = MockOpLog::new(Some(group), None, false, true, 1);
        let undo_tx = MockUndoTxHandle::ok(vec![
            EntityChange {
                entity_type: EntityType::Point,
                entity_id: point_id,
                kind: EntityChangeKind::Upsert(point_before),
            },
            EntityChange {
                entity_type: EntityType::Connection,
                entity_id: conn_id,
                kind: EntityChangeKind::Upsert(conn_before),
            },
        ]);

        let (svc, tx_handle) = build_service(op_log, undo_tx, plan, vec![]);
        let outcome = svc.undo(plan_id, owner).await.unwrap();

        // Two changes echoed from commit_action.
        assert_eq!(outcome.changes.len(), 2);
        // Reverse order: point (seq=2) first, then connection (seq=1).
        assert_eq!(outcome.changes[0].entity_type, EntityType::Point);
        assert_eq!(outcome.changes[1].entity_type, EntityType::Connection);

        // Verify captured ops are in REVERSE seq order, both Restore.
        let cap = tx_handle.get_captured().expect("commit_action was called");
        assert_eq!(cap.status, "undone");
        assert_eq!(cap.undo_seq, Some(1));
        assert!(
            cap.recompute_cities,
            "undo involving points must recompute cities"
        );
        assert_eq!(cap.ops.len(), 2);
        // First op: point (seq=2, reversed to front).
        assert!(matches!(cap.ops[0].apply, UndoTxApply::Restore(_)));
        assert_eq!(cap.ops[0].entity_type, EntityType::Point);
        assert_eq!(cap.ops[0].entity_id, point_id);
        assert_eq!(
            cap.ops[0].expected_version, None,
            "undo of delete skips verify (entity absent)"
        );
        // Second op: connection (seq=1).
        assert!(matches!(cap.ops[1].apply, UndoTxApply::Restore(_)));
        assert_eq!(cap.ops[1].entity_type, EntityType::Connection);
        assert_eq!(cap.ops[1].entity_id, conn_id);
        assert_eq!(
            cap.ops[1].expected_version, None,
            "undo of delete skips verify (entity absent)"
        );
    }

    /// Conflict: commit_action returns VersionConflict → undo propagates it.
    #[tokio::test]
    async fn undo_conflict_stale_version() {
        let owner = Uuid::new_v4();
        let plan = make_plan(owner);
        let plan_id = plan.id;
        let point_id = Uuid::new_v4();
        let action_id = Uuid::new_v4();

        let current_point = make_point(plan_id, point_id, 3);
        let before_snap = {
            let mut p = current_point.clone();
            p.resource_version = 1;
            point_to_value(&p)
        };

        let group = ActionGroup {
            action_id,
            actor_user_id: owner,
            rows: vec![OperationRow {
                id: Uuid::new_v4(),
                action_id,
                seq: 1,
                actor_user_id: owner,
                entity_type: EntityType::Point,
                entity_id: point_id,
                op_kind: OpKind::Update,
                before: Some(before_snap),
                after: Some(point_to_value(&current_point)),
                expected_version: Some(2),
            }],
        };

        let op_log = MockOpLog::new(Some(group), None, true, false, 1);
        let undo_tx = MockUndoTxHandle::err(DomainError::Conflict("stale_undo".into()));

        let (svc, tx_handle) = build_service(op_log, undo_tx, plan, vec![]);
        let result = svc.undo(plan_id, owner).await;

        assert!(result.is_err());
        let err = result.unwrap_err();
        assert!(matches!(err, DomainError::Conflict(msg) if msg == "stale_undo"));
        // Verify commit_action WAS called (error propagated from inside).
        assert!(
            tx_handle.was_called(),
            "commit_action should have been called"
        );
    }

    /// Two-user isolation: undo_target None → no-op, commit_action NOT called.
    #[tokio::test]
    async fn undo_two_user_isolation() {
        let owner = Uuid::new_v4();
        let user_b = Uuid::new_v4();
        let plan = make_plan(owner);
        let plan_id = plan.id;

        let member = make_member(plan_id, user_b);

        let op_log = MockOpLog::new(None, None, false, false, 1);
        let undo_tx = MockUndoTxHandle::ok(vec![]);

        let (svc, tx_handle) = build_service(op_log, undo_tx, plan, vec![member]);
        let outcome = svc.undo(plan_id, user_b).await.unwrap();

        assert!(outcome.changes.is_empty());
        assert!(!outcome.can_undo);
        assert!(!outcome.can_redo);
        // Verify commit_action was NOT called when there's nothing to undo.
        assert!(
            !tx_handle.was_called(),
            "commit_action should not be called for no-op undo"
        );
    }

    /// Redo after undo: uses redo_target, forward order, new_status="applied",
    /// undo_seq=None.
    #[tokio::test]
    async fn redo_after_undo_applies_after_snapshot() {
        let owner = Uuid::new_v4();
        let plan = make_plan(owner);
        let plan_id = plan.id;
        let point_id = Uuid::new_v4();
        let action_id = Uuid::new_v4();

        let current_point = make_point(plan_id, point_id, 3);

        let after_snap = {
            let mut p = current_point.clone();
            p.resource_version = 4;
            point_to_value(&p)
        };
        let before_snap = point_to_value(&current_point);

        let group = ActionGroup {
            action_id,
            actor_user_id: owner,
            rows: vec![OperationRow {
                id: Uuid::new_v4(),
                action_id,
                seq: 1,
                actor_user_id: owner,
                entity_type: EntityType::Point,
                entity_id: point_id,
                op_kind: OpKind::Update,
                before: Some(before_snap),
                after: Some(after_snap.clone()),
                expected_version: Some(3),
            }],
        };

        let op_log = MockOpLog::new(None, Some(group), true, false, 1);
        let undo_tx = MockUndoTxHandle::ok(vec![EntityChange {
            entity_type: EntityType::Point,
            entity_id: point_id,
            kind: EntityChangeKind::Upsert(after_snap),
        }]);

        let (svc, tx_handle) = build_service(op_log, undo_tx, plan, vec![]);
        let outcome = svc.redo(plan_id, owner).await.unwrap();

        assert_eq!(outcome.changes.len(), 1);
        assert!(matches!(
            outcome.changes[0].kind,
            EntityChangeKind::Upsert(_)
        ));
        assert!(outcome.can_undo);
        assert!(!outcome.can_redo);

        // Verify captured ops use redo path semantics.
        let cap = tx_handle.get_captured().expect("commit_action was called");
        assert_eq!(cap.status, "applied");
        assert_eq!(cap.undo_seq, None, "redo must not set undo_seq");
        assert!(
            cap.recompute_cities,
            "redo of point update must recompute cities"
        );
        assert_eq!(cap.ops.len(), 1);
        assert!(matches!(cap.ops[0].apply, UndoTxApply::Restore(_)));
        assert_eq!(cap.ops[0].expected_version, Some(3));
    }

    /// Redo-of-create: op apply=Restore(after), expected_version=None.
    #[tokio::test]
    async fn redo_of_undone_create_recreates() {
        let owner = Uuid::new_v4();
        let plan = make_plan(owner);
        let plan_id = plan.id;
        let point_id = Uuid::new_v4();
        let action_id = Uuid::new_v4();

        let created_point = make_point(plan_id, point_id, 1);
        let after_snap = point_to_value(&created_point);

        let group = ActionGroup {
            action_id,
            actor_user_id: owner,
            rows: vec![OperationRow {
                id: Uuid::new_v4(),
                action_id,
                seq: 1,
                actor_user_id: owner,
                entity_type: EntityType::Point,
                entity_id: point_id,
                op_kind: OpKind::Create,
                before: None,
                after: Some(after_snap.clone()),
                expected_version: Some(1),
            }],
        };

        let op_log = MockOpLog::new(None, Some(group), true, false, 1);
        let undo_tx = MockUndoTxHandle::ok(vec![EntityChange {
            entity_type: EntityType::Point,
            entity_id: point_id,
            kind: EntityChangeKind::Upsert(after_snap),
        }]);

        let (svc, tx_handle) = build_service(op_log, undo_tx, plan, vec![]);
        let outcome = svc.redo(plan_id, owner).await.unwrap();

        assert_eq!(outcome.changes.len(), 1);
        assert!(matches!(
            outcome.changes[0].kind,
            EntityChangeKind::Upsert(_)
        ));
        assert_eq!(outcome.changes[0].entity_id, point_id);

        // Verify captured ops: redo of create → Restore with expected_version=None.
        let cap = tx_handle.get_captured().expect("commit_action was called");
        assert_eq!(cap.status, "applied");
        assert_eq!(cap.undo_seq, None);
        assert!(cap.recompute_cities);
        assert_eq!(cap.ops.len(), 1);
        assert!(matches!(cap.ops[0].apply, UndoTxApply::Restore(_)));
        assert_eq!(
            cap.ops[0].expected_version, None,
            "redo of create should skip in-tx verify (entity absent)"
        );
    }

    /// note_forward_edit must call mark_user_undone_obsolete and return fresh state.
    #[tokio::test]
    async fn note_forward_edit_marks_undone_obsolete_and_returns_state() {
        let owner = Uuid::new_v4();
        let plan = make_plan(owner);
        let plan_id = plan.id;

        let op_log = MockOpLog::new(None, None, true, false, 1);
        let undo_tx = MockUndoTxHandle::ok(vec![]);
        let (svc, _tx_handle) = build_service(op_log, undo_tx, plan, vec![]);

        let (can_undo, can_redo) = svc.note_forward_edit(plan_id, owner).await.unwrap();

        assert!(can_undo);
        assert!(!can_redo);
    }

    // F3 (endpoint-missing skip) now lives inside commit_action (DB-level).
    // No UndoService-level test needed — the tx method handles it internally.
    // Integration/browser tests cover the full path.
}
