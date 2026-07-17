use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RouteMode {
    Walking,
    Driving,
    Transit,
    Bicycling,
}

impl RouteMode {
    pub fn as_str(&self) -> &'static str {
        match self {
            RouteMode::Walking => "walking",
            RouteMode::Driving => "driving",
            RouteMode::Transit => "transit",
            RouteMode::Bicycling => "bicycling",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "walking" => Some(RouteMode::Walking),
            "driving" => Some(RouteMode::Driving),
            "transit" => Some(RouteMode::Transit),
            "bicycling" => Some(RouteMode::Bicycling),
            _ => None,
        }
    }

    pub fn amap_api_path(&self) -> &'static str {
        match self {
            RouteMode::Walking => "walking",
            RouteMode::Driving => "driving",
            RouteMode::Transit => "transit/integrated",
            RouteMode::Bicycling => "bicycling",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlanRoute {
    pub id: Uuid,
    pub plan_id: Uuid,
    pub day_index: i32,
    pub mode: RouteMode,
    pub provider: String,
    pub distance_meters: i32,
    pub duration_seconds: i32,
    pub polyline: serde_json::Value,
    pub steps: serde_json::Value,
    pub raw_snapshot: serde_json::Value,
    pub created_at: DateTime<Utc>,
    pub deleted_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Deserialize)]
pub struct CalculateRouteRequest {
    pub day_index: i32,
    pub mode: RouteMode,
}

#[derive(Debug, Deserialize)]
pub struct CalculateSegmentRequest {
    pub from_point_id: Uuid,
    pub to_point_id: Uuid,
    pub mode: RouteMode,
}

#[derive(Debug, Clone, Serialize)]
pub struct RouteCalculationResult {
    pub distance_meters: i32,
    pub duration_seconds: i32,
    pub polyline: Vec<[f64; 2]>,
    pub steps: Vec<RouteStep>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RouteStep {
    pub instruction: String,
    pub distance_meters: i32,
    pub duration_seconds: i32,
}
