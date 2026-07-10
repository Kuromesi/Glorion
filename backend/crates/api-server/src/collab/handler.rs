//! Op handler for collaborative point editing.
//!
//! [`OpHandler`] turns a decoded `op` frame into a [`PointService`] call and maps
//! the outcome back onto the wire protocol: [`ServerMessage::OpAck`] on success
//! (broadcast to the room by the caller) or [`ServerMessage::OpReject`] on failure
//! (returned only to the originating client, carrying the server's `current` state
//! so the client can reconcile).
//!
//! The `client_op_id` and `user_display_name` fields are left blank here and filled
//! in by [`super::handle_socket`], which owns the per-connection identity and the
//! op id echoed back from the frame.
//!
//! ## resource_version
//!
//! The wire carries a `client_version` per op, but optimistic-locking enforcement
//! is not yet wired at the data layer: `PointRepository::update` neither checks nor
//! bumps `resource_version` (see `infrastructure/src/point_repo.rs`). Until that lands
//! the handler forwards the server's stored `resource_version` on every ack and does
//! not reject on a stale `client_version`. The parameter is kept on the signature so
//! the guard can be added in one place once the repo supports `WHERE resource_version = $n`.

use std::sync::Arc;

use application::point_service::PointService;
use domain::error::DomainError;
use domain::plan_point::{CreatePointRequest, UpdatePointRequest};
use uuid::Uuid;

use super::message::ServerMessage;

pub struct OpHandler {
    point_service: Arc<PointService>,
}

impl OpHandler {
    pub fn new(point_service: Arc<PointService>) -> Self {
        Self { point_service }
    }

    /// Dispatch one point op. `Ok(OpAck)` should be broadcast to the room;
    /// `Err(OpReject)` should be sent back to the originating client only.
    pub async fn handle_point_op(
        &self,
        user_id: Uuid,
        plan_id: Uuid,
        op_type: &str,
        resource_id: Uuid,
        client_version: i32,
        payload: serde_json::Value,
    ) -> Result<ServerMessage, ServerMessage> {
        match op_type {
            "point.add" => self.handle_point_add(user_id, plan_id, payload).await,
            "point.update" => {
                self.handle_point_update(user_id, plan_id, resource_id, client_version, payload)
                    .await
            }
            "point.delete" => self.handle_point_delete(user_id, plan_id, resource_id).await,
            "point.reorder" => self.handle_point_reorder(user_id, plan_id, payload).await,
            "point.move_day" => {
                self.handle_point_move_day(user_id, plan_id, resource_id, client_version, payload)
                    .await
            }
            _ => Err(reject(
                op_type,
                resource_id,
                "unknown_op_type".to_string(),
                serde_json::Value::Null,
            )),
        }
    }

    async fn handle_point_add(
        &self,
        user_id: Uuid,
        plan_id: Uuid,
        payload: serde_json::Value,
    ) -> Result<ServerMessage, ServerMessage> {
        let req: CreatePointRequest = serde_json::from_value(payload).map_err(|e| {
            reject(
                "point.add",
                Uuid::nil(),
                format!("invalid_payload: {e}"),
                serde_json::Value::Null,
            )
        })?;

        match self.point_service.add_point(plan_id, user_id, req).await {
            Ok(point) => Ok(ack("point.add", point.id, &point, user_id)),
            Err(e) => Err(reject(
                "point.add",
                Uuid::nil(),
                reject_reason(&e),
                serde_json::Value::Null,
            )),
        }
    }

