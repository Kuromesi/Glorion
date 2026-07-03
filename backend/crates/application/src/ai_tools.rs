use std::sync::Arc;
use std::sync::Mutex;

use rig_core::completion::ToolDefinition;
use rig_core::tool::Tool;
use serde::Deserialize;
use uuid::Uuid;

use domain::ai_conversation::PendingAiPoint;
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
    /// The city to search in, for example Beijing or Shanghai.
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

pub type PendingAiPoints = Arc<Mutex<Vec<PendingAiPoint>>>;

pub struct AddPointTool {
    pub pending_points: PendingAiPoints,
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
    /// City name (optional)
    pub city: Option<String>,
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
            description: "Prepare a point/place as a pending candidate for the user's confirmation. This does not save the point to the itinerary; the app will show an accept/reject marker on the map.".to_string(),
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
                        "description": "Which itinerary day this candidate belongs to (1-indexed). Defaults to 1."
                    },
                    "address": {
                        "type": "string",
                        "description": "Street address of the place"
                    },
                    "amap_poi_id": {
                        "type": "string",
                        "description": "AMap POI ID from search results"
                    },
                    "city": {
                        "type": "string",
                        "description": "City name for this place"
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
        if !args.longitude.is_finite() {
            return Err(AiToolError("invalid longitude".to_string()));
        }
        if !args.latitude.is_finite() {
            return Err(AiToolError("invalid latitude".to_string()));
        }

        let point = PendingAiPoint {
            day_index: args.day_index.unwrap_or(1),
            name: args.name,
            address: args.address,
            amap_poi_id: args.amap_poi_id,
            city: args.city,
            longitude: args.longitude,
            latitude: args.latitude,
            stay_minutes: args.stay_minutes,
            note: args.note,
        };

        self.pending_points
            .lock()
            .map_err(|_| AiToolError("pending point collector is unavailable".to_string()))?
            .push(point.clone());

        serde_json::to_string(&serde_json::json!({
            "status": "pending_confirmation",
            "message": "候选地点已准备，请让用户在地图上确认后再加入行程。",
            "point": point,
        })).map_err(|e| AiToolError(e.to_string()))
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    #[tokio::test]
    async fn add_point_collects_pending_point_without_persisting() {
        let pending_points = Arc::new(Mutex::new(Vec::new()));
        let tool = AddPointTool {
            pending_points: pending_points.clone(),
        };

        let output = tool
            .call(AddPointArgs {
                name: "杭州西湖风景名胜区".to_string(),
                longitude: 120.14138,
                latitude: 30.259244,
                day_index: Some(1),
                address: Some("杭州市西湖区龙井路1号".to_string()),
                amap_poi_id: Some("B023B187XT".to_string()),
                city: Some("杭州".to_string()),
                stay_minutes: Some(120),
                note: Some("适合半天游览".to_string()),
            })
            .await
            .expect("pending point should be accepted");

        assert!(output.contains("\"status\":\"pending_confirmation\""));
        let points = pending_points.lock().expect("pending points lock");
        assert_eq!(points.len(), 1);
        assert_eq!(points[0].name, "杭州西湖风景名胜区");
        assert_eq!(points[0].amap_poi_id.as_deref(), Some("B023B187XT"));
    }
}
