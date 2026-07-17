use std::sync::Arc;

use uuid::Uuid;

use domain::error::DomainError;
use domain::plan_member::{MemberRole, MemberStatus};
use domain::plan_route::{CalculateRouteRequest, PlanRoute};

use crate::ports::{
    MapProvider, MemberRepository, PlanRepository, PointRepository, RouteRepository,
};

pub struct RouteService {
    route_repo: Arc<dyn RouteRepository>,
    plan_repo: Arc<dyn PlanRepository>,
    point_repo: Arc<dyn PointRepository>,
    map_provider: Arc<dyn MapProvider>,
    member_repo: Arc<dyn MemberRepository>,
}

impl RouteService {
    pub fn new(
        route_repo: Arc<dyn RouteRepository>,
        plan_repo: Arc<dyn PlanRepository>,
        point_repo: Arc<dyn PointRepository>,
        map_provider: Arc<dyn MapProvider>,
        member_repo: Arc<dyn MemberRepository>,
    ) -> Self {
        Self {
            route_repo,
            plan_repo,
            point_repo,
            map_provider,
            member_repo,
        }
    }

    /// Ensure the plan exists, is not soft-deleted, and is owned by `user_id`.
    async fn verify_ownership(&self, plan_id: Uuid, user_id: Uuid) -> Result<(), DomainError> {
        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;
        if plan.deleted_at.is_some() {
            return Err(DomainError::NotFound("plan not found".into()));
        }
        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden("not plan owner".into()));
        }
        Ok(())
    }

    /// Ensure the plan exists, is live, and `user_id` may edit it (owner or an
    /// accepted editor). Mirrors `ConnectionService::verify_access`, since the
    /// segment route is fetched while an editor edits a connection.
    async fn verify_edit_access(&self, plan_id: Uuid, user_id: Uuid) -> Result<(), DomainError> {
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

    pub async fn calculate_route(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        req: CalculateRouteRequest,
    ) -> Result<PlanRoute, DomainError> {
        self.verify_ownership(plan_id, user_id).await?;

        let points = self.point_repo.list_by_plan(plan_id).await?;
        let coords: Vec<(f64, f64)> = points
            .iter()
            .filter(|p| p.day_index == req.day_index)
            .map(|p| (decimal_to_f64(&p.longitude), decimal_to_f64(&p.latitude)))
            .collect();

        if coords.len() < 2 {
            return Err(DomainError::Validation(
                "need at least 2 points to calculate a route".into(),
            ));
        }

        let origin = coords[0];
        let destination = coords[coords.len() - 1];
        let waypoints: Vec<(f64, f64)> = coords[1..coords.len() - 1].to_vec();

        let result = self
            .map_provider
            .calculate_route(origin, destination, &waypoints, req.mode)
            .await?;

        self.route_repo
            .delete_by_plan_day(plan_id, req.day_index)
            .await?;

        let raw = serde_json::json!({
            "origin": format!("{},{}", origin.0, origin.1),
            "destination": format!("{},{}", destination.0, destination.1),
            "mode": req.mode.as_str(),
            "points_count": coords.len(),
        });

        self.route_repo
            .save(plan_id, req.day_index, req.mode, &result, &raw)
            .await
    }

    pub async fn get_routes(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
    ) -> Result<Vec<PlanRoute>, DomainError> {
        self.verify_ownership(plan_id, user_id).await?;
        self.route_repo.find_by_plan(plan_id).await
    }

    pub async fn calculate_segment(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        from_point_id: Uuid,
        to_point_id: Uuid,
        mode: domain::plan_route::RouteMode,
    ) -> Result<domain::plan_route::RouteCalculationResult, DomainError> {
        self.verify_edit_access(plan_id, user_id).await?;

        if from_point_id == to_point_id {
            return Err(DomainError::Validation(
                "from and to points must differ".into(),
            ));
        }

        let points = self.point_repo.list_by_plan(plan_id).await?;
        let from = points
            .iter()
            .find(|p| p.id == from_point_id)
            .ok_or_else(|| DomainError::Validation("from point not found in plan".into()))?;
        let to = points
            .iter()
            .find(|p| p.id == to_point_id)
            .ok_or_else(|| DomainError::Validation("to point not found in plan".into()))?;

        let origin = (
            decimal_to_f64(&from.longitude),
            decimal_to_f64(&from.latitude),
        );
        let destination = (decimal_to_f64(&to.longitude), decimal_to_f64(&to.latitude));

        self.map_provider
            .calculate_route(origin, destination, &[], mode)
            .await
    }
}

