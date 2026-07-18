use std::sync::Arc;
use std::sync::Mutex;

use chrono::NaiveDate;
use rig_core::completion::ToolDefinition;
use rig_core::tool::Tool;
use rust_decimal::Decimal;
use serde::Deserialize;
use uuid::Uuid;

use crate::plan_service::PlanService;
use crate::point_service::PointService;
use crate::ports::{MapProvider, WeatherProvider, WebSearchProvider};
use crate::route_service::RouteService;
use crate::tool_kernel::{
    context::ToolContext,
    error::ToolKernelError,
    map::{SearchPlacesArgs, ToolKernel},
};
use domain::ai_conversation::{AiPlanOption, PendingAiPoint};
use domain::plan_operation::{ActorKind, OpContext};
use domain::plan_point::{CreatePointRequest, PlanPoint, UpdatePointRequest};
use domain::plan_route::{CalculateRouteRequest, RouteMode};
use domain::trip_plan::{PlanVisibility, UpdatePlanRequest};

// ── shared error type ──────────────────────────────────────────────────

#[derive(Debug, thiserror::Error)]
#[error("{0}")]
pub struct AiToolError(pub String);

impl From<ToolKernelError> for AiToolError {
    fn from(error: ToolKernelError) -> Self {
        Self(error.to_string())
    }
}

// ── AskUserTool ───────────────────────────────────────────────────────

pub struct AskUserTool;

#[derive(Debug, Deserialize)]
pub struct AskUserArgs {
    pub question: String,
    pub options: Vec<AskUserOptionArg>,
    pub allow_free_text: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
pub enum AskUserOptionArg {
    Text(String),
    Object {
        label: String,
        value: Option<String>,
    },
}

impl Tool for AskUserTool {
    const NAME: &'static str = "ask_user";

    type Error = AiToolError;
    type Args = AskUserArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "Ask the user one concise follow-up question and show 2-4 answer options as buttons. The app ALWAYS renders its own built-in free-text entry for custom answers, so provide only concrete, mutually-exclusive options and do NOT add a catch-all option such as \"其他\", \"其他组合\", \"都可以\", or \"other\" — those are handled by the app. Use this when a missing preference would materially change the itinerary. Ask only one question, then stop and wait for the user's answer.".to_string(),
            parameters: serde_json::json!({
                "type": "object",
                "required": ["question", "options"],
                "properties": {
                    "question": {
                        "type": "string",
                        "description": "One concise question to ask the user."
                    },
                    "options": {
                        "type": "array",
                        "minItems": 2,
                        "maxItems": 4,
                        "items": {
                            "type": "object",
                            "required": ["label"],
                            "properties": {
                                "label": {
                                    "type": "string",
                                    "description": "Short button label."
                                },
                                "value": {
                                    "type": "string",
                                    "description": "Answer text to send when selected. Defaults to label."
                                }
                            }
                        }
                    },
                    "allow_free_text": {
                        "type": "boolean",
                        "description": "Deprecated; custom answers are always available in the app."
                    }
                }
            }),
        }
    }

    async fn call(&self, args: Self::Args) -> Result<Self::Output, Self::Error> {
        if args.question.trim().is_empty() {
            return Err(AiToolError("question is required".to_string()));
        }
        // The app always renders a built-in free-text entry, so `allow_free_text`
        // is ignored; concrete options are always required (and must be non-empty
        // once trimmed) or the client would render a question with no choices.
        let has_usable_option = args.options.iter().any(|option| match option {
            AskUserOptionArg::Text(label) => !label.trim().is_empty(),
            AskUserOptionArg::Object { label, .. } => !label.trim().is_empty(),
        });
        if !has_usable_option {
            return Err(AiToolError(
                "at least one non-empty option label is required".to_string(),
            ));
        }

        serde_json::to_string(&serde_json::json!({
            "status": "waiting_for_user",
            "message": "Question sent to the user. Stop and wait for the user's answer.",
        }))
        .map_err(|e| AiToolError(e.to_string()))
    }
}

// ── PreviewPlanOptionsTool ────────────────────────────────────────────

pub struct PreviewPlanOptionsTool;

#[derive(Debug, Deserialize)]
pub struct PreviewPlanOptionsArgs {
    pub options: Vec<AiPlanOption>,
}

impl Tool for PreviewPlanOptionsTool {
    const NAME: &'static str = "preview_plan_options";