    async fn handle_point_update(
        &self,
        user_id: Uuid,
        plan_id: Uuid,
        point_id: Uuid,
        _client_version: i32,
        payload: serde_json::Value,
    ) -> Result<ServerMessage, ServerMessage> {
        let req: UpdatePointRequest = serde_json::from_value(payload).map_err(|e| {
            reject(
                "point.update",
                point_id,
                format!("invalid_payload: {e}"),
                serde_json::Value::Null,
            )
        })?;

        match self
            .point_service
            .update_point(plan_id, point_id, user_id, req)
            .await
        {
            Ok(point) => Ok(ack("point.update", point.id, &point, user_id)),
            Err(e) => {
                let current = self.current_point(plan_id, user_id, point_id).await;
                Err(reject("point.update", point_id, reject_reason(&e), current))
            }
        }
    }

    async fn handle_point_delete(
        &self,
        user_id: Uuid,
        plan_id: Uuid,
        point_id: Uuid,
    ) -> Result<ServerMessage, ServerMessage> {
        match self
            .point_service
            .delete_point(plan_id, point_id, user_id)
            .await
        {
            // CASCADE fan-out (broadcasting the connections a deleted point took
            // down) is Task 8. For now the ack just confirms the delete.
            Ok(()) => Ok(ServerMessage::OpAck {
                client_op_id: String::new(),
                op_type: "point.delete".to_string(),
                resource_id: point_id,
                result: serde_json::json!({ "deleted": true }),
                resource_version: 0,
                user_id,
                user_display_name: String::new(),
            }),
            Err(e) => Err(reject(
                "point.delete",
                point_id,
                reject_reason(&e),
                serde_json::Value::Null,
            )),
        }
    }

    async fn handle_point_reorder(
        &self,
        user_id: Uuid,
        plan_id: Uuid,
        payload: serde_json::Value,
    ) -> Result<ServerMessage, ServerMessage> {
        let ordered_ids: Vec<Uuid> = match payload.get("ordered_point_ids") {
            Some(v) => serde_json::from_value(v.clone()).map_err(|e| {
                reject(
                    "point.reorder",
                    Uuid::nil(),
                    format!("invalid_payload: {e}"),
                    serde_json::Value::Null,
                )
            })?,
            None => {
                return Err(reject(
                    "point.reorder",
                    Uuid::nil(),
                    "invalid_payload: missing ordered_point_ids".to_string(),
                    serde_json::Value::Null,
                ));
            }
        };

        match self
            .point_service
            .reorder_points(plan_id, user_id, ordered_ids)
            .await
        {
            Ok(()) => Ok(ServerMessage::OpAck {
                client_op_id: String::new(),
                op_type: "point.reorder".to_string(),
                resource_id: Uuid::nil(),
                result: serde_json::json!({ "reordered": true }),
                resource_version: 0,
                user_id,
                user_display_name: String::new(),
            }),
            Err(e) => Err(reject(
                "point.reorder",
                Uuid::nil(),
                reject_reason(&e),
                serde_json::Value::Null,
            )),
        }
    }

    /// Moving a point to another day is an update that touches only `day_index`;
    /// there is no dedicated service method. The repo recomputes `sort_order` for
    /// the destination day when `day_index` changes.
    async fn handle_point_move_day(
        &self,
        user_id: Uuid,
        plan_id: Uuid,
        point_id: Uuid,
        _client_version: i32,
        payload: serde_json::Value,
    ) -> Result<ServerMessage, ServerMessage> {
        let new_day_index = match payload.get("new_day_index").and_then(|v| v.as_i64()) {
            Some(n) => n as i32,
            None => {
                return Err(reject(
                    "point.move_day",
                    point_id,
                    "invalid_payload: missing new_day_index".to_string(),
                    serde_json::Value::Null,
                ));
            }
        };

        let req = UpdatePointRequest {
            name: None,
            address: None,
            amap_poi_id: None,
            city: None,
            point_type: None,
            longitude: None,
            latitude: None,
            stay_minutes: None,
            tags: None,
            day_index: Some(new_day_index),
            note: None,
            photos: None,
        };

        match self
            .point_service
            .update_point(plan_id, point_id, user_id, req)
            .await
        {
            Ok(point) => Ok(ack("point.move_day", point.id, &point, user_id)),
            Err(e) => {
                let current = self.current_point(plan_id, user_id, point_id).await;
                Err(reject("point.move_day", point_id, reject_reason(&e), current))
            }
        }
    }

