use std::sync::Arc;

use uuid::Uuid;

use domain::error::DomainError;
use domain::plan_route::{CalculateRouteRequest, PlanRoute};

use crate::ports::{MapProvider, PlanRepository, PointRepository, RouteRepository};

pub struct RouteService {
    route_repo: Arc<dyn RouteRepository>,
    plan_repo: Arc<dyn PlanRepository>,
    point_repo: Arc<dyn PointRepository>,
    map_provider: Arc<dyn MapProvider>,
}

impl RouteService {
    pub fn new(
        route_repo: Arc<dyn RouteRepository>,
        plan_repo: Arc<dyn PlanRepository>,
        point_repo: Arc<dyn PointRepository>,
        map_provider: Arc<dyn MapProvider>,
    ) -> Self {
        Self {
            route_repo,
            plan_repo,
            point_repo,
            map_provider,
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
}

fn decimal_to_f64(value: &rust_decimal::Decimal) -> f64 {
    value.to_string().parse::<f64>().unwrap_or(0.0)
}
