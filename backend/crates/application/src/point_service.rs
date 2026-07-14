use std::sync::Arc;
use uuid::Uuid;
use validator::Validate;

use domain::error::DomainError;
use domain::plan_member::{MemberRole, MemberStatus};
use domain::plan_operation::OpContext;
use domain::plan_point::{
    BatchCreatePointsRequest, BatchCreatePointsResult, CreatePointRequest, PlanPoint,
    UpdatePointRequest,
};

use crate::ports::{ConnectionRepository, MemberRepository, PlanRepository, PointRepository};

const DUPLICATE_COORD_THRESHOLD: f64 = 0.0002;
const MAX_POINTS_PER_BATCH: usize = 100;

pub struct PointService {
    point_repo: Arc<dyn PointRepository>,
    plan_repo: Arc<dyn PlanRepository>,
    member_repo: Arc<dyn MemberRepository>,
    connection_repo: Arc<dyn ConnectionRepository>,
}

impl PointService {
    pub fn new(
        point_repo: Arc<dyn PointRepository>,
        plan_repo: Arc<dyn PlanRepository>,
        member_repo: Arc<dyn MemberRepository>,
        connection_repo: Arc<dyn ConnectionRepository>,
    ) -> Self {
        Self {
            point_repo,
            plan_repo,
            member_repo,
            connection_repo,
        }
    }

    /// Ensure the plan exists, is live, and `user_id` may edit its points.
    ///
    /// Owners always pass; an accepted editor also passes. Every point operation
    /// (add/update/delete/reorder/photos) is editor-allowed, so there is no
    /// owner-only variant here — mirrors `PlanService::verify_access` but without
    /// the `require_owner` flag.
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

    pub async fn add_point(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        req: CreatePointRequest,
        ctx: &OpContext,
    ) -> Result<PlanPoint, DomainError> {
        req.validate()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        // Owner or accepted editor may add points.
        self.verify_access(user_id, plan_id).await?;
        self.ensure_not_duplicate_point(plan_id, &req).await?;
        let created = self.point_repo.create(plan_id, user_id, &req, ctx).await?;
        self.recompute_cities(plan_id).await?;
        Ok(created)
    }

    /// Recompute and persist the plan's derived cities from its current points.
    async fn recompute_cities(&self, plan_id: Uuid) -> Result<(), DomainError> {
        let points = self.point_repo.list_by_plan(plan_id).await?;
        let cities = domain::cities::derive_cities(&points);
        self.plan_repo.update_cities(plan_id, &cities).await
    }

    /// Adopt a whole AI plan option: insert many points atomically, skipping any
    /// that duplicate existing plan points OR earlier points within the same batch.
    /// Skipped points are counted, not errors. A per-item validation failure aborts
    /// the whole batch (hard 422).
    pub async fn add_points(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        req: BatchCreatePointsRequest,
        ctx: &OpContext,
    ) -> Result<BatchCreatePointsResult, DomainError> {
        if req.points.is_empty() {
            return Err(DomainError::Validation("points must not be empty".into()));
        }
        if req.points.len() > MAX_POINTS_PER_BATCH {
            return Err(DomainError::Validation(format!(
                "too many points in one batch (max {MAX_POINTS_PER_BATCH})"
            )));
        }
        for point in &req.points {
            point
                .validate()
                .map_err(|e| DomainError::Validation(e.to_string()))?;
        }

        // Verify owner-or-editor access once for the whole batch.
        self.verify_access(user_id, plan_id).await?;

        // Build the dedup key set once from existing points, then extend it with each
        // accepted point so later batch items dedupe against earlier ones too.
        let mut seen: Vec<DedupKey> = self
            .point_repo
            .list_by_plan(plan_id)
            .await?
            .iter()
            .map(DedupKey::from_point)
            .collect();

        let mut accepted: Vec<CreatePointRequest> = Vec::new();
        let mut skipped_duplicates = 0usize;
        for point in req.points {
            let key = DedupKey::from_request(&point);
            if seen.iter().any(|existing| key.is_duplicate_of(existing)) {
                skipped_duplicates += 1;
                continue;
            }
            seen.push(key);
            accepted.push(point);
        }

        let created = self
            .point_repo
            .create_many(plan_id, user_id, &accepted, ctx)
            .await?;

        self.recompute_cities(plan_id).await?;

        Ok(BatchCreatePointsResult {
            created,
            skipped_duplicates,
        })
    }