    /// Best-effort server snapshot of a point for an `OpReject.current` payload so
    /// the client can reconcile. There is no `get_point`, so this lists the plan's
    /// points and picks the match; any failure degrades to `null`.
    async fn current_point(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        point_id: Uuid,
    ) -> serde_json::Value {
        match self.point_service.list_points(plan_id, user_id).await {
            Ok(points) => points
                .into_iter()
                .find(|p| p.id == point_id)
                .and_then(|p| serde_json::to_value(&p).ok())
                .unwrap_or(serde_json::Value::Null),
            Err(_) => serde_json::Value::Null,
        }
    }
}

/// Build an `OpAck` from a persisted point. `client_op_id`/`user_display_name`
/// are filled by the socket layer.
fn ack(
    op_type: &str,
    resource_id: Uuid,
    point: &domain::plan_point::PlanPoint,
    user_id: Uuid,
) -> ServerMessage {
    ServerMessage::OpAck {
        client_op_id: String::new(),
        op_type: op_type.to_string(),
        resource_id,
        result: serde_json::to_value(point).unwrap_or(serde_json::Value::Null),
        resource_version: point.resource_version,
        user_id,
        user_display_name: String::new(),
    }
}

/// Build an `OpReject`. `client_op_id` is filled by the socket layer.
fn reject(
    op_type: &str,
    resource_id: Uuid,
    reason: String,
    current: serde_json::Value,
) -> ServerMessage {
    ServerMessage::OpReject {
        client_op_id: String::new(),
        op_type: op_type.to_string(),
        resource_id,
        reason,
        current,
    }
}