    type Error = AiToolError;
    type Args = PreviewPlanOptionsArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "Send itinerary options to the app so the user can preview each option's temporary points on the map and then adopt one (adopting saves all of that option's points at once). Pass 1 option to present a single complete itinerary draft (the normal case for '帮我规划/生成一个行程'), or 2-4 options to offer alternatives. This never saves anything by itself and does not call save_point.".to_string(),
            parameters: serde_json::json!({
                "type": "object",
                "required": ["options"],
                "properties": {
                    "options": {
                        "type": "array",
                        "minItems": 1,
                        "maxItems": 4,
                        "items": {
                            "type": "object",
                            "required": ["id", "title", "points"],
                            "properties": {
                                "id": {"type": "string", "description": "Stable short id such as option_a"},
                                "title": {"type": "string", "description": "Short option title"},
                                "summary": {"type": "string", "description": "One-sentence reason to choose this option"},
                                "points": {
                                    "type": "array",
                                    "minItems": 1,
                                    "items": {
                                        "type": "object",
                                        "required": ["day_index", "name", "longitude", "latitude"],
                                        "properties": {
                                            "day_index": {"type": "integer", "minimum": 1},
                                            "name": {"type": "string"},
                                            "address": {"type": ["string", "null"]},
                                            "amap_poi_id": {"type": ["string", "null"]},
                                            "point_type": {"type": ["string", "null"], "enum": ["scenic", "food", "hotel", "transit", null], "description": "Category for the map icon: scenic (attraction), food (restaurant), hotel, transit"},
                                            "city": {"type": ["string", "null"]},
                                            "longitude": {"type": "number"},
                                            "latitude": {"type": "number"},
                                            "stay_minutes": {"type": ["integer", "null"], "minimum": 1},
                                            "note": {"type": ["string", "null"]}
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }),
        }
    }

    async fn call(&self, args: Self::Args) -> Result<Self::Output, Self::Error> {
        if args.options.is_empty() {
            return Err(AiToolError("options are required".to_string()));
        }

        serde_json::to_string(&serde_json::json!({
            "status": "sent_to_user",
            "message": "Options sent to the app for map preview. Ask the user which option they prefer before saving points.",
        }))
        .map_err(|e| AiToolError(e.to_string()))
    }
}

fn parse_uuid(value: &str, field: &str) -> Result<Uuid, AiToolError> {
    value
        .parse::<Uuid>()
        .map_err(|_| AiToolError(format!("invalid {field}")))
}

fn parse_optional_date(
    value: Option<Option<String>>,
    field: &str,
) -> Result<Option<Option<NaiveDate>>, AiToolError> {
    value
        .map(|date| {
            date.map(|date| {
                NaiveDate::parse_from_str(&date, "%Y-%m-%d")
                    .map_err(|_| AiToolError(format!("invalid {field}; expected YYYY-MM-DD")))
            })
            .transpose()
        })
        .transpose()
}

fn parse_visibility(value: Option<String>) -> Result<Option<PlanVisibility>, AiToolError> {
    value
        .map(|visibility| match visibility.as_str() {
            "private" => Ok(PlanVisibility::Private),
            "friends" => Ok(PlanVisibility::Friends),
            "public" => Ok(PlanVisibility::Public),
            _ => Err(AiToolError(
                "invalid visibility; use private, friends, or public".to_string(),
            )),
        })
        .transpose()
}

fn decimal_from_f64(value: f64, field: &str) -> Result<Decimal, AiToolError> {
    if !value.is_finite() {
        return Err(AiToolError(format!("invalid {field}")));
    }
    Decimal::try_from(value).map_err(|e| AiToolError(format!("invalid {field}: {e}")))
}

fn optional_decimal_from_f64(
    value: Option<f64>,
    field: &str,
) -> Result<Option<Decimal>, AiToolError> {
    value
        .map(|value| decimal_from_f64(value, field))
        .transpose()
}

fn empty_update_point_request() -> UpdatePointRequest {
    UpdatePointRequest {
        name: None,
        address: None,
        amap_poi_id: None,
        city: None,
        point_type: None,
        longitude: None,
        latitude: None,
        stay_minutes: None,
        tags: None,
        day_index: None,
        note: None,
        photos: None,
    }
}

fn point_lng_lat(point: &PlanPoint) -> (f64, f64) {
    (
        point.longitude.to_string().parse::<f64>().unwrap_or(0.0),
        point.latitude.to_string().parse::<f64>().unwrap_or(0.0),
    )
}

fn distance_meters(a: &PlanPoint, b: &PlanPoint) -> f64 {
    let (lng_a, lat_a) = point_lng_lat(a);
    let (lng_b, lat_b) = point_lng_lat(b);
    let earth_radius_m = 6_371_000.0_f64;
    let d_lat = (lat_b - lat_a).to_radians();
    let d_lng = (lng_b - lng_a).to_radians();
    let lat_a = lat_a.to_radians();
    let lat_b = lat_b.to_radians();
    let h = (d_lat / 2.0).sin().powi(2) + lat_a.cos() * lat_b.cos() * (d_lng / 2.0).sin().powi(2);
    2.0 * earth_radius_m * h.sqrt().asin()
}

// ── SearchPlacesTool ───────────────────────────────────────────────────

pub struct SearchPlacesTool {
    pub kernel: Arc<ToolKernel>,
    pub context: ToolContext,
    pub effects: crate::context::effects::ToolTraceSink,
}

impl Tool for SearchPlacesTool {
    const NAME: &'static str = "search_places";

    type Error = AiToolError;
    type Args = SearchPlacesArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "Search for places/POIs by keyword in a given city using the map service. Provide a specific keyword and city for good results. Returns a list of places with name, address, coordinates, and POI ID.".to_string(),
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
            .kernel
            .search_places(&args, &self.context)
            .await
            .map_err(AiToolError::from)?;

        crate::context::effects::record(
            &self.effects,
            crate::context::effects::ToolTrace::places_searched(&args.keyword, &results),
        );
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
    /// Which day in the itinerary (1-indexed). Defaults to 1.
    pub day_index: Option<i32>,
    /// Street address (optional)
    pub address: Option<String>,
    /// AMap POI ID (optional, from search_places results)
    pub amap_poi_id: Option<String>,
    /// Category for the map icon: scenic | food | hotel | transit (optional)
    pub point_type: Option<String>,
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
            description: "Prepare a point/place as a pending candidate for the user's confirmation. This does NOT save the point to the itinerary; the app shows an accept/reject marker on the map. After calling, ask the user to confirm on the map — do not claim the point has already been added or saved.".to_string(),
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
                        "minimum": 1,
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
                    "point_type": {
                        "type": "string",
                        "enum": ["scenic", "food", "hotel", "transit"],
                        "description": "Category for the map icon: scenic (attraction), food (restaurant), hotel, transit"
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
            point_type: args.point_type,
            city: args.city,
            longitude: args.longitude,
            latitude: args.latitude,
            // Treat non-positive durations as "unset" for consistency with
            // preview_plan_options parsing.
            stay_minutes: args.stay_minutes.filter(|m| *m > 0),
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
        }))
        .map_err(|e| AiToolError(e.to_string()))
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

// ── GetPlanTool ───────────────────────────────────────────────────────

pub struct GetPlanTool {
    pub plan_service: Arc<PlanService>,
    pub point_service: Arc<PointService>,
    pub user_id: Uuid,
    pub plan_id: Uuid,
}

#[derive(Debug, Deserialize)]
pub struct GetPlanArgs {}

impl Tool for GetPlanTool {
    const NAME: &'static str = "get_plan";

    type Error = AiToolError;
    type Args = GetPlanArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "Read the full current travel plan, including plan metadata and all saved points in day/order sequence.".to_string(),
            parameters: serde_json::json!({
                "type": "object",
                "properties": {}
            }),
        }
    }

    async fn call(&self, _args: Self::Args) -> Result<Self::Output, Self::Error> {
        let plan = self
            .plan_service
            .get_plan(self.plan_id, self.user_id)
            .await
            .map_err(|e| AiToolError(e.to_string()))?;
        let points = self
            .point_service
            .list_points(self.plan_id, self.user_id)
            .await
            .map_err(|e| AiToolError(e.to_string()))?;

        serde_json::to_string(&serde_json::json!({
            "plan": plan,
            "points": points,
        }))
        .map_err(|e| AiToolError(e.to_string()))
    }
}

// ── UpdatePlanTool ────────────────────────────────────────────────────

pub struct UpdatePlanTool {
    pub plan_service: Arc<PlanService>,
    pub user_id: Uuid,
    pub plan_id: Uuid,
    pub action_id: Uuid,
    pub effects: crate::context::effects::ToolTraceSink,
}

#[derive(Debug, Deserialize)]
pub struct UpdatePlanArgs {
    pub title: Option<String>,
    pub start_date: Option<Option<String>>,
    pub end_date: Option<Option<String>>,
    pub description: Option<Option<String>>,
    pub visibility: Option<String>,
    pub day_count: Option<i32>,
}

impl Tool for UpdatePlanTool {
    const NAME: &'static str = "update_plan";

    type Error = AiToolError;
    type Args = UpdatePlanArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "Update current plan metadata such as title, date range, description, visibility, and day count. Uses the current version automatically.".to_string(),
            parameters: serde_json::json!({
                "type": "object",
                "properties": {
                    "title": {"type": "string", "description": "New plan title"},
                    "start_date": {"type": ["string", "null"], "description": "Start date as YYYY-MM-DD, or null to clear"},
                    "end_date": {"type": ["string", "null"], "description": "End date as YYYY-MM-DD, or null to clear"},
                    "description": {"type": ["string", "null"], "description": "Plan description, or null to clear"},
                    "visibility": {"type": "string", "enum": ["private", "friends", "public"]},
                    "day_count": {"type": "integer", "minimum": 1}
                }
            }),
        }
    }

