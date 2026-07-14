use std::fmt;
use std::sync::Arc;

use application::{
    auth_service::AuthService, plan_service::PlanService, point_service::PointService,
    ports::MapProvider, route_service::RouteService,
};
use domain::{
    pagination::PaginationParams,
    plan_operation::{ActorKind, OpContext},
    plan_point::CreatePointRequest,
    plan_route::CalculateRouteRequest,
    trip_plan::CreatePlanRequest,
};
use rmcp::{
    ServerHandler,
    handler::server::{router::tool::ToolRouter, wrapper::Parameters},
    tool, tool_handler, tool_router,
};
use rust_decimal::Decimal;
use schemars::JsonSchema;
use serde::Deserialize;
use uuid::Uuid;

#[derive(Deserialize, JsonSchema)]
pub struct SearchPlacesParams {
    /// Search keyword
    pub keyword: String,
    /// City name (optional)
    #[serde(default)]
    pub city: String,
}

#[derive(Deserialize, JsonSchema)]
pub struct CreatePlanParams {
    /// Plan title
    pub title: String,
    /// Start date (YYYY-MM-DD, optional)
    pub start_date: Option<String>,
    /// End date (YYYY-MM-DD, optional)
    pub end_date: Option<String>,
    /// Description (optional)
    pub description: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
pub struct PlanIdParams {
    /// Plan ID (UUID)
    pub plan_id: String,
}

#[derive(Deserialize, JsonSchema)]
pub struct AddPointParams {
    /// Plan ID (UUID)
    pub plan_id: String,
    /// Day index (1-based)
    pub day_index: i32,
    /// Point name
    pub name: String,
    /// Address (optional)
    pub address: Option<String>,
    /// Longitude
    pub longitude: f64,
    /// Latitude
    pub latitude: f64,
    /// Stay duration in minutes (optional)
    pub stay_minutes: Option<i32>,
}

#[derive(Deserialize, JsonSchema)]
pub struct RemovePointParams {
    /// Plan ID (UUID)
    pub plan_id: String,
    /// Point ID (UUID)
    pub point_id: String,
}

#[derive(Deserialize, JsonSchema)]
pub struct CalculateRouteParams {
    /// Plan ID (UUID)
    pub plan_id: String,
    /// Day index (1-based)
    pub day_index: i32,
    /// Transport mode: walking, driving, bicycling, transit
    pub mode: String,
}

#[derive(Clone)]
pub struct TripPlanMcpServer {
    #[allow(dead_code)]
    auth_service: Arc<AuthService>,
    plan_service: Arc<PlanService>,
    point_service: Arc<PointService>,
    route_service: Arc<RouteService>,
    map_provider: Arc<dyn MapProvider>,
    user_id: Option<Uuid>,
    tool_router: ToolRouter<Self>,
}

impl fmt::Debug for TripPlanMcpServer {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("TripPlanMcpServer")
            .field("user_id", &self.user_id)
            .finish()
    }
}

impl TripPlanMcpServer {
    pub fn new(
        auth_service: Arc<AuthService>,
        plan_service: Arc<PlanService>,
        point_service: Arc<PointService>,
        route_service: Arc<RouteService>,
        map_provider: Arc<dyn MapProvider>,
    ) -> Self {
        Self {
            auth_service,
            plan_service,
            point_service,
            route_service,
            map_provider,
            user_id: None,
            tool_router: Self::tool_router(),
        }
    }

    fn require_user(&self) -> Result<Uuid, String> {
        self.user_id
            .ok_or_else(|| "Not authenticated. Use the login tool first.".to_string())
    }
}

#[tool_handler(router = self.tool_router)]
impl ServerHandler for TripPlanMcpServer {}