    async fn ensure_not_duplicate_point(
        &self,
        plan_id: Uuid,
        req: &CreatePointRequest,
    ) -> Result<(), DomainError> {
        let existing_points = self.point_repo.list_by_plan(plan_id).await?;
        let requested = DedupKey::from_request(req);

        let duplicate = existing_points
            .iter()
            .map(DedupKey::from_point)
            .any(|existing| requested.is_duplicate_of(&existing));

        if duplicate {
            return Err(DomainError::Conflict(format!(
                "point already exists in this plan: {}",
                req.name
            )));
        }

        Ok(())
    }

    pub async fn list_points(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
    ) -> Result<Vec<PlanPoint>, DomainError> {
        self.verify_access(user_id, plan_id).await?;
        self.point_repo.list_by_plan(plan_id).await
    }

    pub async fn delete_point(
        &self,
        plan_id: Uuid,
        point_id: Uuid,
        user_id: Uuid,
        ctx: &OpContext,
    ) -> Result<(), DomainError> {
        self.verify_access(user_id, plan_id).await?;
        self.point_repo.delete(plan_id, point_id, ctx).await?;
        self.recompute_cities(plan_id).await
    }

    /// Return the ids of connections that reference `point_id` (as either
    /// endpoint) and would therefore be CASCADE-deleted when the point is
    /// removed. Callers query this BEFORE `delete_point` so the deleted rows
    /// can still be enumerated for a fan-out broadcast.
    pub async fn get_affected_connections(
        &self,
        plan_id: Uuid,
        point_id: Uuid,
    ) -> Result<Vec<Uuid>, DomainError> {
        let connections = self.connection_repo.list_by_plan(plan_id).await?;
        let affected: Vec<Uuid> = connections
            .into_iter()
            .filter(|c| c.from_point_id == point_id || c.to_point_id == point_id)
            .map(|c| c.id)
            .collect();
        Ok(affected)
    }

    /// Update a point. `client_version` carries the collab optimistic-lock version
    /// (`Some`); single-writer callers (REST, AI tools) pass `None` to skip the
    /// version predicate. Either way the repo bumps `resource_version`.
    pub async fn update_point(
        &self,
        plan_id: Uuid,
        point_id: Uuid,
        user_id: Uuid,
        req: UpdatePointRequest,
        client_version: Option<i32>,
        ctx: &OpContext,
    ) -> Result<PlanPoint, DomainError> {
        req.validate()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let allowed_types = ["scenic", "food", "hotel", "transit"];
        if let Some(point_type) = req.point_type.as_deref()
            && !allowed_types.contains(&point_type)
        {
            return Err(DomainError::Validation("invalid point_type".into()));
        }

        self.verify_access(user_id, plan_id).await?;
        let updated = self
            .point_repo
            .update(plan_id, point_id, &req, client_version, ctx)
            .await?;
        self.recompute_cities(plan_id).await?;
        Ok(updated)
    }

    pub async fn add_point_photos(
        &self,
        plan_id: Uuid,
        point_id: Uuid,
        user_id: Uuid,
        urls: Vec<String>,
        ctx: &OpContext,
    ) -> Result<PlanPoint, DomainError> {
        self.verify_access(user_id, plan_id).await?;
        self.point_repo
            .append_photos(plan_id, point_id, &urls, ctx)
            .await
    }

    pub async fn reorder_points(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        ordered_ids: Vec<Uuid>,
        ctx: &OpContext,
    ) -> Result<(), DomainError> {
        self.verify_access(user_id, plan_id).await?;
        self.point_repo.reorder(plan_id, &ordered_ids, ctx).await
    }
}

fn normalize_point_name(name: &str) -> String {
    name.split_whitespace()
        .collect::<Vec<_>>()
        .join("")
        .to_lowercase()
}

fn decimal_to_f64(value: &rust_decimal::Decimal) -> f64 {
    value.to_string().parse::<f64>().unwrap_or(0.0)
}

fn coordinates_are_close(lng_a: f64, lat_a: f64, lng_b: f64, lat_b: f64) -> bool {
    (lng_a - lng_b).abs() <= DUPLICATE_COORD_THRESHOLD
        && (lat_a - lat_b).abs() <= DUPLICATE_COORD_THRESHOLD
}