    async fn call(&self, args: Self::Args) -> Result<Self::Output, Self::Error> {
        let current = self
            .plan_service
            .get_plan(self.plan_id, self.user_id)
            .await
            .map_err(|e| AiToolError(e.to_string()))?;

        let req = UpdatePlanRequest {
            title: args.title,
            start_date: parse_optional_date(args.start_date, "start_date")?,
            end_date: parse_optional_date(args.end_date, "end_date")?,
            description: args.description,
            visibility: parse_visibility(args.visibility)?,
            day_count: args.day_count,
            resource_version: current.resource_version,
        };

        let plan = self
            .plan_service
            .update_plan(
                self.plan_id,
                self.user_id,
                req,
                &OpContext::with_action_id(self.action_id, self.user_id, ActorKind::Ai),
            )
            .await
            .map_err(|e| AiToolError(e.to_string()))?;

        crate::context::effects::record(
            &self.effects,
            crate::context::effects::ToolTrace::plan_updated(&plan),
        );
        serde_json::to_string(&plan).map_err(|e| AiToolError(e.to_string()))
    }
}

// ── SavePointTool ─────────────────────────────────────────────────────

pub struct SavePointTool {
    pub point_service: Arc<PointService>,
    pub user_id: Uuid,
    pub plan_id: Uuid,
    pub action_id: Uuid,
    pub effects: crate::context::effects::ToolTraceSink,
}

#[derive(Debug, Deserialize)]
pub struct SavePointArgs {
    pub name: String,
    pub longitude: f64,
    pub latitude: f64,
    pub day_index: Option<i32>,
    pub address: Option<String>,
    pub amap_poi_id: Option<String>,
    pub city: Option<String>,
    pub point_type: Option<String>,
    pub stay_minutes: Option<i32>,
    pub tags: Option<Vec<String>>,
    pub note: Option<String>,
}

impl Tool for SavePointTool {
    const NAME: &'static str = "save_point";

    type Error = AiToolError;
    type Args = SavePointArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "Save a place directly into the current itinerary when the user explicitly asks to add it. Do not use for tentative suggestions; use add_point for confirmation candidates.".to_string(),
            parameters: serde_json::json!({
                "type": "object",
                "required": ["name", "longitude", "latitude"],
                "properties": {
                    "name": {"type": "string"},
                    "longitude": {"type": "number"},
                    "latitude": {"type": "number"},
                    "day_index": {"type": "integer", "minimum": 1, "description": "1-based itinerary day; defaults to 1"},
                    "address": {"type": "string"},
                    "amap_poi_id": {"type": "string"},
                    "city": {"type": "string"},
                    "point_type": {"type": "string", "enum": ["scenic", "food", "hotel", "transit"]},
                    "stay_minutes": {"type": "integer", "minimum": 1},
                    "tags": {"type": "array", "items": {"type": "string"}},
                    "note": {"type": "string"}
                }
            }),
        }
    }

    async fn call(&self, args: Self::Args) -> Result<Self::Output, Self::Error> {
        let req = CreatePointRequest {
            day_index: args.day_index.unwrap_or(1),
            name: args.name,
            address: args.address,
            amap_poi_id: args.amap_poi_id,
            city: args.city,
            point_type: args.point_type,
            longitude: decimal_from_f64(args.longitude, "longitude")?,
            latitude: decimal_from_f64(args.latitude, "latitude")?,
            stay_minutes: args.stay_minutes.filter(|m| *m > 0),
            tags: args.tags,
            note: args.note,
        };
        let point = self
            .point_service
            .add_point(
                self.plan_id,
                self.user_id,
                req,
                &OpContext::with_action_id(self.action_id, self.user_id, ActorKind::Ai),
            )
            .await
            .map_err(|e| AiToolError(e.to_string()))?;

        crate::context::effects::record(
            &self.effects,
            crate::context::effects::ToolTrace::point_saved(&point),
        );
        serde_json::to_string(&point).map_err(|e| AiToolError(e.to_string()))
    }
}