fn decimal_to_f64(value: &rust_decimal::Decimal) -> f64 {
    value.to_string().parse::<f64>().unwrap_or(0.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use async_trait::async_trait;
    use chrono::Utc;
    use domain::map::{GeocodeResult, PlaceResult, PoiDetail, ReverseGeocodeResult};
    use domain::pagination::{PaginatedResult, PaginationParams};
    use domain::plan_member::{PlanCollaborator, PlanMember};
    use domain::plan_operation::OpContext;
    use domain::plan_point::{CreatePointRequest, PlanPoint, UpdatePointRequest};
    use domain::plan_route::{RouteCalculationResult, RouteMode, RouteStep};
    use domain::trip_plan::{CreatePlanRequest, PlanVisibility, TripPlan, UpdatePlanRequest};
    use rust_decimal::Decimal;
    use std::str::FromStr;
    use std::sync::Mutex;

    struct MockPlanRepo {
        plan: TripPlan,
        cities_written: Mutex<Vec<String>>,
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
        // Present to mirror point_service's scaffolding constructor; the segment
        // path never records an action id.
        #[allow(dead_code)]
        last_action_id: Mutex<Option<Uuid>>,
    }

    #[async_trait]
    impl PointRepository for MockPointRepo {
        async fn create(
            &self,
            _plan_id: Uuid,
            _created_by: Uuid,
            _req: &CreatePointRequest,
            _ctx: &OpContext,
        ) -> Result<PlanPoint, DomainError> {
            unimplemented!()
        }

        async fn create_many(
            &self,
            _plan_id: Uuid,
            _created_by: Uuid,
            _reqs: &[CreatePointRequest],
            _ctx: &OpContext,
        ) -> Result<Vec<PlanPoint>, DomainError> {
            unimplemented!()
        }

        async fn list_by_plan(&self, _plan_id: Uuid) -> Result<Vec<PlanPoint>, DomainError> {
            Ok(self.points.clone())
        }

        async fn update(
            &self,
            _plan_id: Uuid,
            _point_id: Uuid,
            _req: &UpdatePointRequest,
            _client_version: Option<i32>,
            _ctx: &OpContext,
        ) -> Result<PlanPoint, DomainError> {
            unimplemented!()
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
            unimplemented!()
        }

        async fn reorder(
            &self,
            _plan_id: Uuid,
            _ordered_ids: &[Uuid],
            _ctx: &OpContext,
        ) -> Result<(), DomainError> {
            unimplemented!()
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

    struct MockMapProvider {
        #[allow(clippy::type_complexity)]
        received: Arc<Mutex<Option<((f64, f64), (f64, f64), RouteMode)>>>,
    }

    #[async_trait]
    impl MapProvider for MockMapProvider {
        async fn search_places(&self, _k: &str, _c: &str) -> Result<Vec<PlaceResult>, DomainError> {
            unimplemented!()
        }
        async fn poi_detail(&self, _id: &str) -> Result<PoiDetail, DomainError> {
            unimplemented!()
        }
        async fn geocode(&self, _a: &str) -> Result<Vec<GeocodeResult>, DomainError> {
            unimplemented!()
        }
        async fn reverse_geocode(
            &self,
            _lng: f64,
            _lat: f64,
        ) -> Result<ReverseGeocodeResult, DomainError> {
            unimplemented!()
        }
        async fn calculate_route(
            &self,
            origin: (f64, f64),
            destination: (f64, f64),
            waypoints: &[(f64, f64)],
            mode: RouteMode,
        ) -> Result<RouteCalculationResult, DomainError> {
            assert!(waypoints.is_empty(), "segment calc must pass no waypoints");
            *self.received.lock().unwrap() = Some((origin, destination, mode));
            Ok(RouteCalculationResult {
                distance_meters: 1200,
                duration_seconds: 900,
                polyline: vec![],
                steps: vec![RouteStep {
                    instruction: "乘坐 地铁1号线".into(),
                    distance_meters: 1000,
                    duration_seconds: 700,
                }],
            })
        }
    }

    /// Persistence port that panics on every call, proving the single-segment
    /// path never touches `plan_routes`.
    struct MockRouteRepo;

    #[async_trait]
    impl RouteRepository for MockRouteRepo {
        async fn save(
            &self,
            _plan_id: Uuid,
            _day_index: i32,
            _mode: RouteMode,
            _result: &RouteCalculationResult,
            _raw: &serde_json::Value,
        ) -> Result<PlanRoute, DomainError> {
            unimplemented!()
        }
        async fn find_by_plan(&self, _plan_id: Uuid) -> Result<Vec<PlanRoute>, DomainError> {
            unimplemented!()
        }
        async fn delete_by_plan_day(
            &self,
            _plan_id: Uuid,
            _day_index: i32,
        ) -> Result<(), DomainError> {
            unimplemented!()
        }
    }

    /// Membership fake mirroring `connection_service` tests: only
    /// `find_membership` is exercised; every other method fails loudly.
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

    fn make_plan(owner_id: Uuid) -> TripPlan {
        TripPlan {
            id: Uuid::new_v4(),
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

    fn make_point(
        plan_id: Uuid,
        created_by: Uuid,
        name: &str,
        amap_poi_id: Option<&str>,
        lng: f64,
        lat: f64,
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
            longitude: Decimal::from_str(&lng.to_string()).expect("valid decimal"),
            latitude: Decimal::from_str(&lat.to_string()).expect("valid decimal"),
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

    #[tokio::test]
    async fn calculate_segment_forwards_coords_and_mode_without_persisting() {
        let owner = Uuid::new_v4();
        let plan = make_plan(owner);
        let plan_id = plan.id;
        let p1 = make_point(plan_id, owner, "A", None, 120.10, 30.20);
        let p2 = make_point(plan_id, owner, "B", None, 120.30, 30.40);
        let received = Arc::new(Mutex::new(None));
        let svc = RouteService::new(
            Arc::new(MockRouteRepo),
            Arc::new(MockPlanRepo {
                plan,
                cities_written: Mutex::new(vec![]),
            }),
            Arc::new(MockPointRepo {
                points: vec![p1.clone(), p2.clone()],
                last_action_id: Mutex::new(None),
            }),
            Arc::new(MockMapProvider {
                received: received.clone(),
            }),
            Arc::new(MockMemberRepo::default()),
        );

        let res = svc
            .calculate_segment(plan_id, owner, p1.id, p2.id, RouteMode::Transit)
            .await
            .expect("segment calc succeeds");

        assert_eq!(res.duration_seconds, 900);
        let (origin, dest, mode) = received.lock().unwrap().unwrap();
        assert_eq!(origin, (120.10, 30.20));
        assert_eq!(dest, (120.30, 30.40));
        assert_eq!(mode, RouteMode::Transit);
    }

    #[tokio::test]
    async fn calculate_segment_rejects_non_owner() {
        let owner = Uuid::new_v4();
        let plan = make_plan(owner);
        let plan_id = plan.id;
        let p1 = make_point(plan_id, owner, "A", None, 1.0, 2.0);
        let p2 = make_point(plan_id, owner, "B", None, 3.0, 4.0);
        let svc = RouteService::new(
            Arc::new(MockRouteRepo),
            Arc::new(MockPlanRepo {
                plan,
                cities_written: Mutex::new(vec![]),
            }),
            Arc::new(MockPointRepo {
                points: vec![p1.clone(), p2.clone()],
                last_action_id: Mutex::new(None),
            }),
            Arc::new(MockMapProvider {
                received: Arc::new(Mutex::new(None)),
            }),
            Arc::new(MockMemberRepo::default()),
        );

        let err = svc
            .calculate_segment(plan_id, Uuid::new_v4(), p1.id, p2.id, RouteMode::Walking)
            .await
            .unwrap_err();
        assert!(matches!(err, DomainError::Forbidden(_)));
    }

    #[tokio::test]
    async fn calculate_segment_allows_accepted_editor() {
        let owner = Uuid::new_v4();
        let editor_id = Uuid::new_v4();
        let plan = make_plan(owner);
        let plan_id = plan.id;
        let p1 = make_point(plan_id, owner, "A", None, 120.10, 30.20);
        let p2 = make_point(plan_id, owner, "B", None, 120.30, 30.40);
        let svc = RouteService::new(
            Arc::new(MockRouteRepo),
            Arc::new(MockPlanRepo {
                plan,
                cities_written: Mutex::new(vec![]),
            }),
            Arc::new(MockPointRepo {
                points: vec![p1.clone(), p2.clone()],
                last_action_id: Mutex::new(None),
            }),
            Arc::new(MockMapProvider {
                received: Arc::new(Mutex::new(None)),
            }),
            Arc::new(MockMemberRepo {
                membership: Some(membership(
                    plan_id,
                    editor_id,
                    MemberRole::Editor,
                    MemberStatus::Accepted,
                )),
            }),
        );

        let res = svc
            .calculate_segment(plan_id, editor_id, p1.id, p2.id, RouteMode::Walking)
            .await
            .expect("accepted editor may calculate a segment route");
        assert_eq!(res.duration_seconds, 900);
    }
}
