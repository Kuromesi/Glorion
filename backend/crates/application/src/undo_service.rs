use std::sync::Arc;
use uuid::Uuid;

use domain::error::DomainError;
use domain::plan_member::{MemberRole, MemberStatus};
use domain::plan_operation::{
    EntityChange, EntityChangeKind, EntityType, OpKind, OperationRow, UndoOutcome,
};

use crate::ports::{
    ConnectionRepository, MemberRepository, OperationLogRepository, PlanRepository,
    PointRepository,
};

pub struct UndoService {
    op_log: Arc<dyn OperationLogRepository>,
    point_repo: Arc<dyn PointRepository>,
    connection_repo: Arc<dyn ConnectionRepository>,
    plan_repo: Arc<dyn PlanRepository>,
    member_repo: Arc<dyn MemberRepository>,
}

impl UndoService {
    pub fn new(
        op_log: Arc<dyn OperationLogRepository>,
        point_repo: Arc<dyn PointRepository>,
        connection_repo: Arc<dyn ConnectionRepository>,
        plan_repo: Arc<dyn PlanRepository>,
        member_repo: Arc<dyn MemberRepository>,
    ) -> Self {
        Self {
            op_log,
            point_repo,
            connection_repo,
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

    /// Read an entity's current resource_version for conflict checking. Returns
    /// `None` when the entity is absent (soft-deleted or hard-deleted). For
    /// points/connections we scan `list_by_plan` (which filters deleted_at IS
    /// NULL); for plans we use `find_by_id`.
    async fn current_version(
        &self,
        plan_id: Uuid,
        entity_type: EntityType,
        entity_id: Uuid,
    ) -> Result<Option<i32>, DomainError> {
        match entity_type {
            EntityType::Point => {
                let points = self.point_repo.list_by_plan(plan_id).await?;
                Ok(points
                    .iter()
                    .find(|p| p.id == entity_id)
                    .map(|p| p.resource_version))
            }
            EntityType::Connection => {
                let conns = self.connection_repo.list_by_plan(plan_id).await?;
                Ok(conns
                    .iter()
                    .find(|c| c.id == entity_id)
                    .map(|c| c.resource_version))
            }
            EntityType::Plan => {
                // find_by_id returns even soft-deleted plans; filter here so a
                // soft-deleted plan looks absent (matching point/connection behaviour).
                let plan = self.plan_repo.find_by_id(entity_id).await?;
                Ok(plan
                    .filter(|p| p.deleted_at.is_none())
                    .map(|p| p.resource_version))
            }
        }
    }

    /// Compute the expected current version for a row during conflict check.
    ///
    /// - Create/Update rows: `expected_version` was recorded at write time as the
    ///   version AFTER the op applied. That's what the entity should still be at
    ///   if no one else touched it.
    /// - Delete rows: `expected_version` is None (the recording helper sets it
    ///   from `after`, which is None for deletes). The regular soft-delete does
    ///   NOT bump `resource_version` (verified in point_repo.rs:398,
    ///   connection_repo.rs:215, plan_repo.rs:374), so the entity's version right
    ///   after the delete equals `before.resource_version`. Use that value.
    fn expected_version_for_row(row: &OperationRow) -> Option<i32> {
        match row.op_kind {
            OpKind::Create | OpKind::Update => row.expected_version,
            OpKind::Delete => row
                .before
                .as_ref()
                .and_then(|v| v.get("resource_version"))
                .and_then(|v| v.as_i64())
                .map(|v| v as i32),
        }
    }

    /// Apply one row's inverse (undo uses `before`, redo uses `after`). Returns
    /// the resulting EntityChange(s) and the new resource_version if a restore
    /// occurred (so the caller can update expected_version on the op-log row).
    ///
    /// Point-removal paths cascade: any live connection referencing the point is
    /// soft-deleted first (matching the forward delete invariant). The returned
    /// vec contains the cascaded connection Remove changes followed by the
    /// point's own change. Restore/upsert paths return a single-element vec.
    async fn apply_inverse(
        &self,
        plan_id: Uuid,
        row: &OperationRow,
        snapshot: &Option<serde_json::Value>,
    ) -> Result<(Vec<EntityChange>, Option<i32>), DomainError> {
        match snapshot {
            None => {
                // Inverse of a create is removal; inverse of a delete that had
                // after=None shouldn't happen (delete rows always have before).
                // Either way, remove the entity.
                match row.entity_type {
                    EntityType::Point => {
                        // Cascade: soft-delete any live connection referencing
                        // this point BEFORE removing the point itself, preserving
                        // the "no live connection references a soft-deleted point"
                        // invariant that forward delete maintains.
                        let mut changes = Vec::new();
                        let conns = self.connection_repo.list_by_plan(plan_id).await?;
                        for c in conns {
                            if c.from_point_id == row.entity_id || c.to_point_id == row.entity_id {
                                self.connection_repo
                                    .remove_connection_for_undo(plan_id, c.id)
                                    .await?;
                                changes.push(EntityChange {
                                    entity_type: EntityType::Connection,
                                    entity_id: c.id,
                                    kind: EntityChangeKind::Remove,
                                });
                            }
                        }
                        self.point_repo
                            .remove_point_for_undo(plan_id, row.entity_id)
                            .await?;
                        changes.push(EntityChange {
                            entity_type: row.entity_type,
                            entity_id: row.entity_id,
                            kind: EntityChangeKind::Remove,
                        });
                        return Ok((changes, None));
                    }
                    EntityType::Connection => {
                        self.connection_repo
                            .remove_connection_for_undo(plan_id, row.entity_id)
                            .await?;
                    }
                    EntityType::Plan => {
                        // Plan "removal" for undo of a plan-create means soft-delete.
                        // We don't have a dedicated remove_plan_for_undo; use soft_delete
                        // semantics via restore with deleted_at set — but actually the
                        // brief doesn't mention plan-create undo. If it arises, restore_plan
                        // handles the business cols; for now treat plan like others.
                        return Err(DomainError::Internal(
                            "plan create undo not supported".into(),
                        ));
                    }
                }
                Ok((
                    vec![EntityChange {
                        entity_type: row.entity_type,
                        entity_id: row.entity_id,
                        kind: EntityChangeKind::Remove,
                    }],
                    None,
                ))
            }
            Some(snap) => {
                let (new_version, entity_json) = match row.entity_type {
                    EntityType::Point => {
                        let restored = self
                            .point_repo
                            .restore_point(plan_id, row.entity_id, snap)
                            .await?;
                        let json = serde_json::to_value(&restored).map_err(|e| {
                            DomainError::Internal(format!(
                                "failed to serialize restored point: {e}"
                            ))
                        })?;
                        (restored.resource_version, json)
                    }
                    EntityType::Connection => {
                        // Guard: if either endpoint of the connection has been
                        // soft-deleted since the snapshot was taken, restoring this
                        // connection would violate the invariant that no live
                        // connection may reference a soft-deleted point. Skip the
                        // restore entirely (no EntityChange emitted).
                        let from_point_id = snap.get("from_point_id").and_then(|v| v.as_str()).and_then(|s| Uuid::parse_str(s).ok());
                        let to_point_id = snap.get("to_point_id").and_then(|v| v.as_str()).and_then(|s| Uuid::parse_str(s).ok());
                        let live_points = self.point_repo.list_by_plan(plan_id).await?;
                        let live_point_ids: std::collections::HashSet<Uuid> = live_points.iter().map(|p| p.id).collect();
                        let endpoints_live = match (from_point_id, to_point_id) {
                            (Some(fid), Some(tid)) => live_point_ids.contains(&fid) && live_point_ids.contains(&tid),
                            _ => false,
                        };
                        if !endpoints_live {
                            tracing::warn!(
                                %plan_id,
                                entity_id = %row.entity_id,
                                "skipping connection restore: one or both endpoints are soft-deleted"
                            );
                            return Ok((vec![], None));
                        }
                        let restored = self
                            .connection_repo
                            .restore_connection(plan_id, row.entity_id, snap)
                            .await?;
                        let json = serde_json::to_value(&restored).map_err(|e| {
                            DomainError::Internal(format!(
                                "failed to serialize restored connection: {e}"
                            ))
                        })?;
                        (restored.resource_version, json)
                    }
                    EntityType::Plan => {
                        let restored = self.plan_repo.restore_plan(row.entity_id, snap).await?;
                        let json = serde_json::to_value(&restored).map_err(|e| {
                            DomainError::Internal(format!(
                                "failed to serialize restored plan: {e}"
                            ))
                        })?;
                        (restored.resource_version, json)
                    }
                };
                Ok((
                    vec![EntityChange {
                        entity_type: row.entity_type,
                        entity_id: row.entity_id,
                        kind: EntityChangeKind::Upsert(entity_json),
                    }],
                    Some(new_version),
                ))
            }
        }
    }

    pub async fn undo(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
    ) -> Result<UndoOutcome, DomainError> {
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

        // Conflict check: every row's expected current version must match reality.
        for row in &target.rows {
            let expected = Self::expected_version_for_row(row);
            let current = self.current_version(plan_id, row.entity_type, row.entity_id).await?;

            // For delete rows: the entity is soft-deleted (absent from list_by_plan).
            // Absence is expected; skip version comparison. If someone hard-deleted
            // the row, restore will fail at DB level with NotFound.
            if row.op_kind == OpKind::Delete && current.is_none() {
                continue;
            }

            match (expected, current) {
                (Some(exp), Some(cur)) if exp == cur => {} // OK
                _ => {
                    return Err(DomainError::Conflict("stale_undo".into()));
                }
            }
        }

        // Apply in REVERSE seq order.
        let mut rows_sorted: Vec<&OperationRow> = target.rows.iter().collect();
        rows_sorted.sort_by(|a, b| b.seq.cmp(&a.seq));

        let mut changes: Vec<EntityChange> = Vec::with_capacity(rows_sorted.len());
        let mut touched_point = false;
        for row in &rows_sorted {
            if row.entity_type == EntityType::Point {
                touched_point = true;
            }
            let (row_changes, new_version) = self
                .apply_inverse(plan_id, row, &row.before)
                .await?;
            if let Some(v) = new_version {
                self.op_log.set_expected_version(row.id, v).await?;
            }
            changes.extend(row_changes);
        }

        // FIX 1: After all point restores/removes have been applied, recompute
        // plan.cities from the now-final point set and emit a Plan upsert so
        // clients receive the updated cities via state_change broadcast.
        if touched_point {
            let points = self.point_repo.list_by_plan(plan_id).await?;
            let cities = domain::cities::derive_cities(&points);
            self.plan_repo.update_cities(plan_id, &cities).await?;
            if let Some(plan) = self.plan_repo.find_by_id(plan_id).await? {
                let plan_json = serde_json::to_value(&plan).map_err(|e| {
                    DomainError::Internal(format!("failed to serialize plan: {e}"))
                })?;
                changes.push(EntityChange {
                    entity_type: EntityType::Plan,
                    entity_id: plan.id,
                    kind: EntityChangeKind::Upsert(plan_json),
                });
            }
        }

        let undo_seq = self.op_log.next_undo_seq(plan_id).await?;
        self.op_log.mark_undone(target.action_id, undo_seq).await?;

        let can_undo = self.op_log.can_undo(plan_id, user_id).await?;
        let can_redo = self.op_log.can_redo(plan_id, user_id).await?;

        Ok(UndoOutcome {
            changes,
            can_undo,
            can_redo,
        })
    }

    pub async fn redo(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
    ) -> Result<UndoOutcome, DomainError> {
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

        // Conflict check for redo: same logic, but we're re-applying `after`.
        // After an undo, the entity should be at the version that undo left it at.
        // The expected_version on the row was updated by undo to reflect that state.
        for row in &target.rows {
            let expected = row.expected_version;
            let current = self.current_version(plan_id, row.entity_type, row.entity_id).await?;

            // For rows where after=None (redo of a delete's inverse = re-delete),
            // absence is acceptable.
            if row.after.is_none() && current.is_none() {
                continue;
            }

            // Symmetric to the undo-side Delete-skip: redoing an undone Create
            // re-creates a currently-absent entity (undo removed it). The row has
            // after=Some (the created snapshot) and current is None because undo
            // soft-deleted / removed it. Absence is expected; skip version check.
            // If someone else recreated the entity, restore will fail at DB level.
            if row.after.is_some() && row.before.is_none() && current.is_none() {
                continue;
            }

            match (expected, current) {
                (Some(exp), Some(cur)) if exp == cur => {} // OK
                _ => {
                    return Err(DomainError::Conflict("stale_undo".into()));
                }
            }
        }

        // Apply in FORWARD seq order.
        let mut rows_sorted: Vec<&OperationRow> = target.rows.iter().collect();
        rows_sorted.sort_by(|a, b| a.seq.cmp(&b.seq));

        let mut changes: Vec<EntityChange> = Vec::with_capacity(rows_sorted.len());
        let mut touched_point = false;
        for row in &rows_sorted {
            if row.entity_type == EntityType::Point {
                touched_point = true;
            }
            let (row_changes, new_version) = self
                .apply_inverse(plan_id, row, &row.after)
                .await?;
            if let Some(v) = new_version {
                self.op_log.set_expected_version(row.id, v).await?;
            }
            changes.extend(row_changes);
        }

        // FIX 1: symmetric to undo — recompute cities after all point rows applied.
        if touched_point {
            let points = self.point_repo.list_by_plan(plan_id).await?;
            let cities = domain::cities::derive_cities(&points);
            self.plan_repo.update_cities(plan_id, &cities).await?;
            if let Some(plan) = self.plan_repo.find_by_id(plan_id).await? {
                let plan_json = serde_json::to_value(&plan).map_err(|e| {
                    DomainError::Internal(format!("failed to serialize plan: {e}"))
                })?;
                changes.push(EntityChange {
                    entity_type: EntityType::Plan,
                    entity_id: plan.id,
                    kind: EntityChangeKind::Upsert(plan_json),
                });
            }
        }

        self.op_log.mark_applied(target.action_id).await?;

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
        plan_connection::{CreateConnectionRequest, PlanConnection},
        plan_member::{PlanCollaborator, PlanMember},
        plan_operation::{ActionGroup, EntityType, OpKind, OperationRow},
        plan_point::{CreatePointRequest, PlanPoint, UpdatePointRequest},
        trip_plan::{CreatePlanRequest, PlanVisibility, TripPlan, UpdatePlanRequest},
    };
    use rust_decimal::Decimal;
    use std::str::FromStr;
    use std::sync::Mutex;

    use std::sync::atomic::{AtomicBool, Ordering};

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

    fn make_connection(plan_id: Uuid, id: Uuid, from: Uuid, to: Uuid, version: i32) -> PlanConnection {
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

    /// Observable handle to mock op-log counters — survives the move into Arc.
    #[derive(Clone)]
    struct OpLogObserver {
        mark_undone_called: Arc<AtomicBool>,
        mark_applied_called: Arc<AtomicBool>,
        mark_user_undone_obsolete_called: Arc<AtomicBool>,
    }

    struct MockOpLog {
        undo_target_result: Mutex<Option<ActionGroup>>,
        redo_target_result: Mutex<Option<ActionGroup>>,
        can_undo_result: bool,
        can_redo_result: bool,
        next_seq: i64,
        observer: OpLogObserver,
        set_expected_versions: Mutex<Vec<(Uuid, i32)>>,
    }

    impl MockOpLog {
        fn new(
            undo_target: Option<ActionGroup>,
            redo_target: Option<ActionGroup>,
            can_undo: bool,
            can_redo: bool,
            next_seq: i64,
        ) -> (Self, OpLogObserver) {
            let observer = OpLogObserver {
                mark_undone_called: Arc::new(AtomicBool::new(false)),
                mark_applied_called: Arc::new(AtomicBool::new(false)),
                mark_user_undone_obsolete_called: Arc::new(AtomicBool::new(false)),
            };
            (
                Self {
                    undo_target_result: Mutex::new(undo_target),
                    redo_target_result: Mutex::new(redo_target),
                    can_undo_result: can_undo,
                    can_redo_result: can_redo,
                    next_seq,
                    observer: observer.clone(),
                    set_expected_versions: Mutex::new(vec![]),
                },
                observer,
            )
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
            self.observer
                .mark_undone_called
                .store(true, Ordering::SeqCst);
            Ok(())
        }
        async fn mark_applied(&self, _action_id: Uuid) -> Result<(), DomainError> {
            self.observer
                .mark_applied_called
                .store(true, Ordering::SeqCst);
            Ok(())
        }
        async fn mark_user_undone_obsolete(
            &self,
            _plan_id: Uuid,
            _user_id: Uuid,
        ) -> Result<(), DomainError> {
            self.observer
                .mark_user_undone_obsolete_called
                .store(true, Ordering::SeqCst);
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
            op_row_id: Uuid,
            version: i32,
        ) -> Result<(), DomainError> {
            self.set_expected_versions
                .lock()
                .unwrap()
                .push((op_row_id, version));
            Ok(())
        }
    }

    struct MockPointRepo {
        points: Mutex<Vec<PlanPoint>>,
        restored: Mutex<Vec<(Uuid, Uuid, serde_json::Value)>>,
        removed: Mutex<Vec<(Uuid, Uuid)>>,
    }

    #[async_trait]
    impl PointRepository for MockPointRepo {
        async fn create(
            &self,
            _plan_id: Uuid,
            _created_by: Uuid,
            _req: &CreatePointRequest,
            _ctx: &domain::plan_operation::OpContext,
        ) -> Result<PlanPoint, DomainError> {
            unimplemented!()
        }
        async fn create_many(
            &self,
            _plan_id: Uuid,
            _created_by: Uuid,
            _reqs: &[CreatePointRequest],
            _ctx: &domain::plan_operation::OpContext,
        ) -> Result<Vec<PlanPoint>, DomainError> {
            unimplemented!()
        }
        async fn list_by_plan(&self, plan_id: Uuid) -> Result<Vec<PlanPoint>, DomainError> {
            let pts = self.points.lock().unwrap();
            Ok(pts
                .iter()
                .filter(|p| p.plan_id == plan_id && p.deleted_at.is_none())
                .cloned()
                .collect())
        }
        async fn update(
            &self,
            _plan_id: Uuid,
            _point_id: Uuid,
            _req: &UpdatePointRequest,
            _client_version: Option<i32>,
            _ctx: &domain::plan_operation::OpContext,
        ) -> Result<PlanPoint, DomainError> {
            unimplemented!()
        }
        async fn append_photos(
            &self,
            _plan_id: Uuid,
            _point_id: Uuid,
            _urls: &[String],
            _ctx: &domain::plan_operation::OpContext,
        ) -> Result<PlanPoint, DomainError> {
            unimplemented!()
        }
        async fn delete(
            &self,
            _plan_id: Uuid,
            _point_id: Uuid,
            _ctx: &domain::plan_operation::OpContext,
        ) -> Result<(), DomainError> {
            unimplemented!()
        }
        async fn reorder(
            &self,
            _plan_id: Uuid,
            _ordered_ids: &[Uuid],
            _ctx: &domain::plan_operation::OpContext,
        ) -> Result<(), DomainError> {
            unimplemented!()
        }
        async fn restore_point(
            &self,
            plan_id: Uuid,
            point_id: Uuid,
            snapshot: &serde_json::Value,
        ) -> Result<PlanPoint, DomainError> {
            self.restored
                .lock()
                .unwrap()
                .push((plan_id, point_id, snapshot.clone()));
            // Simulate: clear deleted_at, bump version, return updated point.
            let mut pts = self.points.lock().unwrap();
            if let Some(p) = pts.iter_mut().find(|p| p.id == point_id) {
                p.deleted_at = None;
                p.resource_version += 1;
                return Ok(p.clone());
            }
            // Entity not in list — create from snapshot (for testing).
            let mut restored: PlanPoint = serde_json::from_value(snapshot.clone()).unwrap();
            restored.deleted_at = None;
            restored.resource_version += 1;
            pts.push(restored.clone());
            Ok(restored)
        }
        async fn remove_point_for_undo(
            &self,
            plan_id: Uuid,
            point_id: Uuid,
        ) -> Result<(), DomainError> {
            self.removed.lock().unwrap().push((plan_id, point_id));
            let mut pts = self.points.lock().unwrap();
            if let Some(p) = pts.iter_mut().find(|p| p.id == point_id) {
                p.deleted_at = Some(Utc::now());
                p.resource_version += 1;
            }
            Ok(())
        }
    }

    struct MockConnectionRepo {
        connections: Mutex<Vec<PlanConnection>>,
        restored: Mutex<Vec<(Uuid, Uuid, serde_json::Value)>>,
        removed: Arc<Mutex<Vec<(Uuid, Uuid)>>>,
        restore_called: Arc<AtomicBool>,
    }

    #[async_trait]
    impl ConnectionRepository for MockConnectionRepo {
        async fn create(
            &self,
            _plan_id: Uuid,
            _created_by: Uuid,
            _req: &CreateConnectionRequest,
            _ctx: &domain::plan_operation::OpContext,
        ) -> Result<PlanConnection, DomainError> {
            unimplemented!()
        }
        async fn list_by_plan(&self, plan_id: Uuid) -> Result<Vec<PlanConnection>, DomainError> {
            let conns = self.connections.lock().unwrap();
            Ok(conns
                .iter()
                .filter(|c| c.plan_id == plan_id && c.deleted_at.is_none())
                .cloned()
                .collect())
        }
        async fn update_mode(
            &self,
            _plan_id: Uuid,
            _id: Uuid,
            _mode: &str,
            _client_version: Option<i32>,
            _ctx: &domain::plan_operation::OpContext,
        ) -> Result<PlanConnection, DomainError> {
            unimplemented!()
        }
        async fn delete(
            &self,
            _plan_id: Uuid,
            _id: Uuid,
            _ctx: &domain::plan_operation::OpContext,
        ) -> Result<(), DomainError> {
            unimplemented!()
        }
        async fn restore_connection(
            &self,
            plan_id: Uuid,
            id: Uuid,
            snapshot: &serde_json::Value,
        ) -> Result<PlanConnection, DomainError> {
            self.restore_called.store(true, Ordering::SeqCst);
            self.restored
                .lock()
                .unwrap()
                .push((plan_id, id, snapshot.clone()));
            let mut conns = self.connections.lock().unwrap();
            if let Some(c) = conns.iter_mut().find(|c| c.id == id) {
                c.deleted_at = None;
                c.resource_version += 1;
                return Ok(c.clone());
            }
            let mut restored: PlanConnection = serde_json::from_value(snapshot.clone()).unwrap();
            restored.deleted_at = None;
            restored.resource_version += 1;
            conns.push(restored.clone());
            Ok(restored)
        }
        async fn remove_connection_for_undo(
            &self,
            plan_id: Uuid,
            id: Uuid,
        ) -> Result<(), DomainError> {
            self.removed.lock().unwrap().push((plan_id, id));
            let mut conns = self.connections.lock().unwrap();
            if let Some(c) = conns.iter_mut().find(|c| c.id == id) {
                c.deleted_at = Some(Utc::now());
                c.resource_version += 1;
            }
            Ok(())
        }
    }

    /// Records of `update_cities(plan_id, cities)` calls, shared so tests can
    /// assert cities were recomputed after an undo/redo.
    type CityCalls = Arc<Mutex<Vec<(Uuid, Vec<String>)>>>;

    struct MockPlanRepo {
        plan: Mutex<TripPlan>,
        update_cities_calls: CityCalls,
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
        async fn update_cities(&self, plan_id: Uuid, cities: &[String]) -> Result<(), DomainError> {
            self.update_cities_calls
                .lock()
                .unwrap()
                .push((plan_id, cities.to_vec()));
            let mut plan = self.plan.lock().unwrap();
            if plan.id == plan_id {
                plan.cities = cities.to_vec();
            }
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
        async fn update_status(
            &self,
            _id: Uuid,
            _status: MemberStatus,
        ) -> Result<(), DomainError> {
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
        plan: TripPlan,
        points: Vec<PlanPoint>,
        connections: Vec<PlanConnection>,
        members: Vec<PlanMember>,
    ) -> UndoService {
        UndoService::new(
            Arc::new(op_log),
            Arc::new(MockPointRepo {
                points: Mutex::new(points),
                restored: Mutex::new(vec![]),
                removed: Mutex::new(vec![]),
            }),
            Arc::new(MockConnectionRepo {
                connections: Mutex::new(connections),
                restored: Mutex::new(vec![]),
                removed: Arc::new(Mutex::new(vec![])),
                restore_called: Arc::new(AtomicBool::new(false)),
            }),
            Arc::new(MockPlanRepo {
                plan: Mutex::new(plan),
                update_cities_calls: Arc::new(Mutex::new(vec![])),
            }),
            Arc::new(MockMemberRepo { members }),
        )
    }

    /// Build a service with observable plan-mock handles (for asserting on
    /// update_cities calls). Returns the service + the shared counters/handles.
    #[allow(dead_code)]
    struct ServiceHandles {
        plan_update_cities: CityCalls,
        conn_removed: Arc<Mutex<Vec<(Uuid, Uuid)>>>,
    }

    fn build_service_with_handles(
        op_log: MockOpLog,
        plan: TripPlan,
        points: Vec<PlanPoint>,
        connections: Vec<PlanConnection>,
        members: Vec<PlanMember>,
    ) -> (UndoService, ServiceHandles) {
        let plan_repo = Arc::new(MockPlanRepo {
            plan: Mutex::new(plan),
            update_cities_calls: Arc::new(Mutex::new(vec![])),
        });
        let conn_repo = Arc::new(MockConnectionRepo {
            connections: Mutex::new(connections),
            restored: Mutex::new(vec![]),
            removed: Arc::new(Mutex::new(vec![])),
            restore_called: Arc::new(AtomicBool::new(false)),
        });
        let handles = ServiceHandles {
            plan_update_cities: plan_repo.update_cities_calls.clone(),
            conn_removed: conn_repo.removed.clone(),
        };
        (
            UndoService::new(
                Arc::new(op_log),
                Arc::new(MockPointRepo {
                    points: Mutex::new(points),
                    restored: Mutex::new(vec![]),
                    removed: Mutex::new(vec![]),
                }),
                conn_repo,
                plan_repo,
                Arc::new(MockMemberRepo { members }),
            ),
            handles,
        )
    }

    // ── Tests ──────────────────────────────────────────────────────────

    /// Single-user undo: update action, conflict passes, restore called,
    /// mark_undone called, returns Upsert change + can_redo true.
    #[tokio::test]
    async fn undo_single_user_update_action() {
        let owner = Uuid::new_v4();
        let plan = make_plan(owner);
        let plan_id = plan.id;
        let point_id = Uuid::new_v4();
        let row_id = Uuid::new_v4();
        let action_id = Uuid::new_v4();

        // Point currently at version 2 (after the update was applied).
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

        let (op_log, _obs) = MockOpLog::new(Some(group), None, false, true, 1);

        let svc = build_service(op_log, plan, vec![current_point], vec![], vec![]);
        let outcome = svc.undo(plan_id, owner).await.unwrap();

        // Point upsert + plan upsert (cities recomputed after point touch).
        assert_eq!(outcome.changes.len(), 2);
        assert!(matches!(
            outcome.changes[0].kind,
            EntityChangeKind::Upsert(_)
        ));
        assert_eq!(outcome.changes[0].entity_id, point_id);
        assert_eq!(outcome.changes[1].entity_type, EntityType::Plan);
        assert!(matches!(
            outcome.changes[1].kind,
            EntityChangeKind::Upsert(_)
        ));
        assert!(!outcome.can_undo);
        assert!(outcome.can_redo);
    }

    /// Conflict: current version != expected → Err(Conflict("stale_undo")),
    /// mark_undone NOT called, no restore/remove occurred.
    #[tokio::test]
    async fn undo_conflict_stale_version() {
        let owner = Uuid::new_v4();
        let plan = make_plan(owner);
        let plan_id = plan.id;
        let point_id = Uuid::new_v4();
        let action_id = Uuid::new_v4();

        // Point is at version 3 (someone else edited it), but expected is 2.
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

        let (op_log, obs) = MockOpLog::new(Some(group), None, true, false, 1);

        let svc = build_service(op_log, plan, vec![current_point], vec![], vec![]);
        let result = svc.undo(plan_id, owner).await;

        assert!(result.is_err());
        let err = result.unwrap_err();
        assert!(matches!(err, DomainError::Conflict(msg) if msg == "stale_undo"));
        // No state mutation on conflict.
        assert!(
            !obs.mark_undone_called.load(Ordering::SeqCst),
            "mark_undone must not be called on conflict"
        );
        assert!(
            !obs.mark_applied_called.load(Ordering::SeqCst),
            "mark_applied must not be called on conflict"
        );
    }

    /// Delete-action group (point delete + connection delete, both before=Some):
    /// undo restores both, in reverse seq order, deleted_at cleared.
    #[tokio::test]
    async fn undo_delete_group_restores_both_in_reverse_order() {
        let owner = Uuid::new_v4();
        let plan = make_plan(owner);
        let plan_id = plan.id;
        let point_id = Uuid::new_v4();
        let conn_id = Uuid::new_v4();
        let from_id = Uuid::new_v4();
        let action_id = Uuid::new_v4();

        // Both entities are soft-deleted (not in list_by_plan results).
        // We need them in the mock's internal list but with deleted_at set.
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

        // The connection's from-point must be live for the restore guard to pass.
        let from_point = make_point(plan_id, from_id, 1);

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
        let group = ActionGroup {
            action_id,
            actor_user_id: owner,
            rows: vec![
                OperationRow {
                    id: Uuid::new_v4(),
                    action_id,
                    seq: 1,
                    actor_user_id: owner,
                    entity_type: EntityType::Connection,
                    entity_id: conn_id,
                    op_kind: OpKind::Delete,
                    before: Some(conn_before),
                    after: None,
                    expected_version: None,
                },
                OperationRow {
                    id: Uuid::new_v4(),
                    action_id,
                    seq: 2,
                    actor_user_id: owner,
                    entity_type: EntityType::Point,
                    entity_id: point_id,
                    op_kind: OpKind::Delete,
                    before: Some(point_before),
                    after: None,
                    expected_version: None,
                },
            ],
        };

        let (op_log, _obs) = MockOpLog::new(Some(group), None, false, true, 1);

        let svc = build_service(
            op_log,
            plan,
            vec![deleted_point, from_point],
            vec![deleted_conn],
            vec![],
        );
        let outcome = svc.undo(plan_id, owner).await.unwrap();

        // Point upsert (seq=2) + Connection upsert (seq=1) + Plan upsert (cities recomputed).
        assert_eq!(outcome.changes.len(), 3);
        // Reverse order: point (seq=2) first, then connection (seq=1).
        assert_eq!(outcome.changes[0].entity_type, EntityType::Point);
        assert_eq!(outcome.changes[1].entity_type, EntityType::Connection);
        // Both should be Upsert (restored from snapshots).
        assert!(matches!(
            outcome.changes[0].kind,
            EntityChangeKind::Upsert(_)
        ));
        assert!(matches!(
            outcome.changes[1].kind,
            EntityChangeKind::Upsert(_)
        ));
        // Plan upsert appended after all rows applied.
        assert_eq!(outcome.changes[2].entity_type, EntityType::Plan);
        assert!(matches!(
            outcome.changes[2].kind,
            EntityChangeKind::Upsert(_)
        ));
    }

    /// Create-action undo removes the entity (before=None → remove_*_for_undo →
    /// EntityChange::Remove).
    #[tokio::test]
    async fn undo_create_action_removes_entity() {
        let owner = Uuid::new_v4();
        let plan = make_plan(owner);
        let plan_id = plan.id;
        let point_id = Uuid::new_v4();
        let action_id = Uuid::new_v4();

        // Point exists at version 1 (the version create produced).
        let current_point = make_point(plan_id, point_id, 1);
        let after_snap = point_to_value(&current_point);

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
                after: Some(after_snap),
                expected_version: Some(1),
            }],
        };

        let (op_log, _obs) = MockOpLog::new(Some(group), None, false, true, 1);

        let svc = build_service(op_log, plan, vec![current_point], vec![], vec![]);
        let outcome = svc.undo(plan_id, owner).await.unwrap();

        // Point Remove + Plan Upsert (cities recomputed after point touch).
        assert_eq!(outcome.changes.len(), 2);
        assert!(matches!(outcome.changes[0].kind, EntityChangeKind::Remove));
        assert_eq!(outcome.changes[0].entity_id, point_id);
        assert_eq!(outcome.changes[1].entity_type, EntityType::Plan);
    }

    /// Undo of a point-create cascade-soft-deletes connections referencing the
    /// point (mirrors forward delete) and emits Connection Remove changes, so no
    /// live connection is left pointing at a removed point.
    #[tokio::test]
    async fn undo_create_cascades_connection_removal() {
        let owner = Uuid::new_v4();
        let plan = make_plan(owner);
        let plan_id = plan.id;
        let point_id = Uuid::new_v4();
        let conn_id = Uuid::new_v4();
        let action_id = Uuid::new_v4();

        let current_point = make_point(plan_id, point_id, 1);
        // A live connection (from a different action) references the created point.
        let conn = make_connection(plan_id, conn_id, point_id, Uuid::new_v4(), 1);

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
                after: Some(point_to_value(&current_point)),
                expected_version: Some(1),
            }],
        };