// ── UpdatePointTool ───────────────────────────────────────────────────

pub struct UpdatePointTool {
    pub point_service: Arc<PointService>,
    pub user_id: Uuid,
    pub plan_id: Uuid,
    pub action_id: Uuid,
    pub effects: crate::context::effects::ToolTraceSink,
}

#[derive(Debug, Deserialize)]
pub struct UpdatePointArgs {
    pub point_id: String,
    pub name: Option<String>,
    pub address: Option<String>,
    pub amap_poi_id: Option<String>,
    pub city: Option<String>,
    pub point_type: Option<String>,
    pub longitude: Option<f64>,
    pub latitude: Option<f64>,
    pub stay_minutes: Option<i32>,
    pub tags: Option<Vec<String>>,
    pub day_index: Option<i32>,
    pub note: Option<String>,
    pub photos: Option<Vec<String>>,
}

impl Tool for UpdatePointTool {
    const NAME: &'static str = "update_point";

    type Error = AiToolError;
    type Args = UpdatePointArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "Update a saved itinerary point by point_id. Can change name, day, type, address, coordinates, stay duration, tags, notes, or photos.".to_string(),
            parameters: serde_json::json!({
                "type": "object",
                "required": ["point_id"],
                "properties": {
                    "point_id": {"type": "string", "description": "UUID of the saved point"},
                    "name": {"type": "string"},
                    "address": {"type": "string"},
                    "amap_poi_id": {"type": "string"},
                    "city": {"type": "string"},
                    "point_type": {"type": "string", "enum": ["scenic", "food", "hotel", "transit"]},
                    "longitude": {"type": "number"},
                    "latitude": {"type": "number"},
                    "stay_minutes": {"type": "integer", "minimum": 1},
                    "tags": {"type": "array", "items": {"type": "string"}},
                    "day_index": {"type": "integer", "minimum": 1},
                    "note": {"type": "string"},
                    "photos": {"type": "array", "items": {"type": "string"}}
                }
            }),
        }
    }

    async fn call(&self, args: Self::Args) -> Result<Self::Output, Self::Error> {
        let point_id = parse_uuid(&args.point_id, "point_id")?;
        let req = UpdatePointRequest {
            name: args.name,
            address: args.address,
            amap_poi_id: args.amap_poi_id,
            city: args.city,
            point_type: args.point_type,
            longitude: optional_decimal_from_f64(args.longitude, "longitude")?,
            latitude: optional_decimal_from_f64(args.latitude, "latitude")?,
            stay_minutes: args.stay_minutes,
            tags: args.tags,
            day_index: args.day_index,
            note: args.note,
            photos: args.photos,
        };
        // AI tools are a single-writer path with no client-supplied version, so
        // skip the optimistic-lock predicate (None); the repo bumps the version.
        let point = self
            .point_service
            .update_point(
                self.plan_id,
                point_id,
                self.user_id,
                req,
                None,
                &OpContext::with_action_id(self.action_id, self.user_id, ActorKind::Ai),
            )
            .await
            .map_err(|e| AiToolError(e.to_string()))?;

        crate::context::effects::record(
            &self.effects,
            crate::context::effects::ToolTrace::point_updated(&point),
        );
        serde_json::to_string(&point).map_err(|e| AiToolError(e.to_string()))
    }
}

// ── DeletePointTool ───────────────────────────────────────────────────

pub struct DeletePointTool {
    pub point_service: Arc<PointService>,
    pub user_id: Uuid,
    pub plan_id: Uuid,
    pub action_id: Uuid,
    pub effects: crate::context::effects::ToolTraceSink,
}

#[derive(Debug, Deserialize)]
pub struct DeletePointArgs {
    pub point_id: String,
}

impl Tool for DeletePointTool {
    const NAME: &'static str = "delete_point";

    type Error = AiToolError;
    type Args = DeletePointArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "Delete a saved point from the current itinerary by point_id.".to_string(),
            parameters: serde_json::json!({
                "type": "object",
                "required": ["point_id"],
                "properties": {
                    "point_id": {"type": "string", "description": "UUID of the saved point"}
                }
            }),
        }
    }

    async fn call(&self, args: Self::Args) -> Result<Self::Output, Self::Error> {
        let point_id = parse_uuid(&args.point_id, "point_id")?;
        self.point_service
            .delete_point(
                self.plan_id,
                point_id,
                self.user_id,
                &OpContext::with_action_id(self.action_id, self.user_id, ActorKind::Ai),
            )
            .await
            .map_err(|e| AiToolError(e.to_string()))?;

        crate::context::effects::record(
            &self.effects,
            crate::context::effects::ToolTrace::point_deleted(point_id),
        );
        serde_json::to_string(&serde_json::json!({"deleted": true, "point_id": point_id}))
            .map_err(|e| AiToolError(e.to_string()))
    }
}

// ── MovePointTool ─────────────────────────────────────────────────────

pub struct MovePointTool {
    pub point_service: Arc<PointService>,
    pub user_id: Uuid,
    pub plan_id: Uuid,
    pub action_id: Uuid,
    pub effects: crate::context::effects::ToolTraceSink,
}

#[derive(Debug, Deserialize)]
pub struct MovePointArgs {
    pub point_id: String,
    pub day_index: Option<i32>,
    pub ordered_point_ids: Option<Vec<String>>,
}