/// Normalized identity used to decide whether two points are the "same place".
/// Shared by single-add (`ensure_not_duplicate_point`) and batch-add (`add_points`)
/// so both use identical rules: same amap_poi_id, OR same normalized name, OR same
/// name with nearby coordinates.
struct DedupKey {
    poi_id: Option<String>,
    name: String,
    lng: f64,
    lat: f64,
}

impl DedupKey {
    fn new(amap_poi_id: Option<&str>, name: &str, lng: f64, lat: f64) -> Self {
        Self {
            poi_id: amap_poi_id
                .map(str::trim)
                .filter(|id| !id.is_empty())
                .map(str::to_string),
            name: normalize_point_name(name),
            lng,
            lat,
        }
    }

    fn from_point(point: &PlanPoint) -> Self {
        Self::new(
            point.amap_poi_id.as_deref(),
            &point.name,
            decimal_to_f64(&point.longitude),
            decimal_to_f64(&point.latitude),
        )
    }

    fn from_request(req: &CreatePointRequest) -> Self {
        Self::new(
            req.amap_poi_id.as_deref(),
            &req.name,
            decimal_to_f64(&req.longitude),
            decimal_to_f64(&req.latitude),
        )
    }

    fn is_duplicate_of(&self, other: &DedupKey) -> bool {
        let same_poi = self
            .poi_id
            .as_deref()
            .zip(other.poi_id.as_deref())
            .is_some_and(|(a, b)| a == b);
        let same_name = !self.name.is_empty() && self.name == other.name;
        let same_nearby_place =
            same_name && coordinates_are_close(self.lng, self.lat, other.lng, other.lat);
        same_poi || same_name || same_nearby_place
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
        plan_operation::{ActorKind, OpContext},
        trip_plan::{CreatePlanRequest, PlanVisibility, TripPlan, UpdatePlanRequest},
    };
    use rust_decimal::Decimal;
    use std::str::FromStr;

    struct MockPlanRepo {
        plan: TripPlan,
        cities_written: std::sync::Mutex<Vec<String>>,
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

        async fn find_by_id(&self, _id: Uuid) -> Result<Option<TripPlan>, DomainError> {
            Ok(Some(self.plan.clone()))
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
            _ctx: &OpContext,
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
            cities: &[String],
        ) -> Result<(), DomainError> {
            *self.cities_written.lock().unwrap() = cities.to_vec();
            Ok(())
        }

