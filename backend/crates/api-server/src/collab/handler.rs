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
//! Every mutating op carries a `client_version` from the wire and enforces
//! optimistic locking at the repository layer. Point updates
//! (`point.update`/`point.move_day`) and connection mode updates pass
//! `Some(client_version)` down to `PointRepository::update` /
//! `ConnectionRepository::update_mode`, which guard the write with
//! `WHERE resource_version = $n`, bump the version, and return
//! `DomainError::VersionConflict` on a stale write. The handler maps that to a
//! `version_conflict` reject carrying the server's `current` state so the client can
//! reconcile. Plan updates follow the same contract via
//! `UpdatePlanRequest.resource_version`. `point.reorder` bumps the version of every
//! reordered point but is not itself version-checked (the wire sends no per-point
//! versions for a reorder).

use std::sync::Arc;

use application::connection_service::ConnectionService;
use application::plan_service::PlanService;
use application::point_service::PointService;
use domain::error::DomainError;
use domain::plan_connection::{CreateConnectionRequest, UpdateConnectionRequest};
use domain::plan_operation::{ActorKind, OpContext};
use domain::plan_point::{CreatePointRequest, UpdatePointRequest};
use domain::trip_plan::UpdatePlanRequest;
use serde::Serialize;
use uuid::Uuid;

use super::message::ServerMessage;

pub struct OpHandler {
    point_service: Arc<PointService>,
    connection_service: Arc<ConnectionService>,
    plan_service: Arc<PlanService>,
}