fn trace_for_move(
    point_id: Uuid,
    moved_point: Option<&PlanPoint>,
    points: &[PlanPoint],
) -> Option<crate::context::effects::ToolTrace> {
    points
        .iter()
        .find(|point| point.id == point_id)
        .or_else(|| moved_point.filter(|point| point.id == point_id))
        .map(crate::context::effects::ToolTrace::point_moved)
}

fn validate_reorder_target(
    point_id: Uuid,
    day_index: Option<i32>,
    ordered_point_ids: Option<&[Uuid]>,
) -> Result<(), AiToolError> {
    if day_index.is_none()
        && let Some(ordered_point_ids) = ordered_point_ids
        && !ordered_point_ids.contains(&point_id)
    {
        return Err(AiToolError(
            "point_id must be included in ordered_point_ids for a reorder-only move".to_string(),
        ));
    }
    Ok(())
}

impl Tool for MovePointTool {
    const NAME: &'static str = "move_point";

    type Error = AiToolError;
    type Args = MovePointArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "Move a point to another day and/or reorder points. Provide day_index to move days, ordered_point_ids to set the display order for the affected day.".to_string(),
            parameters: serde_json::json!({
                "type": "object",
                "required": ["point_id"],
                "properties": {
                    "point_id": {"type": "string"},
                    "day_index": {"type": "integer", "minimum": 1},
                    "ordered_point_ids": {"type": "array", "items": {"type": "string"}, "description": "Point UUIDs in desired order"}
                }
            }),
        }
    }

    async fn call(&self, args: Self::Args) -> Result<Self::Output, Self::Error> {
        if args.day_index.is_none() && args.ordered_point_ids.is_none() {
            return Err(AiToolError(
                "provide day_index, ordered_point_ids, or both".to_string(),
            ));
        }

        let point_id = parse_uuid(&args.point_id, "point_id")?;
        let ordered_ids = args
            .ordered_point_ids
            .as_ref()
            .map(|ids| {
                ids.iter()
                    .map(|id| parse_uuid(id, "ordered_point_ids"))
                    .collect::<Result<Vec<_>, _>>()
            })
            .transpose()?;
        validate_reorder_target(point_id, args.day_index, ordered_ids.as_deref())?;

        let ctx = OpContext::with_action_id(self.action_id, self.user_id, ActorKind::Ai);
        let mut moved_point = None;

        if let Some(day_index) = args.day_index {
            let mut req = empty_update_point_request();
            req.day_index = Some(day_index);
            moved_point = Some(
                self.point_service
                    .update_point(self.plan_id, point_id, self.user_id, req, None, &ctx)
                    .await
                    .map_err(|e| AiToolError(e.to_string()))?,
            );
        }

        if let Some(ordered_ids) = ordered_ids {
            self.point_service
                .reorder_points(self.plan_id, self.user_id, ordered_ids, &ctx)
                .await
                .map_err(|e| AiToolError(e.to_string()))?;
        }

        let points = self
            .point_service
            .list_points(self.plan_id, self.user_id)
            .await
            .map_err(|e| AiToolError(e.to_string()))?;

        if let Some(trace) = trace_for_move(point_id, moved_point.as_ref(), &points) {
            crate::context::effects::record(&self.effects, trace);
        }
        serde_json::to_string(&serde_json::json!({
            "moved_point": moved_point,
            "points": points,
        }))
        .map_err(|e| AiToolError(e.to_string()))
    }
}

// ── CalculateRouteTool ────────────────────────────────────────────────

pub struct CalculateRouteTool {
    pub route_service: Arc<RouteService>,
    pub user_id: Uuid,
    pub plan_id: Uuid,
    pub effects: crate::context::effects::ToolTraceSink,
}

#[derive(Debug, Deserialize)]
pub struct CalculateRouteArgs {
    pub day_index: i32,
    pub mode: String,
}

impl Tool for CalculateRouteTool {
    const NAME: &'static str = "calculate_route";

    type Error = AiToolError;
    type Args = CalculateRouteArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "Calculate AND persist the route for one day of the current itinerary (this modifies the plan). Requires at least two saved points on that day. Only call after the user has approved routing; for a tentative suggestion, explain it first and wait for confirmation.".to_string(),
            parameters: serde_json::json!({
                "type": "object",
                "required": ["day_index", "mode"],
                "properties": {
                    "day_index": {"type": "integer", "minimum": 1},
                    "mode": {"type": "string", "enum": ["walking", "driving", "bicycling", "transit"]}
                }
            }),
        }
    }

    async fn call(&self, args: Self::Args) -> Result<Self::Output, Self::Error> {
        let mode = RouteMode::parse(&args.mode).ok_or_else(|| {
            AiToolError("invalid mode; use walking, driving, bicycling, or transit".to_string())
        })?;
        let route = self
            .route_service
            .calculate_route(
                self.plan_id,
                self.user_id,
                CalculateRouteRequest {
                    day_index: args.day_index,
                    mode,
                },
            )
            .await
            .map_err(|e| AiToolError(e.to_string()))?;

        crate::context::effects::record(
            &self.effects,
            crate::context::effects::ToolTrace::route_calculated(
                route.day_index,
                route.mode.as_str(),
            ),
        );
        serde_json::to_string(&route).map_err(|e| AiToolError(e.to_string()))
    }
}

// ── Planning advisory tools ───────────────────────────────────────────

pub struct ValidatePlanTool {
    pub plan_service: Arc<PlanService>,
    pub point_service: Arc<PointService>,
    pub user_id: Uuid,
    pub plan_id: Uuid,
}

#[derive(Debug, Deserialize)]
pub struct ValidatePlanArgs {}

impl Tool for ValidatePlanTool {
    const NAME: &'static str = "validate_plan";