/// Map a domain error to a stable machine-readable reject code the frontend keys on.
fn reject_reason(err: &DomainError) -> String {
    match err {
        DomainError::NotFound(_) => "not_found",
        DomainError::Unauthorized => "unauthorized",
        DomainError::Forbidden(_) => "forbidden",
        DomainError::Conflict(_) => "conflict",
        DomainError::Validation(_) => "validation",
        DomainError::VersionConflict => "version_conflict",
        DomainError::RateLimited(_) => "rate_limited",
        DomainError::Internal(_) => "internal",
    }
    .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use application::ports::{MemberRepository, PlanRepository, PointRepository};
    use async_trait::async_trait;
    use chrono::Utc;
    use domain::pagination::{PaginatedResult, PaginationParams};
    use domain::plan_member::{MemberRole, MemberStatus, PlanMember};
    use domain::plan_point::PlanPoint;
    use domain::trip_plan::{CreatePlanRequest, PlanVisibility, TripPlan, UpdatePlanRequest};
    use rust_decimal::Decimal;

    // --- Fakes ---------------------------------------------------------------
    // Minimal repositories: owner always resolves, points echo back a stored id.

    struct FakePlanRepo {
        plan: TripPlan,
    }

    #[async_trait]
    impl PlanRepository for FakePlanRepo {
        async fn create(&self, _o: Uuid, _r: &CreatePlanRequest) -> Result<TripPlan, DomainError> {
            unimplemented!()
        }
        async fn find_by_id(&self, _id: Uuid) -> Result<Option<TripPlan>, DomainError> {
            Ok(Some(self.plan.clone()))
        }
        async fn list_by_owner(
            &self,
            _o: Uuid,
            _p: &PaginationParams,
        ) -> Result<PaginatedResult<TripPlan>, DomainError> {
            unimplemented!()
        }
        async fn update(&self, _id: Uuid, _r: &UpdatePlanRequest) -> Result<TripPlan, DomainError> {
            unimplemented!()
        }
        async fn list_public(
            &self,
            _p: &PaginationParams,
            _c: Option<&str>,
        ) -> Result<PaginatedResult<TripPlan>, DomainError> {
            unimplemented!()
        }
        async fn soft_delete(&self, _id: Uuid) -> Result<(), DomainError> {
            unimplemented!()
        }
    }

    struct FakePointRepo {
        point_id: Uuid,
        points: Vec<PlanPoint>,
    }

    #[async_trait]
    impl PointRepository for FakePointRepo {
        async fn create(
            &self,
            plan_id: Uuid,
            created_by: Uuid,
            req: &CreatePointRequest,
        ) -> Result<PlanPoint, DomainError> {
            Ok(sample_point(self.point_id, plan_id, created_by, &req.name, req.day_index))
        }
        async fn create_many(
            &self,
            _p: Uuid,
            _c: Uuid,
            _r: &[CreatePointRequest],
        ) -> Result<Vec<PlanPoint>, DomainError> {
            unimplemented!()
        }
        async fn list_by_plan(&self, _plan_id: Uuid) -> Result<Vec<PlanPoint>, DomainError> {
            Ok(self.points.clone())
        }
        async fn update(
            &self,
            plan_id: Uuid,
            point_id: Uuid,
            req: &UpdatePointRequest,
        ) -> Result<PlanPoint, DomainError> {
            Ok(sample_point(
                point_id,
                plan_id,
                Uuid::new_v4(),
                req.name.as_deref().unwrap_or("point"),
                req.day_index.unwrap_or(1),
            ))
        }
        async fn append_photos(
            &self,
            _p: Uuid,
            _id: Uuid,
            _u: &[String],
        ) -> Result<PlanPoint, DomainError> {
            unimplemented!()
        }
        async fn delete(&self, _plan_id: Uuid, _point_id: Uuid) -> Result<(), DomainError> {
            Ok(())
        }
        async fn reorder(&self, _plan_id: Uuid, _ids: &[Uuid]) -> Result<(), DomainError> {
            Ok(())
        }
    }

    #[derive(Default)]
    struct FakeMemberRepo {
        membership: Option<PlanMember>,
    }

    #[async_trait]
    impl MemberRepository for FakeMemberRepo {
        async fn invite(
            &self,
            _p: Uuid,
            _u: Uuid,
            _r: MemberRole,
            _b: Uuid,
        ) -> Result<PlanMember, DomainError> {
            unimplemented!()
        }
        async fn find_by_id(&self, _id: Uuid) -> Result<Option<PlanMember>, DomainError> {
            unimplemented!()
        }
        async fn list_by_plan(&self, _p: Uuid) -> Result<Vec<PlanMember>, DomainError> {
            unimplemented!()
        }
        async fn update_status(&self, _id: Uuid, _s: MemberStatus) -> Result<(), DomainError> {
            unimplemented!()
        }
        async fn update_role_status(
            &self,
            _id: Uuid,
            _r: Option<MemberRole>,
            _s: Option<MemberStatus>,
        ) -> Result<(), DomainError> {
            unimplemented!()
        }
        async fn delete(&self, _id: Uuid) -> Result<(), DomainError> {
            unimplemented!()
        }
        async fn find_membership(
            &self,
            _p: Uuid,
            _u: Uuid,
        ) -> Result<Option<PlanMember>, DomainError> {
            Ok(self.membership.clone())
        }
        async fn list_plans_for_user(
            &self,
            _u: Uuid,
        ) -> Result<Vec<(TripPlan, MemberRole)>, DomainError> {
            unimplemented!()
        }
    }

    fn sample_point(
        id: Uuid,
        plan_id: Uuid,
        created_by: Uuid,
        name: &str,
        day_index: i32,
    ) -> PlanPoint {
        PlanPoint {
            id,
            plan_id,
            day_index,
            sort_order: 1,
            name: name.into(),
            address: None,
            amap_poi_id: None,
            city: Some("杭州".into()),
            point_type: None,
            longitude: Decimal::new(1201413, 4),
            latitude: Decimal::new(302592, 4),
            stay_minutes: None,
            tags: vec![],
            photos: vec![],
            note: None,
            resource_version: 7,
            created_by,
            created_at: Utc::now(),
            updated_at: Utc::now(),
            deleted_at: None,
        }
    }

    fn sample_plan(owner_id: Uuid, plan_id: Uuid) -> TripPlan {
        TripPlan {
            id: plan_id,
            owner_id,
            title: "测试规划".into(),
            destination_city: "杭州".into(),
            start_date: None,
            end_date: None,
            description: None,
            visibility: PlanVisibility::Private,
            cover_image_url: None,
            day_count: 3,
            resource_version: 1,
            published_at: None,
            created_at: Utc::now(),
            updated_at: Utc::now(),
            deleted_at: None,
        }
    }

    /// Handler whose plan is owned by `owner_id`; `point_id` is the id echoed by
    /// create/update. No membership, so non-owners are non-members.
    fn make_handler(owner_id: Uuid, plan_id: Uuid, point_id: Uuid) -> OpHandler {
        let service = PointService::new(
            Arc::new(FakePointRepo {
                point_id,
                points: vec![sample_point(point_id, plan_id, owner_id, "西湖", 1)],
            }),
            Arc::new(FakePlanRepo {
                plan: sample_plan(owner_id, plan_id),
            }),
            Arc::new(FakeMemberRepo::default()),
        );
        OpHandler::new(Arc::new(service))
    }

    fn add_payload(day_index: i32) -> serde_json::Value {
        serde_json::json!({
            "day_index": day_index,
            "name": "外滩",
            "longitude": "121.490000",
            "latitude": "31.240000",
            "city": "上海"
        })
    }

    #[tokio::test]
    async fn unknown_op_type_is_rejected() {
        let (owner, plan, point) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        let handler = make_handler(owner, plan, point);

        let result = handler
            .handle_point_op(owner, plan, "point.frobnicate", point, 1, serde_json::json!({}))
            .await;

        match result {
            Err(ServerMessage::OpReject { reason, op_type, .. }) => {
                assert_eq!(reason, "unknown_op_type");
                assert_eq!(op_type, "point.frobnicate");
            }
            other => panic!("expected OpReject, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn point_add_returns_ack_with_server_version() {
        let (owner, plan, point) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        let handler = make_handler(owner, plan, point);

        let result = handler
            .handle_point_op(owner, plan, "point.add", Uuid::nil(), 0, add_payload(2))
            .await;

        match result {
            Ok(ServerMessage::OpAck {
                op_type,
                resource_id,
                resource_version,
                user_id,
                client_op_id,
                ..
            }) => {
                assert_eq!(op_type, "point.add");
                assert_eq!(resource_id, point);
                assert_eq!(resource_version, 7, "ack carries the server's stored version");
                assert_eq!(user_id, owner);
                assert!(client_op_id.is_empty(), "socket layer fills client_op_id");
            }
            other => panic!("expected OpAck, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn point_add_invalid_payload_is_rejected() {
        let (owner, plan, point) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        let handler = make_handler(owner, plan, point);

        // Missing required fields (name, coords) -> deserialization fails.
        let result = handler
            .handle_point_op(owner, plan, "point.add", Uuid::nil(), 0, serde_json::json!({"foo": 1}))
            .await;

        match result {
            Err(ServerMessage::OpReject { reason, .. }) => {
                assert!(reason.starts_with("invalid_payload"), "got {reason}");
            }
            other => panic!("expected OpReject, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn point_add_by_non_member_is_forbidden() {
        let (owner, plan, point) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        let stranger = Uuid::new_v4();
        let handler = make_handler(owner, plan, point);

        let result = handler
            .handle_point_op(stranger, plan, "point.add", Uuid::nil(), 0, add_payload(1))
            .await;

        match result {
            Err(ServerMessage::OpReject { reason, .. }) => assert_eq!(reason, "forbidden"),
            other => panic!("expected OpReject, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn point_update_returns_ack() {
        let (owner, plan, point) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        let handler = make_handler(owner, plan, point);

        let result = handler
            .handle_point_op(
                owner,
                plan,
                "point.update",
                point,
                7,
                serde_json::json!({ "name": "新名字" }),
            )
            .await;

        match result {
            Ok(ServerMessage::OpAck { op_type, resource_id, .. }) => {
                assert_eq!(op_type, "point.update");
                assert_eq!(resource_id, point);
            }
            other => panic!("expected OpAck, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn point_delete_returns_ack() {
        let (owner, plan, point) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        let handler = make_handler(owner, plan, point);

        let result = handler
            .handle_point_op(owner, plan, "point.delete", point, 0, serde_json::Value::Null)
            .await;

        match result {
            Ok(ServerMessage::OpAck { op_type, resource_id, result, .. }) => {
                assert_eq!(op_type, "point.delete");
                assert_eq!(resource_id, point);
                assert_eq!(result["deleted"], true);
            }
            other => panic!("expected OpAck, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn point_reorder_returns_ack() {
        let (owner, plan, point) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        let handler = make_handler(owner, plan, point);

        let payload = serde_json::json!({ "ordered_point_ids": [point, Uuid::new_v4()] });
        let result = handler
            .handle_point_op(owner, plan, "point.reorder", Uuid::nil(), 0, payload)
            .await;

        match result {
            Ok(ServerMessage::OpAck { op_type, result, .. }) => {
                assert_eq!(op_type, "point.reorder");
                assert_eq!(result["reordered"], true);
            }
            other => panic!("expected OpAck, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn point_reorder_missing_ids_is_rejected() {
        let (owner, plan, point) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        let handler = make_handler(owner, plan, point);

        // Missing ordered_point_ids key -> reject instead of a false ack.
        let result = handler
            .handle_point_op(owner, plan, "point.reorder", Uuid::nil(), 0, serde_json::json!({}))
            .await;

        match result {
            Err(ServerMessage::OpReject { reason, .. }) => {
                assert!(reason.starts_with("invalid_payload"), "got {reason}");
            }
            other => panic!("expected OpReject, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn point_reorder_malformed_ids_is_rejected() {
        let (owner, plan, point) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        let handler = make_handler(owner, plan, point);

        // Wrong-typed value (not an array of UUIDs) -> deserialization fails.
        let payload = serde_json::json!({ "ordered_point_ids": "not-an-array" });
        let result = handler
            .handle_point_op(owner, plan, "point.reorder", Uuid::nil(), 0, payload)
            .await;

        match result {
            Err(ServerMessage::OpReject { reason, .. }) => {
                assert!(reason.starts_with("invalid_payload"), "got {reason}");
            }
            other => panic!("expected OpReject, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn point_move_day_updates_day_index() {
        let (owner, plan, point) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        let handler = make_handler(owner, plan, point);

        let result = handler
            .handle_point_op(
                owner,
                plan,
                "point.move_day",
                point,
                7,
                serde_json::json!({ "new_day_index": 3 }),
            )
            .await;

        match result {
            Ok(ServerMessage::OpAck { op_type, result, .. }) => {
                assert_eq!(op_type, "point.move_day");
                assert_eq!(result["day_index"], 3);
            }
            other => panic!("expected OpAck, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn point_move_day_missing_index_is_rejected() {
        let (owner, plan, point) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        let handler = make_handler(owner, plan, point);

        let result = handler
            .handle_point_op(owner, plan, "point.move_day", point, 7, serde_json::json!({}))
            .await;

        match result {
            Err(ServerMessage::OpReject { reason, .. }) => {
                assert!(reason.starts_with("invalid_payload"), "got {reason}");
            }
            other => panic!("expected OpReject, got {other:?}"),
        }
    }
}