        let (op_log, _obs) = MockOpLog::new(Some(group), None, false, true, 1);
        let (svc, handles) =
            build_service_with_handles(op_log, plan, vec![current_point], vec![conn], vec![]);
        let outcome = svc.undo(plan_id, owner).await.unwrap();

        // The referencing connection was soft-deleted for undo.
        assert!(
            handles
                .conn_removed
                .lock()
                .unwrap()
                .iter()
                .any(|(_, id)| *id == conn_id),
            "remove_connection_for_undo called for the referencing connection"
        );
        // A Connection Remove change is emitted so peers drop it.
        assert!(
            outcome.changes.iter().any(|c| c.entity_type == EntityType::Connection
                && c.entity_id == conn_id
                && matches!(c.kind, EntityChangeKind::Remove)),
            "outcome includes a Connection Remove for the cascaded connection"
        );
        // Cities were recomputed after the point removal.
        assert!(
            !handles.plan_update_cities.lock().unwrap().is_empty(),
            "update_cities called after point-affecting undo"
        );
    }

    /// Two-user isolation: undo_target for user B returns None when only user A
    /// has actions → no-op outcome.
    #[tokio::test]
    async fn undo_two_user_isolation() {
        let owner = Uuid::new_v4();
        let user_b = Uuid::new_v4();
        let plan = make_plan(owner);
        let plan_id = plan.id;

        // User B is an accepted editor.
        let member = make_member(plan_id, user_b);

        let (op_log, _obs) = MockOpLog::new(None, None, false, false, 1);

        let svc = build_service(op_log, plan, vec![], vec![], vec![member]);
        let outcome = svc.undo(plan_id, user_b).await.unwrap();

        assert!(outcome.changes.is_empty());
        assert!(!outcome.can_undo);
        assert!(!outcome.can_redo);
    }

    /// Redo after undo: redo_target returns the undone action, applies `after`,
    /// mark_applied called.
    #[tokio::test]
    async fn redo_after_undo_applies_after_snapshot() {
        let owner = Uuid::new_v4();
        let plan = make_plan(owner);
        let plan_id = plan.id;
        let point_id = Uuid::new_v4();
        let action_id = Uuid::new_v4();

        // After undo, point is at version 3 (restore bumped it).
        let current_point = make_point(plan_id, point_id, 3);

        // The redo row: after snapshot is the state we want to restore to.
        let after_snap = {
            let mut p = current_point.clone();
            p.resource_version = 4; // Will be bumped to 4 by restore.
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
                after: Some(after_snap),
                expected_version: Some(3), // Version after undo.
            }],
        };

        let (op_log, _obs) = MockOpLog::new(None, Some(group), true, false, 1);

        let svc = build_service(op_log, plan, vec![current_point], vec![], vec![]);
        let outcome = svc.redo(plan_id, owner).await.unwrap();

        // Point Upsert + Plan Upsert (cities recomputed after point touch).
        assert_eq!(outcome.changes.len(), 2);
        assert!(matches!(
            outcome.changes[0].kind,
            EntityChangeKind::Upsert(_)
        ));
        assert_eq!(outcome.changes[1].entity_type, EntityType::Plan);
        assert!(outcome.can_undo);
        assert!(!outcome.can_redo);
    }

    /// Redo of an undone Create: entity is currently absent (undo removed it),
    /// redo re-creates via restore. Must NOT conflict — symmetric to the
    /// undo-side Delete-skip where absence is expected.
    #[tokio::test]
    async fn redo_of_undone_create_recreates() {
        let owner = Uuid::new_v4();
        let plan = make_plan(owner);
        let plan_id = plan.id;
        let point_id = Uuid::new_v4();
        let action_id = Uuid::new_v4();

        // The create snapshot (what was originally created, then undone).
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
                before: None,       // Create has no before
                after: Some(after_snap),
                expected_version: Some(1),
            }],
        };

        let (op_log, obs) = MockOpLog::new(None, Some(group), true, false, 1);

        // Entity is currently absent (list_by_plan returns empty — undo removed it).
        let svc = build_service(op_log, plan, vec![], vec![], vec![]);
        let outcome = svc.redo(plan_id, owner).await.unwrap();

        // Redo should succeed with Point Upsert + Plan Upsert (cities recomputed).
        assert_eq!(outcome.changes.len(), 2);
        assert!(matches!(
            outcome.changes[0].kind,
            EntityChangeKind::Upsert(_)
        ));
        assert_eq!(outcome.changes[0].entity_id, point_id);
        assert_eq!(outcome.changes[1].entity_type, EntityType::Plan);
        // mark_applied must have been called (not a conflict path).
        assert!(obs.mark_applied_called.load(Ordering::SeqCst));
        // mark_undone must NOT have been called (this is redo, not undo).
        assert!(!obs.mark_undone_called.load(Ordering::SeqCst));
    }

    /// note_forward_edit must call mark_user_undone_obsolete exactly once and
    /// return fresh (can_undo, can_redo) from undo_state. This is the
    /// redo-invalidation hook called after every successful forward op.
    #[tokio::test]
    async fn note_forward_edit_marks_undone_obsolete_and_returns_state() {
        let owner = Uuid::new_v4();
        let plan = make_plan(owner);
        let plan_id = plan.id;

        // can_undo=true, can_redo=false after a forward edit invalidates redo.
        let (op_log, obs) = MockOpLog::new(None, None, true, false, 1);
        let svc = build_service(op_log, plan, vec![], vec![], vec![]);

        let (can_undo, can_redo) = svc.note_forward_edit(plan_id, owner).await.unwrap();

        assert!(
            obs.mark_user_undone_obsolete_called
                .load(Ordering::SeqCst),
            "mark_user_undone_obsolete must be called on forward edit"
        );
        assert!(can_undo);
        assert!(!can_redo);
    }

    /// Undo that would restore a connection whose endpoint has been soft-deleted
    /// must SKIP the restore entirely: no restore_connection call, no Connection
    /// Upsert in the outcome. The rest of the undo still proceeds normally.
    #[tokio::test]
    async fn undo_skips_connection_restore_when_endpoint_missing() {
        let owner = Uuid::new_v4();
        let plan = make_plan(owner);
        let plan_id = plan.id;
        let conn_id = Uuid::new_v4();
        let from_point_id = Uuid::new_v4(); // This point does NOT exist in live points
        let to_point_id = Uuid::new_v4();   // This point IS live
        let action_id = Uuid::new_v4();

        // The connection was deleted (soft-deleted, not in list_by_plan).
        let deleted_conn = {
            let mut c = make_connection(plan_id, conn_id, from_point_id, to_point_id, 1);
            c.deleted_at = Some(Utc::now());
            c
        };

        // The before snapshot (pre-delete state) references from_point_id which
        // is NOT among the plan's live points.
        let conn_before = {
            let mut c = deleted_conn.clone();
            c.deleted_at = None;
            conn_to_value(&c)
        };

        // Only to_point_id is live; from_point_id is missing (soft-deleted).
        let live_point = make_point(plan_id, to_point_id, 1);

        let group = ActionGroup {
            action_id,
            actor_user_id: owner,
            rows: vec![OperationRow {
                id: Uuid::new_v4(),
                action_id,
                seq: 1,
                actor_user_id: owner,
                entity_type: EntityType::Connection,
                entity_id: conn_id,
                op_kind: OpKind::Delete,
                before: Some(conn_before),
                after: None,
                expected_version: None,
            }],
        };

        let (op_log, _obs) = MockOpLog::new(Some(group), None, false, true, 1);

        let conn_repo = Arc::new(MockConnectionRepo {
            connections: Mutex::new(vec![deleted_conn]),
            restored: Mutex::new(vec![]),
            removed: Arc::new(Mutex::new(vec![])),
            restore_called: Arc::new(AtomicBool::new(false)),
        });
        let restore_flag = conn_repo.restore_called.clone();

        let svc = UndoService::new(
            Arc::new(op_log),
            Arc::new(MockPointRepo {
                points: Mutex::new(vec![live_point]),
                restored: Mutex::new(vec![]),
                removed: Mutex::new(vec![]),
            }),
            conn_repo,
            Arc::new(MockPlanRepo {
                plan: Mutex::new(plan),
                update_cities_calls: Arc::new(Mutex::new(vec![])),
            }),
            Arc::new(MockMemberRepo { members: vec![] }),
        );

        let outcome = svc.undo(plan_id, owner).await.unwrap();

        // restore_connection must NOT have been called (endpoint missing).
        assert!(
            !restore_flag.load(Ordering::SeqCst),
            "restore_connection must not be called when an endpoint is soft-deleted"
        );
        // No Connection Upsert should appear in changes.
        assert!(
            !outcome.changes.iter().any(|c| c.entity_type == EntityType::Connection
                && matches!(c.kind, EntityChangeKind::Upsert(_))),
            "no Connection Upsert change should be emitted for a dangling connection"
        );
    }
}