    type Error = AiToolError;
    type Args = ValidatePlanArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "Check whether the current itinerary is reasonable. Reports empty days, missing stay durations, overpacked days, and rough long-distance day routes without changing the plan.".to_string(),
            parameters: serde_json::json!({
                "type": "object",
                "properties": {}
            }),
        }
    }

    async fn call(&self, _args: Self::Args) -> Result<Self::Output, Self::Error> {
        let plan = self
            .plan_service
            .get_plan(self.plan_id, self.user_id)
            .await
            .map_err(|e| AiToolError(e.to_string()))?;
        let points = self
            .point_service
            .list_points(self.plan_id, self.user_id)
            .await
            .map_err(|e| AiToolError(e.to_string()))?;

        let mut issues = Vec::new();
        for day in 1..=plan.day_count {
            let day_points: Vec<&PlanPoint> =
                points.iter().filter(|p| p.day_index == day).collect();
            if day_points.is_empty() {
                issues.push(serde_json::json!({
                    "severity": "warning",
                    "day_index": day,
                    "message": "这一天还没有安排地点。",
                }));
                continue;
            }

            let missing_stay = day_points
                .iter()
                .filter(|point| point.stay_minutes.is_none())
                .count();
            if missing_stay > 0 {
                issues.push(serde_json::json!({
                    "severity": "info",
                    "day_index": day,
                    "message": format!("{missing_stay} 个地点缺少建议停留时长，时间评估可能偏差。"),
                }));
            }

            let known_stay_minutes: i32 = day_points
                .iter()
                .filter_map(|point| point.stay_minutes)
                .sum();
            if known_stay_minutes > 480 {
                issues.push(serde_json::json!({
                    "severity": "warning",
                    "day_index": day,
                    "message": format!("已知停留时长约 {} 小时，可能过满。", known_stay_minutes as f64 / 60.0),
                }));
            }

            let rough_distance_meters: f64 = day_points
                .windows(2)
                .map(|pair| distance_meters(pair[0], pair[1]))
                .sum();
            if rough_distance_meters > 60_000.0 {
                issues.push(serde_json::json!({
                    "severity": "warning",
                    "day_index": day,
                    "message": format!("按当前顺序粗略直线距离约 {:.1} 公里，建议检查路线或分天。", rough_distance_meters / 1000.0),
                }));
            }
        }

        serde_json::to_string(&serde_json::json!({
            "status": if issues.is_empty() { "ok" } else { "needs_review" },
            "issue_count": issues.len(),
            "issues": issues,
        }))
        .map_err(|e| AiToolError(e.to_string()))
    }
}

pub struct OptimizeDayTool {
    pub point_service: Arc<PointService>,
    pub user_id: Uuid,
    pub plan_id: Uuid,
}

#[derive(Debug, Deserialize)]
pub struct OptimizeDayArgs {
    pub day_index: i32,
    pub start_point_id: Option<String>,
}

impl Tool for OptimizeDayTool {
    const NAME: &'static str = "optimize_day";

    type Error = AiToolError;
    type Args = OptimizeDayArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "Suggest an optimized visit order for one day using a nearest-neighbor coordinate heuristic. This returns a recommendation only and does not save changes.".to_string(),
            parameters: serde_json::json!({
                "type": "object",
                "required": ["day_index"],
                "properties": {
                    "day_index": {"type": "integer", "minimum": 1},
                    "start_point_id": {"type": "string", "description": "Optional point UUID to force as the first stop"}
                }
            }),
        }
    }

    async fn call(&self, args: Self::Args) -> Result<Self::Output, Self::Error> {
        let start_point_id = args
            .start_point_id
            .as_deref()
            .map(|id| parse_uuid(id, "start_point_id"))
            .transpose()?;

        let points = self
            .point_service
            .list_points(self.plan_id, self.user_id)
            .await
            .map_err(|e| AiToolError(e.to_string()))?;
        let mut remaining: Vec<PlanPoint> = points
            .into_iter()
            .filter(|point| point.day_index == args.day_index)
            .collect();
        let original_ids: Vec<Uuid> = remaining.iter().map(|point| point.id).collect();

        if remaining.len() < 2 {
            return serde_json::to_string(&serde_json::json!({
                "day_index": args.day_index,
                "changed": false,
                "message": "这一天少于 2 个地点，不需要优化顺序。",
                "recommended_order": remaining,
            }))
            .map_err(|e| AiToolError(e.to_string()));
        }

        let start_index = match start_point_id {
            Some(id) => remaining
                .iter()
                .position(|point| point.id == id)
                .ok_or_else(|| {
                    AiToolError("start_point_id is not in the requested day".to_string())
                })?,
            None => 0,
        };
        let mut ordered = vec![remaining.remove(start_index)];
        let mut total_distance_meters = 0.0;

        while !remaining.is_empty() {
            let current = ordered.last().expect("ordered has current point");
            let (next_index, next_distance) = remaining
                .iter()
                .enumerate()
                .map(|(idx, point)| (idx, distance_meters(current, point)))
                .min_by(|(_, left), (_, right)| {
                    left.partial_cmp(right).unwrap_or(std::cmp::Ordering::Equal)
                })
                .expect("remaining has at least one point");
            total_distance_meters += next_distance;
            ordered.push(remaining.remove(next_index));
        }

        let recommended_order: Vec<_> = ordered
            .iter()
            .map(|point| {
                serde_json::json!({
                    "id": point.id,
                    "name": point.name,
                    "day_index": point.day_index,
                    "sort_order": point.sort_order,
                })
            })
            .collect();
        let recommended_ids: Vec<Uuid> = ordered.iter().map(|point| point.id).collect();

        serde_json::to_string(&serde_json::json!({
            "day_index": args.day_index,
            "changed": recommended_ids != original_ids,
            "estimated_direct_distance_meters": total_distance_meters.round() as i64,
            "recommended_point_ids": recommended_ids,
            "recommended_order": recommended_order,
            "message": "这是基于直线距离的顺序建议；用户确认后再调用 move_point 保存顺序。",
        }))
        .map_err(|e| AiToolError(e.to_string()))
    }
}

// ── Map detail tools ──────────────────────────────────────────────────

pub struct GetPlaceDetailsTool {
    pub map_provider: Arc<dyn MapProvider>,
}