impl OpHandler {
    pub fn new(
        point_service: Arc<PointService>,
        connection_service: Arc<ConnectionService>,
        plan_service: Arc<PlanService>,
    ) -> Self {
        Self {
            point_service,
            connection_service,
            plan_service,
        }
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
            "point.delete" => {
                self.handle_point_delete(user_id, plan_id, resource_id)
                    .await
            }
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

        let ctx = OpContext::new(user_id, ActorKind::User);
        match self
            .point_service
            .add_point(plan_id, user_id, req, &ctx)
            .await
        {
            Ok(point) => Ok(ack(
                "point.add",
                point.id,
                &point,
                point.resource_version,
                user_id,
            )),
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
        client_version: i32,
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

        let ctx = OpContext::new(user_id, ActorKind::User);
        match self
            .point_service
            .update_point(plan_id, point_id, user_id, req, Some(client_version), &ctx)
            .await
        {
            Ok(point) => Ok(ack(
                "point.update",
                point.id,
                &point,
                point.resource_version,
                user_id,
            )),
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
        // Enumerate the connections that reference this point BEFORE the delete:
        // the database CASCADE-removes them, so once `delete_point` runs they can
        // no longer be queried. A lookup failure degrades to "no cascade" rather
        // than blocking the delete. `handle_socket` fans these ids out as
        // synthetic `connection.delete` acks.
        let cascaded_connections = self
            .point_service
            .get_affected_connections(plan_id, point_id)
            .await
            .unwrap_or_default();

        let ctx = OpContext::new(user_id, ActorKind::User);
        match self
            .point_service
            .delete_point(plan_id, point_id, user_id, &ctx)
            .await
        {
            Ok(()) => Ok(ServerMessage::OpAck {
                client_op_id: String::new(),
                op_type: "point.delete".to_string(),
                resource_id: point_id,
                result: serde_json::json!({
                    "deleted": true,
                    "cascaded_connections": cascaded_connections,
                }),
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

        let ctx = OpContext::new(user_id, ActorKind::User);
        match self
            .point_service
            .reorder_points(plan_id, user_id, ordered_ids.clone(), &ctx)
            .await
        {
            // The ack carries the final ordered id list so every client (peers
            // that never saw the optimistic reorder) can apply the new order.
            // Reorder bumps each moved point's resource_version in the DB; we
            // fetch the current versions and include them in the ack so peers
            // don't hold stale cached versions (which would cause spurious
            // VersionConflict on their next edit of a reordered point). A
            // list_points failure degrades gracefully to an empty version map
            // rather than failing the ack — peers will reconcile on the next
            // init if needed.
            Ok(()) => {
                let point_versions: serde_json::Value =
                    match self.point_service.list_points(plan_id, user_id).await {
                        Ok(points) => {
                            let map: serde_json::Map<String, serde_json::Value> = points
                                .iter()
                                .filter(|p| ordered_ids.contains(&p.id))
                                .map(|p| (p.id.to_string(), serde_json::json!(p.resource_version)))
                                .collect();
                            serde_json::Value::Object(map)
                        }
                        Err(_) => serde_json::json!({}),
                    };
                Ok(ServerMessage::OpAck {
                    client_op_id: String::new(),
                    op_type: "point.reorder".to_string(),
                    resource_id: Uuid::nil(),
                    result: serde_json::json!({
                        "reordered": true,
                        "ordered_point_ids": ordered_ids,
                        "point_versions": point_versions,
                    }),
                    resource_version: 0,
                    user_id,
                    user_display_name: String::new(),
                })
            }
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
        client_version: i32,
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

        let ctx = OpContext::new(user_id, ActorKind::User);
        match self
            .point_service
            .update_point(plan_id, point_id, user_id, req, Some(client_version), &ctx)
            .await
        {
            Ok(point) => Ok(ack(
                "point.move_day",
                point.id,
                &point,
                point.resource_version,
                user_id,
            )),
            Err(e) => {
                let current = self.current_point(plan_id, user_id, point_id).await;
                Err(reject(
                    "point.move_day",
                    point_id,
                    reject_reason(&e),
                    current,
                ))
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

    // --- Connection ops ------------------------------------------------------

    /// Dispatch one connection op. `Ok(OpAck)` should be broadcast to the room;
    /// `Err(OpReject)` should be sent back to the originating client only.
    pub async fn handle_connection_op(
        &self,
        user_id: Uuid,
        plan_id: Uuid,
        op_type: &str,
        resource_id: Uuid,
        client_version: i32,
        payload: serde_json::Value,
    ) -> Result<ServerMessage, ServerMessage> {
        match op_type {
            "connection.add" => self.handle_connection_add(user_id, plan_id, payload).await,
            "connection.update_mode" => {
                self.handle_connection_update_mode(
                    user_id,
                    plan_id,
                    resource_id,
                    client_version,
                    payload,
                )
                .await
            }
            "connection.delete" => {
                self.handle_connection_delete(user_id, plan_id, resource_id)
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

    async fn handle_connection_add(
        &self,
        user_id: Uuid,
        plan_id: Uuid,
        payload: serde_json::Value,
    ) -> Result<ServerMessage, ServerMessage> {
        let req: CreateConnectionRequest = serde_json::from_value(payload).map_err(|e| {
            reject(
                "connection.add",
                Uuid::nil(),
                format!("invalid_payload: {e}"),
                serde_json::Value::Null,
            )
        })?;

        // M4: both endpoints must belong to this plan before the edge is created,
        // otherwise a crafted op could link points across plans (data pollution).
        match self.point_service.list_points(plan_id, user_id).await {
            Ok(points) => {
                let has_from = points.iter().any(|p| p.id == req.from_point_id);
                let has_to = points.iter().any(|p| p.id == req.to_point_id);
                if !has_from || !has_to {
                    return Err(reject(
                        "connection.add",
                        Uuid::nil(),
                        "validation".to_string(),
                        serde_json::Value::Null,
                    ));
                }
            }
            Err(e) => {
                return Err(reject(
                    "connection.add",
                    Uuid::nil(),
                    reject_reason(&e),
                    serde_json::Value::Null,
                ));
            }
        }

        let ctx = OpContext::new(user_id, ActorKind::User);
        match self
            .connection_service
            .add_connection(plan_id, user_id, req, &ctx)
            .await
        {
            Ok(conn) => Ok(ack(
                "connection.add",
                conn.id,
                &conn,
                conn.resource_version,
                user_id,
            )),
            Err(e) => Err(reject(
                "connection.add",
                Uuid::nil(),
                reject_reason(&e),
                serde_json::Value::Null,
            )),
        }
    }

    async fn handle_connection_update_mode(
        &self,
        user_id: Uuid,
        plan_id: Uuid,
        connection_id: Uuid,
        client_version: i32,
        payload: serde_json::Value,
    ) -> Result<ServerMessage, ServerMessage> {
        let req: UpdateConnectionRequest = serde_json::from_value(payload).map_err(|e| {
            reject(
                "connection.update_mode",
                connection_id,
                format!("invalid_payload: {e}"),
                serde_json::Value::Null,
            )
        })?;

        let ctx = OpContext::new(user_id, ActorKind::User);
        match self
            .connection_service
            .update_connection(
                plan_id,
                connection_id,
                user_id,
                req,
                Some(client_version),
                &ctx,
            )
            .await
        {
            Ok(conn) => Ok(ack(
                "connection.update_mode",
                conn.id,
                &conn,
                conn.resource_version,
                user_id,
            )),
            Err(e) => {
                let current = self
                    .current_connection(plan_id, user_id, connection_id)
                    .await;
                Err(reject(
                    "connection.update_mode",
                    connection_id,
                    reject_reason(&e),
                    current,
                ))
            }
        }
    }

    async fn handle_connection_delete(
        &self,
        user_id: Uuid,
        plan_id: Uuid,
        connection_id: Uuid,
    ) -> Result<ServerMessage, ServerMessage> {
        let ctx = OpContext::new(user_id, ActorKind::User);
        match self
            .connection_service
            .delete_connection(plan_id, connection_id, user_id, &ctx)
            .await
        {
            Ok(()) => Ok(ServerMessage::OpAck {
                client_op_id: String::new(),
                op_type: "connection.delete".to_string(),
                resource_id: connection_id,
                result: serde_json::json!({ "deleted": true }),
                resource_version: 0,
                user_id,
                user_display_name: String::new(),
            }),
            Err(e) => Err(reject(
                "connection.delete",
                connection_id,
                reject_reason(&e),
                serde_json::Value::Null,
            )),
        }
    }

    /// Best-effort server snapshot of a connection for an `OpReject.current`
    /// payload. There is no `get_connection`, so this lists the plan's
    /// connections and picks the match; any failure degrades to `null`.
    async fn current_connection(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        connection_id: Uuid,
    ) -> serde_json::Value {
        match self
            .connection_service
            .list_connections(plan_id, user_id)
            .await
        {
            Ok(conns) => conns
                .into_iter()
                .find(|c| c.id == connection_id)
                .and_then(|c| serde_json::to_value(&c).ok())
                .unwrap_or(serde_json::Value::Null),
            Err(_) => serde_json::Value::Null,
        }
    }

    // --- Plan ops ------------------------------------------------------------

    /// Dispatch one plan op. `Ok(OpAck)` should be broadcast to the room;
    /// `Err(OpReject)` should be sent back to the originating client only.
    pub async fn handle_plan_op(
        &self,
        user_id: Uuid,
        plan_id: Uuid,
        op_type: &str,
        client_version: i32,
        payload: serde_json::Value,
    ) -> Result<ServerMessage, ServerMessage> {
        match op_type {
            "plan.update" => {
                self.handle_plan_update(user_id, plan_id, client_version, payload)
                    .await
            }
            _ => Err(reject(
                op_type,
                plan_id,
                "unknown_op_type".to_string(),
                serde_json::Value::Null,
            )),
        }
    }

    async fn handle_plan_update(
        &self,
        user_id: Uuid,
        plan_id: Uuid,
        client_version: i32,
        mut payload: serde_json::Value,
    ) -> Result<ServerMessage, ServerMessage> {
        // The op frame's `resource_version` is authoritative for optimistic
        // locking, so stamp it into the request the service version-checks
        // against rather than trusting a duplicate in the payload body.
        if let serde_json::Value::Object(map) = &mut payload {
            map.insert(
                "resource_version".to_string(),
                serde_json::json!(client_version),
            );
        }

        let req: UpdatePlanRequest = serde_json::from_value(payload).map_err(|e| {
            reject(
                "plan.update",
                plan_id,
                format!("invalid_payload: {e}"),
                serde_json::Value::Null,
            )
        })?;

        let ctx = OpContext::new(user_id, ActorKind::User);
        match self
            .plan_service
            .update_plan(plan_id, user_id, req, &ctx)
            .await
        {
            Ok(plan) => Ok(ack(
                "plan.update",
                plan.id,
                &plan,
                plan.resource_version,
                user_id,
            )),
            Err(e) => {
                let current = self
                    .plan_service
                    .get_plan(plan_id, user_id)
                    .await
                    .ok()
                    .and_then(|p| serde_json::to_value(&p).ok())
                    .unwrap_or(serde_json::Value::Null);
                Err(reject("plan.update", plan_id, reject_reason(&e), current))
            }
        }
    }
}

/// Build an `OpAck` from a persisted resource. `client_op_id`/`user_display_name`
/// are filled by the socket layer.
fn ack<T: Serialize>(
    op_type: &str,
    resource_id: Uuid,
    resource: &T,
    resource_version: i32,
    user_id: Uuid,
) -> ServerMessage {
    ServerMessage::OpAck {
        client_op_id: String::new(),
        op_type: op_type.to_string(),
        resource_id,
        result: serde_json::to_value(resource).unwrap_or(serde_json::Value::Null),
        resource_version,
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
    use application::ports::{
        ConnectionRepository, MemberRepository, PlanRepository, PointRepository,
    };
    use async_trait::async_trait;
    use chrono::Utc;
    use domain::pagination::{PaginatedResult, PaginationParams};
    use domain::plan_connection::PlanConnection;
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
        async fn update(
            &self,
            _id: Uuid,
            r: &UpdatePlanRequest,
            _ctx: &domain::plan_operation::OpContext,
        ) -> Result<TripPlan, DomainError> {
            // Echo an updated plan the way the real repo would: apply changed
            // fields and bump the version so the ack carries the new value.
            let mut updated = self.plan.clone();
            if let Some(title) = &r.title {
                updated.title = title.clone();
            }
            updated.resource_version += 1;
            Ok(updated)
        }
        async fn list_public(
            &self,
            _p: &PaginationParams,
            _c: Option<&str>,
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
            _ctx: &domain::plan_operation::OpContext,
        ) -> Result<PlanPoint, DomainError> {
            Ok(sample_point(
                self.point_id,
                plan_id,
                created_by,
                &req.name,
                req.day_index,
            ))
        }
        async fn create_many(
            &self,
            _p: Uuid,
            _c: Uuid,
            _r: &[CreatePointRequest],
            _ctx: &domain::plan_operation::OpContext,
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
            _client_version: Option<i32>,
            _ctx: &domain::plan_operation::OpContext,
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
            Ok(())
        }
        async fn reorder(
            &self,
            _plan_id: Uuid,
            _ids: &[Uuid],
            _ctx: &domain::plan_operation::OpContext,
        ) -> Result<(), DomainError> {
            Ok(())
        }

        async fn restore_point(
            &self,
            _plan_id: Uuid,
            _point_id: Uuid,
            _snapshot: &serde_json::Value,
        ) -> Result<PlanPoint, DomainError> {
            unimplemented!()
        }

        async fn remove_point_for_undo(
            &self,
            _plan_id: Uuid,
            _point_id: Uuid,
        ) -> Result<(), DomainError> {
            unimplemented!()
        }
    }

    struct FakeConnectionRepo {
        connection_id: Uuid,
        connections: Vec<PlanConnection>,
    }

    #[async_trait]
    impl ConnectionRepository for FakeConnectionRepo {
        async fn create(
            &self,
            plan_id: Uuid,
            created_by: Uuid,
            req: &CreateConnectionRequest,
            _ctx: &domain::plan_operation::OpContext,
        ) -> Result<PlanConnection, DomainError> {
            Ok(sample_connection(
                self.connection_id,
                plan_id,
                created_by,
                req.from_point_id,
                req.to_point_id,
                req.mode.as_deref().unwrap_or("driving"),
            ))
        }
        async fn list_by_plan(&self, _plan_id: Uuid) -> Result<Vec<PlanConnection>, DomainError> {
            Ok(self.connections.clone())
        }
        async fn update_mode(
            &self,
            plan_id: Uuid,
            id: Uuid,
            mode: &str,
            _client_version: Option<i32>,
            _ctx: &domain::plan_operation::OpContext,
        ) -> Result<PlanConnection, DomainError> {
            Ok(sample_connection(
                id,
                plan_id,
                Uuid::new_v4(),
                Uuid::new_v4(),
                Uuid::new_v4(),
                mode,
            ))
        }
        async fn delete(
            &self,
            _plan_id: Uuid,
            _id: Uuid,
            _ctx: &domain::plan_operation::OpContext,
        ) -> Result<(), DomainError> {
            Ok(())
        }

        async fn restore_connection(
            &self,
            _plan_id: Uuid,
            _id: Uuid,
            _snapshot: &serde_json::Value,
        ) -> Result<PlanConnection, DomainError> {
            unimplemented!()
        }

        async fn remove_connection_for_undo(
            &self,
            _plan_id: Uuid,
            _id: Uuid,
        ) -> Result<(), DomainError> {
            unimplemented!()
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
        async fn list_accepted_collaborators(
            &self,
            _plan_id: Uuid,
        ) -> Result<Vec<domain::plan_member::PlanCollaborator>, DomainError> {
            Ok(vec![])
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

    fn sample_connection(
        id: Uuid,
        plan_id: Uuid,
        created_by: Uuid,
        from_point_id: Uuid,
        to_point_id: Uuid,
        mode: &str,
    ) -> PlanConnection {
        PlanConnection {
            id,
            plan_id,
            from_point_id,
            to_point_id,
            mode: mode.into(),
            resource_version: 4,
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
            cities: vec!["杭州".into()],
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

    /// Handler whose plan is owned by `owner_id`; `point_id`/`conn_id` are the ids
    /// echoed by create/update. No membership, so non-owners are non-members.
    fn make_handler(owner_id: Uuid, plan_id: Uuid, point_id: Uuid, conn_id: Uuid) -> OpHandler {
        let point_service = PointService::new(
            Arc::new(FakePointRepo {
                point_id,
                points: vec![sample_point(point_id, plan_id, owner_id, "西湖", 1)],
            }),
            Arc::new(FakePlanRepo {
                plan: sample_plan(owner_id, plan_id),
            }),
            Arc::new(FakeMemberRepo::default()),
            // Seed one connection that references `point_id`, so deleting the
            // point reports `conn_id` as a CASCADE-affected connection.
            Arc::new(FakeConnectionRepo {
                connection_id: conn_id,
                connections: vec![sample_connection(
                    conn_id,
                    plan_id,
                    owner_id,
                    point_id,
                    Uuid::new_v4(),
                    "driving",
                )],
            }),
        );
        let connection_service = ConnectionService::new(
            Arc::new(FakeConnectionRepo {
                connection_id: conn_id,
                connections: vec![sample_connection(
                    conn_id,
                    plan_id,
                    owner_id,
                    Uuid::new_v4(),
                    Uuid::new_v4(),
                    "driving",
                )],
            }),
            Arc::new(FakePlanRepo {
                plan: sample_plan(owner_id, plan_id),
            }),
            Arc::new(FakeMemberRepo::default()),
        );
        let plan_service = PlanService::new(
            Arc::new(FakePlanRepo {
                plan: sample_plan(owner_id, plan_id),
            }),
            Arc::new(FakeMemberRepo::default()),
        );
        OpHandler::new(
            Arc::new(point_service),
            Arc::new(connection_service),
            Arc::new(plan_service),
        )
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
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let handler = make_handler(owner, plan, point, conn);

        let result = handler
            .handle_point_op(
                owner,
                plan,
                "point.frobnicate",
                point,
                1,
                serde_json::json!({}),
            )
            .await;

        match result {
            Err(ServerMessage::OpReject {
                reason, op_type, ..
            }) => {
                assert_eq!(reason, "unknown_op_type");
                assert_eq!(op_type, "point.frobnicate");
            }
            other => panic!("expected OpReject, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn point_add_returns_ack_with_server_version() {
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let handler = make_handler(owner, plan, point, conn);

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
                assert_eq!(
                    resource_version, 7,
                    "ack carries the server's stored version"
                );
                assert_eq!(user_id, owner);
                assert!(client_op_id.is_empty(), "socket layer fills client_op_id");
            }
            other => panic!("expected OpAck, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn point_add_invalid_payload_is_rejected() {
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let handler = make_handler(owner, plan, point, conn);

        // Missing required fields (name, coords) -> deserialization fails.
        let result = handler
            .handle_point_op(
                owner,
                plan,
                "point.add",
                Uuid::nil(),
                0,
                serde_json::json!({"foo": 1}),
            )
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
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let stranger = Uuid::new_v4();
        let handler = make_handler(owner, plan, point, conn);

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
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let handler = make_handler(owner, plan, point, conn);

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
            Ok(ServerMessage::OpAck {
                op_type,
                resource_id,
                ..
            }) => {
                assert_eq!(op_type, "point.update");
                assert_eq!(resource_id, point);
            }
            other => panic!("expected OpAck, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn point_delete_returns_ack() {
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let handler = make_handler(owner, plan, point, conn);

        let result = handler
            .handle_point_op(
                owner,
                plan,
                "point.delete",
                point,
                0,
                serde_json::Value::Null,
            )
            .await;

        match result {
            Ok(ServerMessage::OpAck {
                op_type,
                resource_id,
                result,
                ..
            }) => {
                assert_eq!(op_type, "point.delete");
                assert_eq!(resource_id, point);
                assert_eq!(result["deleted"], true);
                // The seeded connection references the deleted point, so it is
                // reported for CASCADE fan-out.
                let cascaded = result["cascaded_connections"]
                    .as_array()
                    .expect("cascaded_connections is an array");
                assert_eq!(cascaded.len(), 1);
                assert_eq!(cascaded[0], serde_json::json!(conn));
            }
            other => panic!("expected OpAck, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn point_reorder_returns_ack() {
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let handler = make_handler(owner, plan, point, conn);

        let second = Uuid::new_v4();
        let payload = serde_json::json!({ "ordered_point_ids": [point, second] });
        let result = handler
            .handle_point_op(owner, plan, "point.reorder", Uuid::nil(), 0, payload)
            .await;

        match result {
            Ok(ServerMessage::OpAck {
                op_type, result, ..
            }) => {
                assert_eq!(op_type, "point.reorder");
                assert_eq!(result["reordered"], true);
                // The ack echoes the final order so peers can apply it.
                assert_eq!(
                    result["ordered_point_ids"],
                    serde_json::json!([point, second])
                );
                // point_versions must be present and carry the seeded point's
                // resource_version (7) so peers don't hold stale cached versions
                // after a reorder — which would cause spurious VersionConflict on
                // their next edit of a reordered point.
                let versions = &result["point_versions"];
                assert!(versions.is_object(), "point_versions is an object");
                assert_eq!(
                    versions[point.to_string()],
                    serde_json::json!(7),
                    "seeded point carries its list_points version"
                );
            }
            other => panic!("expected OpAck, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn point_reorder_missing_ids_is_rejected() {
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let handler = make_handler(owner, plan, point, conn);

        // Missing ordered_point_ids key -> reject instead of a false ack.
        let result = handler
            .handle_point_op(
                owner,
                plan,
                "point.reorder",
                Uuid::nil(),
                0,
                serde_json::json!({}),
            )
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
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let handler = make_handler(owner, plan, point, conn);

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
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let handler = make_handler(owner, plan, point, conn);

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
            Ok(ServerMessage::OpAck {
                op_type, result, ..
            }) => {
                assert_eq!(op_type, "point.move_day");
                assert_eq!(result["day_index"], 3);
            }
            other => panic!("expected OpAck, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn point_move_day_missing_index_is_rejected() {
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let handler = make_handler(owner, plan, point, conn);

        let result = handler
            .handle_point_op(
                owner,
                plan,
                "point.move_day",
                point,
                7,
                serde_json::json!({}),
            )
            .await;

        match result {
            Err(ServerMessage::OpReject { reason, .. }) => {
                assert!(reason.starts_with("invalid_payload"), "got {reason}");
            }
            other => panic!("expected OpReject, got {other:?}"),
        }
    }

    // --- Connection ops ------------------------------------------------------

    fn conn_add_payload(from_point_id: Uuid, to_point_id: Uuid) -> serde_json::Value {
        serde_json::json!({
            "from_point_id": from_point_id,
            "to_point_id": to_point_id,
            "mode": "walking"
        })
    }

    #[tokio::test]
    async fn connection_unknown_op_type_is_rejected() {
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let handler = make_handler(owner, plan, point, conn);

        let result = handler
            .handle_connection_op(
                owner,
                plan,
                "connection.frobnicate",
                conn,
                1,
                serde_json::json!({}),
            )
            .await;

        match result {
            Err(ServerMessage::OpReject {
                reason, op_type, ..
            }) => {
                assert_eq!(reason, "unknown_op_type");
                assert_eq!(op_type, "connection.frobnicate");
            }
            other => panic!("expected OpReject, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn connection_add_returns_ack_with_server_version() {
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let handler = make_handler(owner, plan, point, conn);

        // Both endpoints resolve to the plan's seeded point, so M4's endpoint
        // check passes and the add proceeds.
        let result = handler
            .handle_connection_op(
                owner,
                plan,
                "connection.add",
                Uuid::nil(),
                0,
                conn_add_payload(point, point),
            )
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
                assert_eq!(op_type, "connection.add");
                assert_eq!(resource_id, conn);
                assert_eq!(
                    resource_version, 4,
                    "ack carries the server's stored version"
                );
                assert_eq!(user_id, owner);
                assert!(client_op_id.is_empty(), "socket layer fills client_op_id");
            }
            other => panic!("expected OpAck, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn connection_add_invalid_payload_is_rejected() {
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let handler = make_handler(owner, plan, point, conn);

        // Missing from_point_id/to_point_id -> deserialization fails.
        let result = handler
            .handle_connection_op(
                owner,
                plan,
                "connection.add",
                Uuid::nil(),
                0,
                serde_json::json!({ "mode": "walking" }),
            )
            .await;

        match result {
            Err(ServerMessage::OpReject { reason, .. }) => {
                assert!(reason.starts_with("invalid_payload"), "got {reason}");
            }
            other => panic!("expected OpReject, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn connection_add_by_non_owner_is_forbidden() {
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let stranger = Uuid::new_v4();
        let handler = make_handler(owner, plan, point, conn);

        let result = handler
            .handle_connection_op(
                stranger,
                plan,
                "connection.add",
                Uuid::nil(),
                0,
                conn_add_payload(point, point),
            )
            .await;

        match result {
            Err(ServerMessage::OpReject { reason, .. }) => assert_eq!(reason, "forbidden"),
            other => panic!("expected OpReject, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn connection_add_with_foreign_endpoints_is_rejected() {
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let handler = make_handler(owner, plan, point, conn);

        // Neither endpoint belongs to the plan (only `point` is seeded), so M4's
        // endpoint check rejects the add before it reaches the service.
        let result = handler
            .handle_connection_op(
                owner,
                plan,
                "connection.add",
                Uuid::nil(),
                0,
                conn_add_payload(Uuid::new_v4(), Uuid::new_v4()),
            )
            .await;

        match result {
            Err(ServerMessage::OpReject {
                reason, op_type, ..
            }) => {
                assert_eq!(reason, "validation");
                assert_eq!(op_type, "connection.add");
            }
            other => panic!("expected OpReject, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn connection_update_mode_returns_ack() {
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let handler = make_handler(owner, plan, point, conn);

        let result = handler
            .handle_connection_op(
                owner,
                plan,
                "connection.update_mode",
                conn,
                4,
                serde_json::json!({ "mode": "transit" }),
            )
            .await;

        match result {
            Ok(ServerMessage::OpAck {
                op_type,
                resource_id,
                result,
                ..
            }) => {
                assert_eq!(op_type, "connection.update_mode");
                assert_eq!(resource_id, conn);
                assert_eq!(result["mode"], "transit");
            }
            other => panic!("expected OpAck, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn connection_update_mode_invalid_mode_is_rejected() {
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let handler = make_handler(owner, plan, point, conn);

        // "flying" is not an accepted mode -> service validation fails, and the
        // reject carries the server's current connection for reconciliation.
        let result = handler
            .handle_connection_op(
                owner,
                plan,
                "connection.update_mode",
                conn,
                4,
                serde_json::json!({ "mode": "flying" }),
            )
            .await;

        match result {
            Err(ServerMessage::OpReject {
                reason,
                resource_id,
                current,
                ..
            }) => {
                assert_eq!(reason, "validation");
                assert_eq!(resource_id, conn);
                assert_eq!(current["id"], serde_json::json!(conn));
            }
            other => panic!("expected OpReject, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn connection_delete_returns_ack() {
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let handler = make_handler(owner, plan, point, conn);

        let result = handler
            .handle_connection_op(
                owner,
                plan,
                "connection.delete",
                conn,
                0,
                serde_json::Value::Null,
            )
            .await;

        match result {
            Ok(ServerMessage::OpAck {
                op_type,
                resource_id,
                result,
                ..
            }) => {
                assert_eq!(op_type, "connection.delete");
                assert_eq!(resource_id, conn);
                assert_eq!(result["deleted"], true);
            }
            other => panic!("expected OpAck, got {other:?}"),
        }
    }

    // --- Plan ops ------------------------------------------------------------

    #[tokio::test]
    async fn plan_unknown_op_type_is_rejected() {
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let handler = make_handler(owner, plan, point, conn);

        let result = handler
            .handle_plan_op(owner, plan, "plan.frobnicate", 1, serde_json::json!({}))
            .await;

        match result {
            Err(ServerMessage::OpReject {
                reason,
                op_type,
                resource_id,
                ..
            }) => {
                assert_eq!(reason, "unknown_op_type");
                assert_eq!(op_type, "plan.frobnicate");
                assert_eq!(resource_id, plan);
            }
            other => panic!("expected OpReject, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn plan_update_returns_ack_with_bumped_version() {
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let handler = make_handler(owner, plan, point, conn);

        // sample_plan's resource_version is 1, so client_version 1 matches.
        let result = handler
            .handle_plan_op(
                owner,
                plan,
                "plan.update",
                1,
                serde_json::json!({ "title": "新标题" }),
            )
            .await;

        match result {
            Ok(ServerMessage::OpAck {
                op_type,
                resource_id,
                result,
                resource_version,
                ..
            }) => {
                assert_eq!(op_type, "plan.update");
                assert_eq!(resource_id, plan);
                assert_eq!(result["title"], "新标题");
                assert_eq!(resource_version, 2, "ack carries the bumped version");
            }
            other => panic!("expected OpAck, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn plan_update_version_conflict_carries_current() {
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let handler = make_handler(owner, plan, point, conn);

        // Stale client_version (2) != server version (1) -> version_conflict,
        // and the reject carries the server's current plan for reconciliation.
        let result = handler
            .handle_plan_op(
                owner,
                plan,
                "plan.update",
                2,
                serde_json::json!({ "title": "新标题" }),
            )
            .await;

        match result {
            Err(ServerMessage::OpReject {
                reason,
                resource_id,
                current,
                ..
            }) => {
                assert_eq!(reason, "version_conflict");
                assert_eq!(resource_id, plan);
                assert_eq!(current["resource_version"], 1);
            }
            other => panic!("expected OpReject, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn plan_update_by_non_member_is_forbidden() {
        let (owner, plan, point, conn) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let stranger = Uuid::new_v4();
        let handler = make_handler(owner, plan, point, conn);

        let result = handler
            .handle_plan_op(
                stranger,
                plan,
                "plan.update",
                1,
                serde_json::json!({ "title": "新标题" }),
            )
            .await;

        match result {
            Err(ServerMessage::OpReject { reason, .. }) => assert_eq!(reason, "forbidden"),
            other => panic!("expected OpReject, got {other:?}"),
        }
    }
}