        async fn soft_delete(&self, _id: Uuid, _ctx: &OpContext) -> Result<(), DomainError> {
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

    struct MockPointRepo {
        points: Vec<PlanPoint>,
        last_action_id: std::sync::Mutex<Option<Uuid>>,
    }

    #[async_trait]
    impl PointRepository for MockPointRepo {
        async fn create(
            &self,
            _plan_id: Uuid,
            _created_by: Uuid,
            req: &CreatePointRequest,
            ctx: &OpContext,
        ) -> Result<PlanPoint, DomainError> {
            *self.last_action_id.lock().unwrap() = Some(ctx.action_id);
            Ok(make_point(
                _plan_id,
                _created_by,
                &req.name,
                req.amap_poi_id.as_deref(),
                req.longitude,
                req.latitude,
            ))
        }

        async fn create_many(
            &self,
            plan_id: Uuid,
            created_by: Uuid,
            reqs: &[CreatePointRequest],
            _ctx: &OpContext,
        ) -> Result<Vec<PlanPoint>, DomainError> {
            Ok(reqs
                .iter()
                .map(|req| {
                    make_point(
                        plan_id,
                        created_by,
                        &req.name,
                        req.amap_poi_id.as_deref(),
                        req.longitude,
                        req.latitude,
                    )
                })
                .collect())
        }

        async fn list_by_plan(&self, _plan_id: Uuid) -> Result<Vec<PlanPoint>, DomainError> {
            Ok(self.points.clone())
        }

        async fn update(
            &self,
            plan_id: Uuid,
            _point_id: Uuid,
            req: &UpdatePointRequest,
            _client_version: Option<i32>,
            _ctx: &OpContext,
        ) -> Result<PlanPoint, DomainError> {
            Ok(make_point(
                plan_id,
                Uuid::new_v4(),
                req.name.as_deref().unwrap_or("point"),
                req.amap_poi_id.as_deref(),
                req.longitude.unwrap_or(Decimal::ZERO),
                req.latitude.unwrap_or(Decimal::ZERO),
            ))
        }

        async fn append_photos(
            &self,
            _plan_id: Uuid,
            _point_id: Uuid,
            _urls: &[String],
            _ctx: &OpContext,
        ) -> Result<PlanPoint, DomainError> {
            unimplemented!()
        }

        async fn delete(
            &self,
            _plan_id: Uuid,
            _point_id: Uuid,
            _ctx: &OpContext,
        ) -> Result<(), DomainError> {
            Ok(())
        }

        async fn reorder(
            &self,
            _plan_id: Uuid,
            _ordered_ids: &[Uuid],
            _ctx: &OpContext,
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

    /// Membership fake mirroring the one in `plan_service` tests: only
    /// `find_membership` is exercised; every other method fails loudly so an
    /// unexpected call surfaces as a test failure.
    #[derive(Default)]
    struct MockMemberRepo {
        membership: Option<PlanMember>,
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
            unimplemented!()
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
            _plan_id: Uuid,
            _user_id: Uuid,
        ) -> Result<Option<PlanMember>, DomainError> {
            Ok(self.membership.clone())
        }

        async fn list_plans_for_user(
            &self,
            _user_id: Uuid,
        ) -> Result<Vec<(TripPlan, MemberRole)>, DomainError> {
            unimplemented!()
        }
    }

    /// Connection fake for `get_affected_connections`: `list_by_plan` returns
    /// the seeded rows; every mutating method fails loudly so an unexpected call
    /// surfaces as a test failure.
    #[derive(Default)]
    struct MockConnectionRepo {
        connections: Vec<PlanConnection>,
    }

    #[async_trait]
    impl ConnectionRepository for MockConnectionRepo {
        async fn create(
            &self,
            _plan_id: Uuid,
            _created_by: Uuid,
            _req: &CreateConnectionRequest,
            _ctx: &OpContext,
        ) -> Result<PlanConnection, DomainError> {
            unimplemented!()
        }

        async fn list_by_plan(&self, _plan_id: Uuid) -> Result<Vec<PlanConnection>, DomainError> {
            Ok(self.connections.clone())
        }

        async fn update_mode(
            &self,
            _plan_id: Uuid,
            _id: Uuid,
            _mode: &str,
            _client_version: Option<i32>,
            _ctx: &OpContext,
        ) -> Result<PlanConnection, DomainError> {
            unimplemented!()
        }

        async fn delete(
            &self,
            _plan_id: Uuid,
            _id: Uuid,
            _ctx: &OpContext,
        ) -> Result<(), DomainError> {
            unimplemented!()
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

    fn make_connection(
        id: Uuid,
        plan_id: Uuid,
        from_point_id: Uuid,
        to_point_id: Uuid,
    ) -> PlanConnection {
        PlanConnection {
            id,
            plan_id,
            from_point_id,
            to_point_id,
            mode: "driving".into(),
            resource_version: 1,
            created_by: Uuid::new_v4(),
            created_at: Utc::now(),
            updated_at: Utc::now(),
            deleted_at: None,
        }
    }

    #[tokio::test]
    async fn add_point_rejects_duplicate_amap_poi_id() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let service = make_service(
            owner_id,
            plan_id,
            vec![make_point(
                plan_id,
                owner_id,
                "杭州西湖风景名胜区",
                Some("B023B187XT"),
                dec("120.141380"),
                dec("30.259244"),
            )],
        );

        let ctx = test_ctx(owner_id);
        let result = service
            .add_point(
                plan_id,
                owner_id,
                make_request(
                    "西湖",
                    Some("B023B187XT"),
                    dec("120.141381"),
                    dec("30.259245"),
                ),
                &ctx,
            )
            .await;

        assert!(matches!(result, Err(DomainError::Conflict(_))));
    }

    #[tokio::test]
    async fn add_point_recomputes_cities() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();

        // Point repo returns two points in 上海 and one in 杭州 (order/count →
        // ["上海", "杭州"]). Build the service manually so we can inspect the
        // plan repo's recorded cities after the add.
        let mut sh1 = make_point(plan_id, owner_id, "外滩", None, dec("121.49"), dec("31.24"));
        sh1.city = Some("上海".into());
        let mut sh2 = make_point(plan_id, owner_id, "豫园", None, dec("121.49"), dec("31.22"));
        sh2.city = Some("上海".into());
        let hz = make_point(plan_id, owner_id, "西湖", None, dec("120.15"), dec("30.25"));

        let plan_repo = Arc::new(MockPlanRepo {
            plan: sample_plan(owner_id, plan_id),
            cities_written: std::sync::Mutex::new(Vec::new()),
        });
        let service = PointService::new(
            Arc::new(MockPointRepo {
                points: vec![sh1, sh2, hz],
                last_action_id: std::sync::Mutex::new(None),
            }),
            plan_repo.clone(),
            Arc::new(MockMemberRepo { membership: None }),
            Arc::new(MockConnectionRepo {
                connections: vec![],
            }),
        );

        let ctx = OpContext::new(owner_id, ActorKind::User);
        service
            .add_point(
                plan_id,
                owner_id,
                make_request("南京路", None, dec("121.47"), dec("31.23")),
                &ctx,
            )
            .await
            .unwrap();

        assert_eq!(
            *plan_repo.cities_written.lock().unwrap(),
            vec!["上海".to_string(), "杭州".to_string()]
        );
    }

    #[tokio::test]
    async fn add_point_rejects_same_name_with_nearby_coordinates() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let service = make_service(
            owner_id,
            plan_id,
            vec![make_point(
                plan_id,
                owner_id,
                "杭州西湖风景名胜区",
                None,
                dec("120.141380"),
                dec("30.259244"),
            )],
        );

        let ctx = test_ctx(owner_id);
        let result = service
            .add_point(
                plan_id,
                owner_id,
                make_request(
                    "杭州 西湖 风景名胜区",
                    None,
                    dec("120.141450"),
                    dec("30.259300"),
                ),
                &ctx,
            )
            .await;

        assert!(matches!(result, Err(DomainError::Conflict(_))));
    }

    #[tokio::test]
    async fn add_point_rejects_same_name_even_when_coordinates_are_far_apart() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let service = make_service(
            owner_id,
            plan_id,
            vec![make_point(
                plan_id,
                owner_id,
                "咖啡店",
                None,
                dec("120.141380"),
                dec("30.259244"),
            )],
        );

        let ctx = test_ctx(owner_id);
        let result = service
            .add_point(
                plan_id,
                owner_id,
                make_request("咖啡店", None, dec("120.151380"), dec("30.269244")),
                &ctx,
            )
            .await;

        assert!(matches!(result, Err(DomainError::Conflict(_))));
    }