#[derive(Debug, Deserialize)]
pub struct GetPlaceDetailsArgs {
    pub poi_id: String,
}

impl Tool for GetPlaceDetailsTool {
    const NAME: &'static str = "get_place_details";

    type Error = AiToolError;
    type Args = GetPlaceDetailsArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "Get details for a map POI by AMap POI ID, including address, coordinates, city, and category.".to_string(),
            parameters: serde_json::json!({
                "type": "object",
                "required": ["poi_id"],
                "properties": {
                    "poi_id": {"type": "string"}
                }
            }),
        }
    }

    async fn call(&self, args: Self::Args) -> Result<Self::Output, Self::Error> {
        let place = self
            .map_provider
            .poi_detail(&args.poi_id)
            .await
            .map_err(|e| AiToolError(e.to_string()))?;

        serde_json::to_string(&place).map_err(|e| AiToolError(e.to_string()))
    }
}

pub struct GeocodeTool {
    pub map_provider: Arc<dyn MapProvider>,
}

#[derive(Debug, Deserialize)]
pub struct GeocodeArgs {
    pub address: String,
}

impl Tool for GeocodeTool {
    const NAME: &'static str = "geocode";

    type Error = AiToolError;
    type Args = GeocodeArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "Convert an address or place text into map coordinates.".to_string(),
            parameters: serde_json::json!({
                "type": "object",
                "required": ["address"],
                "properties": {
                    "address": {"type": "string"}
                }
            }),
        }
    }

    async fn call(&self, args: Self::Args) -> Result<Self::Output, Self::Error> {
        let results = self
            .map_provider
            .geocode(&args.address)
            .await
            .map_err(|e| AiToolError(e.to_string()))?;

        serde_json::to_string(&results).map_err(|e| AiToolError(e.to_string()))
    }
}

pub struct ReverseGeocodeTool {
    pub map_provider: Arc<dyn MapProvider>,
}

#[derive(Debug, Deserialize)]
pub struct ReverseGeocodeArgs {
    pub longitude: f64,
    pub latitude: f64,
}

impl Tool for ReverseGeocodeTool {
    const NAME: &'static str = "reverse_geocode";