#[tool_router(router = tool_router)]
impl TripPlanMcpServer {
    /// Search for places/POIs by keyword and optional city.
    #[tool(
        name = "search_places",
        description = "Search for places by keyword and optional city name"
    )]
    async fn search_places(&self, params: Parameters<SearchPlacesParams>) -> String {
        match self
            .map_provider
            .search_places(&params.0.keyword, &params.0.city)
            .await
        {
            Ok(results) => {
                serde_json::to_string_pretty(&results).unwrap_or_else(|e| format!("Error: {e}"))
            }
            Err(e) => format!("Search failed: {e}"),
        }
    }

    /// Create a new trip plan with a title.
    #[tool(
        name = "create_trip_plan",
        description = "Create a new trip plan. Requires authentication."
    )]
    async fn create_trip_plan(&self, params: Parameters<CreatePlanParams>) -> String {
        let user_id = match self.require_user() {
            Ok(id) => id,
            Err(e) => return e,
        };
        let req = CreatePlanRequest {
            title: params.0.title.clone(),
            start_date: params.0.start_date.as_ref().and_then(|d| d.parse().ok()),
            end_date: params.0.end_date.as_ref().and_then(|d| d.parse().ok()),
            description: params.0.description.clone(),
            day_count: None,
        };
        match self.plan_service.create_plan(user_id, req).await {
            Ok(plan) => {
                serde_json::to_string_pretty(&plan).unwrap_or_else(|e| format!("Error: {e}"))
            }
            Err(e) => format!("Failed: {e}"),
        }
    }

    /// Get a trip plan's details by ID.
    #[tool(
        name = "get_trip_plan",
        description = "Get trip plan details by plan ID"
    )]
    async fn get_trip_plan(&self, params: Parameters<PlanIdParams>) -> String {
        let user_id = match self.require_user() {
            Ok(id) => id,
            Err(e) => return e,
        };
        let plan_id = match params.0.plan_id.parse::<Uuid>() {
            Ok(id) => id,
            Err(_) => return "Invalid plan_id".to_string(),
        };
        match self.plan_service.get_plan(plan_id, user_id).await {
            Ok(plan) => {
                serde_json::to_string_pretty(&plan).unwrap_or_else(|e| format!("Error: {e}"))
            }
            Err(e) => format!("Failed: {e}"),
        }
    }

    /// List the current user's trip plans.
    #[tool(
        name = "list_my_trip_plans",
        description = "List all trip plans for the authenticated user"
    )]
    async fn list_my_plans(&self) -> String {
        let user_id = match self.require_user() {
            Ok(id) => id,
            Err(e) => return e,
        };
        let params = PaginationParams {
            page: 1,
            page_size: 50,
        };
        match self.plan_service.list_my_plans(user_id, params).await {
            Ok(result) => serde_json::to_string_pretty(&result.items)
                .unwrap_or_else(|e| format!("Error: {e}")),
            Err(e) => format!("Failed: {e}"),
        }
    }

    /// Add a point/waypoint to a trip plan.
    #[tool(
        name = "add_plan_point",
        description = "Add a point to a trip plan with name, coordinates, and day index"
    )]
    async fn add_plan_point(&self, params: Parameters<AddPointParams>) -> String {
        let user_id = match self.require_user() {
            Ok(id) => id,
            Err(e) => return e,
        };
        let plan_id = match params.0.plan_id.parse::<Uuid>() {
            Ok(id) => id,
            Err(_) => return "Invalid plan_id".to_string(),
        };
        let req = CreatePointRequest {
            day_index: params.0.day_index,
            name: params.0.name.clone(),
            address: params.0.address.clone(),
            amap_poi_id: None,
            city: None,
            point_type: None,
            longitude: Decimal::try_from(params.0.longitude).unwrap_or_default(),
            latitude: Decimal::try_from(params.0.latitude).unwrap_or_default(),
            stay_minutes: params.0.stay_minutes,
            tags: None,
            note: None,
        };
        let ctx = OpContext::new(user_id, ActorKind::User);
        match self
            .point_service
            .add_point(plan_id, user_id, req, &ctx)
            .await
        {
            Ok(point) => {
                serde_json::to_string_pretty(&point).unwrap_or_else(|e| format!("Error: {e}"))
            }
            Err(e) => format!("Failed: {e}"),
        }
    }

    /// Remove a point from a trip plan.
    #[tool(
        name = "remove_plan_point",
        description = "Remove a point from a trip plan by point ID"
    )]
    async fn remove_plan_point(&self, params: Parameters<RemovePointParams>) -> String {
        let user_id = match self.require_user() {
            Ok(id) => id,
            Err(e) => return e,
        };
        let plan_id = match params.0.plan_id.parse::<Uuid>() {
            Ok(id) => id,
            Err(_) => return "Invalid plan_id".to_string(),
        };
        let point_id = match params.0.point_id.parse::<Uuid>() {
            Ok(id) => id,
            Err(_) => return "Invalid point_id".to_string(),
        };
        let ctx = OpContext::new(user_id, ActorKind::User);
        match self
            .point_service
            .delete_point(plan_id, point_id, user_id, &ctx)
            .await
        {
            Ok(()) => "Point removed successfully".to_string(),
            Err(e) => format!("Failed: {e}"),
        }
    }

    /// Calculate route for a day's points in a trip plan.
    #[tool(
        name = "calculate_route",
        description = "Calculate route between points for a specific day. Mode: walking/driving/bicycling/transit"
    )]
    async fn calculate_route(&self, params: Parameters<CalculateRouteParams>) -> String {
        let user_id = match self.require_user() {
            Ok(id) => id,
            Err(e) => return e,
        };
        let plan_id = match params.0.plan_id.parse::<Uuid>() {
            Ok(id) => id,
            Err(_) => return "Invalid plan_id".to_string(),
        };
        let mode = match domain::plan_route::RouteMode::parse(&params.0.mode) {
            Some(m) => m,
            None => return "Invalid mode. Use: walking, driving, bicycling, transit".to_string(),
        };
        let req = CalculateRouteRequest {
            day_index: params.0.day_index,
            mode,
        };
        match self
            .route_service
            .calculate_route(plan_id, user_id, req)
            .await
        {
            Ok(route) => format!(
                "Route calculated: {:.1} km, {} minutes ({})",
                route.distance_meters as f64 / 1000.0,
                route.duration_seconds / 60,
                params.0.mode
            ),
            Err(e) => format!("Failed: {e}"),
        }
    }
}