    #[tokio::test]
    async fn test_editor_can_add_point() {
        let owner_id = Uuid::new_v4();
        let editor_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let service = make_service_with_membership(
            owner_id,
            plan_id,
            vec![],
            Some(membership(
                plan_id,
                editor_id,
                MemberRole::Editor,
                MemberStatus::Accepted,
            )),
        );

        let ctx = test_ctx(editor_id);
        let result = service
            .add_point(
                plan_id,
                editor_id,
                make_request("外滩", None, dec("121.490"), dec("31.240")),
                &ctx,
            )
            .await;

        assert!(result.is_ok());
    }

    #[tokio::test]
    async fn test_editor_can_update_point() {
        let owner_id = Uuid::new_v4();
        let editor_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let point_id = Uuid::new_v4();
        let service = make_service_with_membership(
            owner_id,
            plan_id,
            vec![],
            Some(membership(
                plan_id,
                editor_id,
                MemberRole::Editor,
                MemberStatus::Accepted,
            )),
        );

        let req = UpdatePointRequest {
            name: Some("新名字".into()),
            address: None,
            amap_poi_id: None,
            city: None,
            point_type: None,
            longitude: None,
            latitude: None,
            stay_minutes: None,
            tags: None,
            day_index: Some(2),
            note: None,
            photos: None,
        };

        let ctx = test_ctx(editor_id);
        let result = service
            .update_point(plan_id, point_id, editor_id, req, None, &ctx)
            .await;
        assert!(result.is_ok());
    }

