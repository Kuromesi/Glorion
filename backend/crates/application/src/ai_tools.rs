use std::sync::Arc;

use rig_core::completion::ToolDefinition;
use rig_core::tool::Tool;
use serde::Deserialize;
use uuid::Uuid;

use domain::plan_point::CreatePointRequest;
use rust_decimal::Decimal;

use crate::point_service::PointService;
use crate::ports::MapProvider;

// ── shared error type ──────────────────────────────────────────────────

#[derive(Debug, thiserror::Error)]
#[error("{0}")]
pub struct AiToolError(pub String);

// ── SearchPlacesTool ───────────────────────────────────────────────────

pub struct SearchPlacesTool {
    pub map_provider: Arc<dyn MapProvider>,
}

#[derive(Debug, Deserialize)]
pub struct SearchPlacesArgs {
    /// The keyword to search for (e.g. "coffee shop", "museum")
    pub keyword: String,
    /// The city to search in (e.g. "北京", "上海")
    pub city: String,
}

impl Tool for SearchPlacesTool {
    const NAME: &'static str = "search_places";

    type Error = AiToolError;
    type Args = SearchPlacesArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "Search for places/POIs by keyword in a given city using the map service. Returns a list of places with name, address, coordinates, and POI ID.".to_string(),
            parameters: serde_json::json!({
                "type": "object",
                "required": ["keyword", "city"],
                "properties": {
                    "keyword": {
                        "type": "string",
                        "description": "The search keyword, e.g. restaurant name, attraction, category"
                    },
                    "city": {
                        "type": "string",
                        "description": "The city to search in, e.g. 北京, 上海, 杭州"
                    }
                }
            }),
        }
    }

    async fn call(&self, args: Self::Args) -> Result<Self::Output, Self::Error> {
        let results = self
            .map_provider
            .search_places(&args.keyword, &args.city)
            .await
            .map_err(|e| AiToolError(e.to_string()))?;

        serde_json::to_string(&results).map_err(|e| AiToolError(e.to_string()))
    }
}

// ── AddPointTool ───────────────────────────────────────────────────────

pub struct AddPointTool {
    pub point_service: Arc<PointService>,
    pub user_id: Uuid,
    pub plan_id: Uuid,
}

#[derive(Debug, Deserialize)]
pub struct AddPointArgs {
    /// Name of the point / place
    pub name: String,
    /// Longitude
    pub longitude: f64,
    /// Latitude
    pub latitude: f64,
    /// Which day in the itinerary (0-indexed). Defaults to 0.
    pub day_index: Option<i32>,
    /// Street address (optional)
    pub address: Option<String>,
    /// AMap POI ID (optional, from search_places results)
    pub amap_poi_id: Option<String>,
    /// Estimated minutes to stay (optional)
    pub stay_minutes: Option<i32>,
    /// Additional notes (optional)
    pub note: Option<String>,
}

impl Tool for AddPointTool {
    const NAME: &'static str = "add_point";

    type Error = AiToolError;
    type Args = AddPointArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "Add a point/place to the user's travel plan. Use this after searching for places to add a selected place to the itinerary.".to_string(),
            parameters: serde_json::json!({
                "type": "object",
                "required": ["name", "longitude", "latitude"],
                "properties": {
                    "name": {
                        "type": "string",
                        "description": "Name of the place"
                    },
                    "longitude": {
                        "type": "number",
                        "description": "Longitude coordinate"
                    },
                    "latitude": {
                        "type": "number",
                        "description": "Latitude coordinate"
                    },
                    "day_index": {
                        "type": "integer",
                        "description": "Which day to add this point to (0-indexed). Defaults to 0."
                    },
                    "address": {
                        "type": "string",
                        "description": "Street address of the place"
                    },
                    "amap_poi_id": {
                        "type": "string",
                        "description": "AMap POI ID from search results"
                    },
                    "stay_minutes": {
                        "type": "integer",
                        "description": "Estimated visit duration in minutes"
                    },
                    "note": {
                        "type": "string",
                        "description": "Additional notes about this stop"
                    }
                }
            }),
        }
    }

    async fn call(&self, args: Self::Args) -> Result<Self::Output, Self::Error> {
        let lng = Decimal::try_from(args.longitude)
            .map_err(|e| AiToolError(format!("invalid longitude: {e}")))?;
        let lat = Decimal::try_from(args.latitude)
            .map_err(|e| AiToolError(format!("invalid latitude: {e}")))?;

        let req = CreatePointRequest {
            day_index: args.day_index.unwrap_or(0),
            name: args.name,
            address: args.address,
            amap_poi_id: args.amap_poi_id,
            city: None,
            point_type: None,
            longitude: lng,
            latitude: lat,
            stay_minutes: args.stay_minutes,
            tags: None,
            note: args.note,
        };

        let point = self
            .point_service
            .add_point(self.plan_id, self.user_id, req)
            .await
            .map_err(|e| AiToolError(e.to_string()))?;

        serde_json::to_string(&point).map_err(|e| AiToolError(e.to_string()))
    }
}

// ── ListPointsTool ─────────────────────────────────────────────────────

pub struct ListPointsTool {
    pub point_service: Arc<PointService>,
    pub user_id: Uuid,
    pub plan_id: Uuid,
}

#[derive(Debug, Deserialize)]
pub struct ListPointsArgs {}

impl Tool for ListPointsTool {
    const NAME: &'static str = "list_points";

    type Error = AiToolError;
    type Args = ListPointsArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "List all points/places currently in the user's travel plan. Use this to see the current itinerary.".to_string(),
            parameters: serde_json::json!({
                "type": "object",
                "properties": {}
            }),
        }
    }

    async fn call(&self, _args: Self::Args) -> Result<Self::Output, Self::Error> {
        let points = self
            .point_service
            .list_points(self.plan_id, self.user_id)
            .await
            .map_err(|e| AiToolError(e.to_string()))?;

        serde_json::to_string(&points).map_err(|e| AiToolError(e.to_string()))
    }
}