    type Error = AiToolError;
    type Args = ReverseGeocodeArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "Convert coordinates into a readable address, city, district, and street."
                .to_string(),
            parameters: serde_json::json!({
                "type": "object",
                "required": ["longitude", "latitude"],
                "properties": {
                    "longitude": {"type": "number"},
                    "latitude": {"type": "number"}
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

        let result = self
            .map_provider
            .reverse_geocode(args.longitude, args.latitude)
            .await
            .map_err(|e| AiToolError(e.to_string()))?;

        serde_json::to_string(&result).map_err(|e| AiToolError(e.to_string()))
    }
}

// ── WeatherTool ───────────────────────────────────────────────────────

pub struct GetWeatherTool {
    pub weather_provider: Arc<dyn WeatherProvider>,
}

#[derive(Debug, Deserialize)]
pub struct GetWeatherArgs {
    pub longitude: f64,
    pub latitude: f64,
}

impl Tool for GetWeatherTool {
    const NAME: &'static str = "get_weather";

    type Error = AiToolError;
    type Args = GetWeatherArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "Get weather for a coordinate. If the user gives a city or place name, use geocode first to obtain coordinates.".to_string(),
            parameters: serde_json::json!({
                "type": "object",
                "required": ["longitude", "latitude"],
                "properties": {
                    "longitude": {"type": "number"},
                    "latitude": {"type": "number"}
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

        let weather = self
            .weather_provider
            .get_weather(args.latitude, args.longitude)
            .await
            .map_err(|e| AiToolError(e.to_string()))?;

        serde_json::to_string(&weather).map_err(|e| AiToolError(e.to_string()))
    }
}

// ── WebSearchTool ─────────────────────────────────────────────────────

pub struct WebSearchTool {
    pub search_provider: Arc<dyn WebSearchProvider>,
}

#[derive(Debug, Deserialize)]
pub struct WebSearchArgs {
    pub query: String,
    pub max_results: Option<u32>,
}

impl Tool for WebSearchTool {
    // NOTE: must NOT be "web_search" — that name collides with the OpenAI
    // Responses API built-in server-side web search tool. When the LLM gateway
    // sees a function tool named "web_search" it runs its own built-in search
    // (emitting a `web_search_call` output item that rig drops as Unknown),
    // so our Bailian/Tavily provider never executes. Any non-colliding name works.
    const NAME: &'static str = "search_web";

    type Error = AiToolError;
    type Args = WebSearchArgs;
    type Output = String;

    async fn definition(&self, _prompt: String) -> ToolDefinition {
        ToolDefinition {
            name: Self::NAME.to_string(),
            description: "Search the web for current information. Use this to find restaurant reviews, hotel prices, transportation schedules, travel guides, opening hours, ticket prices, or any other real-time information not available through map search. Returns search results with titles, URLs, and content snippets.".to_string(),
            parameters: serde_json::json!({
                "type": "object",
                "required": ["query"],
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "The search query. Be specific and include location names when relevant."
                    },
                    "max_results": {
                        "type": "integer",
                        "description": "Maximum number of results to return (default: 5, max: 20)."
                    }
                }
            }),
        }
    }

    async fn call(&self, args: Self::Args) -> Result<Self::Output, Self::Error> {
        if args.query.trim().is_empty() {
            return Err(AiToolError("query cannot be empty".to_string()));
        }

        let max_results = args.max_results.unwrap_or(5).min(20);

        let results = self
            .search_provider
            .search(&args.query, max_results)
            .await
            .map_err(|e| AiToolError(e.to_string()))?;

        serde_json::to_string(&results).map_err(|e| AiToolError(e.to_string()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use async_trait::async_trait;
    use domain::{
        error::DomainError,
        map::{GeocodeResult, PlaceResult, PoiDetail, ReverseGeocodeResult},
        plan_route::{RouteCalculationResult, RouteMode},
    };
    use std::sync::{Arc, Mutex};

    struct SearchPlacesMapProvider;

    #[async_trait]
    impl MapProvider for SearchPlacesMapProvider {
        async fn search_places(
            &self,
            _keyword: &str,
            _city: &str,
        ) -> Result<Vec<PlaceResult>, DomainError> {
            Ok(vec![PlaceResult {
                name: "西湖".into(),
                address: "杭州市西湖区".into(),
                poi_id: "B0POI1".into(),
                longitude: 120.14,
                latitude: 30.25,
                city: "杭州".into(),
                type_name: "风景名胜".into(),
            }])
        }

        async fn poi_detail(&self, _poi_id: &str) -> Result<PoiDetail, DomainError> {
            unreachable!("not used by this test")
        }

        async fn geocode(&self, _address: &str) -> Result<Vec<GeocodeResult>, DomainError> {
            unreachable!("not used by this test")
        }

        async fn reverse_geocode(
            &self,
            _longitude: f64,
            _latitude: f64,
        ) -> Result<ReverseGeocodeResult, DomainError> {
            unreachable!("not used by this test")
        }

        async fn calculate_route(
            &self,
            _origin: (f64, f64),
            _destination: (f64, f64),
            _waypoints: &[(f64, f64)],
            _mode: RouteMode,
        ) -> Result<RouteCalculationResult, DomainError> {
            unreachable!("not used by this test")
        }
    }

    fn tool_context() -> ToolContext {
        use crate::tool_kernel::context::{Principal, ToolAudience, ToolPermissions};

        ToolContext {
            principal: Principal::User(Uuid::new_v4()),
            bound_plan_id: None,
            conversation_id: None,
            action_id: Uuid::new_v4(),
            audience: ToolAudience::InternalAgent,
            permissions: ToolPermissions::internal(),
        }
    }

    #[tokio::test]
    async fn search_places_records_exactly_one_trace_after_typed_success() {
        let effects = crate::context::effects::new_trace_sink();
        let tool = SearchPlacesTool {
            kernel: Arc::new(ToolKernel::new(Arc::new(SearchPlacesMapProvider))),
            context: tool_context(),
            effects: effects.clone(),
        };

        let output = tool
            .call(SearchPlacesArgs {
                keyword: "西湖".into(),
                city: "杭州".into(),
            })
            .await
            .expect("search succeeds");

        assert!(output.contains("B0POI1"));
        let traces = effects.lock().expect("trace sink");
        assert_eq!(traces.len(), 1);
        assert_eq!(traces[0].tool, "search_places");
        assert!(traces[0].line.contains("西湖") && traces[0].line.contains("B0POI1"));
    }

    fn move_test_point(id: Uuid, day: i32, order: i32, revision: i32) -> PlanPoint {
        PlanPoint {
            id,
            plan_id: Uuid::nil(),
            day_index: day,
            sort_order: order,
            name: "西湖".into(),
            address: None,
            amap_poi_id: Some("B0POI1".into()),
            city: Some("杭州".into()),
            point_type: None,
            longitude: Decimal::ZERO,
            latitude: Decimal::ZERO,
            stay_minutes: None,
            tags: vec![],
            photos: vec![],
            note: None,
            resource_version: revision,
            created_by: Uuid::nil(),
            created_at: chrono::Utc::now(),
            updated_at: chrono::Utc::now(),
            deleted_at: None,
        }
    }

    #[test]
    fn move_trace_uses_reordered_target_when_day_move_is_absent() {
        let target_id = Uuid::from_u128(21);
        let final_target = move_test_point(target_id, 1, 3, 8);
        let other = move_test_point(Uuid::from_u128(22), 1, 1, 4);

        let trace = trace_for_move(target_id, None, &[other, final_target])
            .expect("reorder-only success records target");

        assert_eq!(trace.point_id, Some(target_id));
        assert_eq!(trace.plan_rev, Some(8));
        assert!(trace.line.contains("day1 #3"));
    }

    #[test]
    fn move_trace_prefers_one_final_reordered_point_for_combined_move() {
        let target_id = Uuid::from_u128(23);
        let day_move_result = move_test_point(target_id, 2, 1, 7);
        let final_target = move_test_point(target_id, 2, 4, 9);

        let traces: Vec<_> = trace_for_move(target_id, Some(&day_move_result), &[final_target])
            .into_iter()
            .collect();

        assert_eq!(traces.len(), 1);
        assert_eq!(traces[0].plan_rev, Some(9));
        assert!(traces[0].line.contains("day2 #4"));
        assert!(!traces[0].line.contains("day2 #1"));
    }

    #[test]
    fn reorder_only_requires_target_in_ordered_point_ids() {
        let target_id = Uuid::from_u128(24);
        let other_id = Uuid::from_u128(25);

        let error = validate_reorder_target(target_id, None, Some(&[other_id]))
            .expect_err("reorder-only call must identify the target in its order list");

        assert!(error.0.contains("point_id"));
        assert!(error.0.contains("ordered_point_ids"));
    }

    #[test]
    fn combined_move_allows_reorder_list_without_day_moved_target() {
        let target_id = Uuid::from_u128(26);
        let other_id = Uuid::from_u128(27);

        validate_reorder_target(target_id, Some(2), Some(&[other_id]))
            .expect("day move already establishes the moved target");
    }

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
                point_type: Some("scenic".to_string()),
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

    #[tokio::test]
    async fn preview_plan_options_allows_a_single_full_itinerary() {
        // A generated full itinerary is a single draft: the model must be able
        // to preview it as one option (then the user adopts → batch save).
        let def = PreviewPlanOptionsTool.definition(String::new()).await;
        assert_eq!(
            def.parameters["properties"]["options"]["minItems"].as_u64(),
            Some(1),
            "a single complete itinerary must be previewable"
        );
        assert!(
            def.description.contains("single") || def.description.contains("one"),
            "description should permit one complete itinerary draft"
        );
    }
}