    #[tokio::test]
    async fn test_editor_can_delete_point() {
        let owner_id = Uuid::new_v4();
        let editor_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let point_id = Uuid::new_v4();
        let service = make_service_with_membership(
            owner_id,
            plan_id,
            vec![],
            Some(membership(
                plan_id,
                editor_id,
                MemberRole::Editor,
                MemberStatus::Accepted,
            )),
        );

        let ctx = test_ctx(editor_id);
        let result = service
            .delete_point(plan_id, point_id, editor_id, &ctx)
            .await;
        assert!(result.is_ok());
    }

    #[tokio::test]
    async fn get_affected_connections_returns_connections_touching_point() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let point_id = Uuid::new_v4();
        let other_a = Uuid::new_v4();
        let other_b = Uuid::new_v4();

        let touches_from = Uuid::new_v4();
        let touches_to = Uuid::new_v4();
        let unrelated = Uuid::new_v4();

        let service = make_service_full(
            owner_id,
            plan_id,
            vec![],
            None,
            vec![
                // point_id as the "from" endpoint -> affected
                make_connection(touches_from, plan_id, point_id, other_a),
                // point_id as the "to" endpoint -> affected
                make_connection(touches_to, plan_id, other_a, point_id),
                // neither endpoint is point_id -> not affected
                make_connection(unrelated, plan_id, other_a, other_b),
            ],
        );

        let affected = service
            .get_affected_connections(plan_id, point_id)
            .await
            .expect("query succeeds");

        assert_eq!(affected.len(), 2);
        assert!(affected.contains(&touches_from));
        assert!(affected.contains(&touches_to));
        assert!(!affected.contains(&unrelated));
    }

    #[tokio::test]
    async fn get_affected_connections_returns_empty_when_none_reference_point() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let point_id = Uuid::new_v4();

        let service = make_service_full(
            owner_id,
            plan_id,
            vec![],
            None,
            vec![make_connection(
                Uuid::new_v4(),
                plan_id,
                Uuid::new_v4(),
                Uuid::new_v4(),
            )],
        );

        let affected = service
            .get_affected_connections(plan_id, point_id)
            .await
            .expect("query succeeds");

