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

    pub async fn calculate_route(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        req: CalculateRouteRequest,
    ) -> Result<PlanRoute, DomainError> {
        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;

        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden("not plan owner".into()));
        }

        let points = self.point_repo.list_by_plan(plan_id).await?;
        let day_points: Vec<_> = points
            .iter()
            .filter(|p| p.day_index == req.day_index)
            .collect();

        if day_points.len() < 2 {
            return Err(DomainError::Validation(
                "need at least 2 points to calculate a route".into(),
            ));
        }

        let origin = (
            day_points[0]
                .longitude
                .to_string()
                .parse::<f64>()
                .unwrap_or(0.0),
            day_points[0]
                .latitude
                .to_string()
                .parse::<f64>()
                .unwrap_or(0.0),
        );
        let destination = (
            day_points
                .last()
                .unwrap()
                .longitude
                .to_string()
                .parse::<f64>()
                .unwrap_or(0.0),
            day_points
                .last()
                .unwrap()
                .latitude
                .to_string()
                .parse::<f64>()
                .unwrap_or(0.0),
        );
        let waypoints: Vec<(f64, f64)> = day_points[1..day_points.len() - 1]
            .iter()
            .map(|p| {
                (
                    p.longitude.to_string().parse::<f64>().unwrap_or(0.0),
                    p.latitude.to_string().parse::<f64>().unwrap_or(0.0),
                )
            })
            .collect();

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
            "points_count": day_points.len(),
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
        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;

        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden("not plan owner".into()));
        }

        self.route_repo.find_by_plan(plan_id).await
    }
}