        assert!(affected.is_empty());
    }

    #[tokio::test]
    async fn test_editor_can_reorder_points() {
        let owner_id = Uuid::new_v4();
        let editor_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let service = make_service_with_membership(
            owner_id,
            plan_id,
            vec![],
            Some(membership(
                plan_id,
                editor_id,
                MemberRole::Editor,
                MemberStatus::Accepted,
            )),
        );

        let ctx = test_ctx(editor_id);
        let result = service
            .reorder_points(plan_id, editor_id, vec![Uuid::new_v4()], &ctx)
            .await;
        assert!(result.is_ok());
    }

    #[tokio::test]
    async fn test_non_member_cannot_add_point() {
        let owner_id = Uuid::new_v4();
        let stranger_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        // No membership: a stranger is neither owner nor editor.
        let service = make_service(owner_id, plan_id, vec![]);

        let ctx = test_ctx(stranger_id);
        let result = service
            .add_point(
                plan_id,
                stranger_id,
                make_request("外滩", None, dec("121.490"), dec("31.240")),
                &ctx,
            )
            .await;

        assert!(matches!(result, Err(DomainError::Forbidden(_))));
    }

    #[tokio::test]
    async fn test_pending_member_cannot_add_point() {
        let owner_id = Uuid::new_v4();
        let member_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        // Editor role but membership not yet accepted -> denied.
        let service = make_service_with_membership(
            owner_id,
            plan_id,
            vec![],
            Some(membership(
                plan_id,
                member_id,
                MemberRole::Editor,
                MemberStatus::Pending,
            )),
        );

        let ctx = test_ctx(member_id);
        let result = service
            .add_point(
                plan_id,
                member_id,
                make_request("外滩", None, dec("121.490"), dec("31.240")),
                &ctx,
            )
            .await;

        assert!(matches!(result, Err(DomainError::Forbidden(_))));
    }

    fn make_batch(reqs: Vec<CreatePointRequest>) -> BatchCreatePointsRequest {
        BatchCreatePointsRequest { points: reqs }
    }

    #[tokio::test]
    async fn add_points_all_new() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let service = make_service(owner_id, plan_id, vec![]);

        let ctx = test_ctx(owner_id);
        let result = service
            .add_points(
                plan_id,
                owner_id,
                make_batch(vec![
                    make_request("外滩", None, dec("121.490"), dec("31.240")),
                    make_request("南京路", None, dec("121.475"), dec("31.235")),
                ]),
                &ctx,
            )
            .await
            .expect("batch add succeeds");

        assert_eq!(result.created.len(), 2);
        assert_eq!(result.skipped_duplicates, 0);
    }

    #[tokio::test]
    async fn add_points_skips_existing_duplicates() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let service = make_service(
            owner_id,
            plan_id,
            vec![make_point(
                plan_id,
                owner_id,
                "外滩",
                Some("B001"),
                dec("121.490"),
                dec("31.240"),
            )],
        );

        let ctx = test_ctx(owner_id);
        let result = service
            .add_points(
                plan_id,
                owner_id,
                make_batch(vec![
                    make_request("外滩", Some("B001"), dec("121.490"), dec("31.240")),
                    make_request("南京路", None, dec("121.475"), dec("31.235")),
                ]),
                &ctx,
            )
            .await
            .expect("batch add succeeds");

        assert_eq!(result.created.len(), 1);
        assert_eq!(result.skipped_duplicates, 1);
    }

    #[tokio::test]
    async fn add_points_skips_within_batch_duplicates() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let service = make_service(owner_id, plan_id, vec![]);

        let ctx = test_ctx(owner_id);
        let result = service
            .add_points(
                plan_id,
                owner_id,
                make_batch(vec![
                    make_request("外滩", None, dec("121.490"), dec("31.240")),
                    make_request("外滩", None, dec("121.490"), dec("31.240")),
                ]),
                &ctx,
            )
            .await
            .expect("batch add succeeds");

        assert_eq!(result.created.len(), 1);
        assert_eq!(result.skipped_duplicates, 1);
    }

    #[tokio::test]
    async fn add_points_rejects_non_member() {
        let owner_id = Uuid::new_v4();
        let other_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let service = make_service(owner_id, plan_id, vec![]);

        let ctx = test_ctx(other_id);
        let result = service
            .add_points(
                plan_id,
                other_id,
                make_batch(vec![make_request(
                    "外滩",
                    None,
                    dec("121.490"),
                    dec("31.240"),
                )]),
                &ctx,
            )
            .await;

        assert!(matches!(result, Err(DomainError::Forbidden(_))));
    }

    #[tokio::test]
    async fn add_points_rejects_empty() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let service = make_service(owner_id, plan_id, vec![]);

        let ctx = test_ctx(owner_id);
        let result = service
            .add_points(plan_id, owner_id, make_batch(vec![]), &ctx)
            .await;

        assert!(matches!(result, Err(DomainError::Validation(_))));
    }

    #[tokio::test]
    async fn add_points_rejects_oversize() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let service = make_service(owner_id, plan_id, vec![]);

        let reqs = (0..(MAX_POINTS_PER_BATCH + 1))
            .map(|i| make_request(&format!("点 {i}"), None, dec("121.4"), dec("31.2")))
            .collect();

        let ctx = test_ctx(owner_id);
        let result = service
            .add_points(plan_id, owner_id, make_batch(reqs), &ctx)
            .await;

        assert!(matches!(result, Err(DomainError::Validation(_))));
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
            day_count: 1,
            resource_version: 1,
            published_at: None,
            created_at: Utc::now(),
            updated_at: Utc::now(),
            deleted_at: None,
        }
    }

    fn membership(
        plan_id: Uuid,
        user_id: Uuid,
        role: MemberRole,
        status: MemberStatus,
    ) -> PlanMember {
        PlanMember {
            id: Uuid::new_v4(),
            plan_id,
            user_id,
            role,
            status,
            invited_by: Uuid::new_v4(),
            created_at: Utc::now(),
            updated_at: Utc::now(),
            user_display_name: None,
            user_email: None,
        }
    }

    /// Build a service owned by `owner_id`. No shared membership, so any user
    /// other than the owner is treated as a non-member.
    fn make_service(owner_id: Uuid, plan_id: Uuid, points: Vec<PlanPoint>) -> PointService {
        make_service_with_membership(owner_id, plan_id, points, None)
    }

    fn make_service_with_membership(
        owner_id: Uuid,
        plan_id: Uuid,
        points: Vec<PlanPoint>,
        membership: Option<PlanMember>,
    ) -> PointService {
        make_service_full(owner_id, plan_id, points, membership, vec![])
    }

    fn make_service_full(
        owner_id: Uuid,
        plan_id: Uuid,
        points: Vec<PlanPoint>,
        membership: Option<PlanMember>,
        connections: Vec<PlanConnection>,
    ) -> PointService {
        PointService::new(
            Arc::new(MockPointRepo {
                points,
                last_action_id: std::sync::Mutex::new(None),
            }),
            Arc::new(MockPlanRepo {
                plan: sample_plan(owner_id, plan_id),
                cities_written: std::sync::Mutex::new(Vec::new()),
            }),
            Arc::new(MockMemberRepo { membership }),
            Arc::new(MockConnectionRepo { connections }),
        )
    }

    fn make_request(
        name: &str,
        amap_poi_id: Option<&str>,
        longitude: Decimal,
        latitude: Decimal,
    ) -> CreatePointRequest {
        CreatePointRequest {
            day_index: 1,
            name: name.into(),
            address: None,
            amap_poi_id: amap_poi_id.map(str::to_string),
            city: Some("杭州".into()),
            point_type: None,
            longitude,
            latitude,
            stay_minutes: None,
            tags: None,
            note: None,
        }
    }

    fn make_point(
        plan_id: Uuid,
        created_by: Uuid,
        name: &str,
        amap_poi_id: Option<&str>,
        longitude: Decimal,
        latitude: Decimal,
    ) -> PlanPoint {
        PlanPoint {
            id: Uuid::new_v4(),
            plan_id,
            day_index: 1,
            sort_order: 1,
            name: name.into(),
            address: None,
            amap_poi_id: amap_poi_id.map(str::to_string),
            city: Some("杭州".into()),
            point_type: None,
            longitude,
            latitude,
            stay_minutes: None,
            tags: vec![],
            photos: vec![],
            note: None,
            resource_version: 1,
            created_by,
            created_at: Utc::now(),
            updated_at: Utc::now(),
            deleted_at: None,
        }
    }

    fn dec(value: &str) -> Decimal {
        Decimal::from_str(value).expect("valid decimal")
    }

    fn test_ctx(user_id: Uuid) -> OpContext {
        OpContext::new(user_id, ActorKind::User)
    }

    #[tokio::test]
    async fn update_point_rejects_bad_day_index() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let point_id = Uuid::new_v4();
        let svc = make_service(owner_id, plan_id, vec![]);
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
            day_index: Some(0),
            note: None,
            photos: None,
        };
        let ctx = test_ctx(owner_id);
        let err = svc
            .update_point(plan_id, point_id, owner_id, req, None, &ctx)
            .await
            .unwrap_err();
        assert!(matches!(err, DomainError::Validation(_)));
    }

    #[tokio::test]
    async fn update_point_rejects_bad_type() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let point_id = Uuid::new_v4();
        let svc = make_service(owner_id, plan_id, vec![]);
        let req = UpdatePointRequest {
            name: None,
            address: None,
            amap_poi_id: None,
            city: None,
            point_type: Some("spa".into()),
            longitude: None,
            latitude: None,
            stay_minutes: None,
            tags: None,
            day_index: None,
            note: None,
            photos: None,
        };
        let ctx = test_ctx(owner_id);
        let err = svc
            .update_point(plan_id, point_id, owner_id, req, None, &ctx)
            .await
            .unwrap_err();
        assert!(matches!(err, DomainError::Validation(_)));
    }

    #[tokio::test]
    async fn add_point_forwards_op_context_action_id() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let point_repo = Arc::new(MockPointRepo {
            points: vec![],
            last_action_id: std::sync::Mutex::new(None),
        });
        let service = PointService::new(
            point_repo.clone(),
            Arc::new(MockPlanRepo {
                plan: sample_plan(owner_id, plan_id),
                cities_written: std::sync::Mutex::new(Vec::new()),
            }),
            Arc::new(MockMemberRepo { membership: None }),
            Arc::new(MockConnectionRepo {
                connections: vec![],
            }),
        );
        let ctx = OpContext::new(owner_id, ActorKind::User);

        service
            .add_point(
                plan_id,
                owner_id,
                make_request("外滩", None, dec("121.49"), dec("31.24")),
                &ctx,
            )
            .await
            .unwrap();

        assert_eq!(
            *point_repo.last_action_id.lock().unwrap(),
            Some(ctx.action_id)
        );
    }
}
