use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use validator::Validate;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlanPoint {
    pub id: Uuid,
    pub plan_id: Uuid,
    pub day_index: i32,
    pub sort_order: i32,
    pub name: String,
    pub address: Option<String>,
    pub amap_poi_id: Option<String>,
    pub city: Option<String>,
    pub point_type: Option<String>,
    pub longitude: Decimal,
    pub latitude: Decimal,
    pub stay_minutes: Option<i32>,
    pub tags: Vec<String>,
    pub photos: Vec<String>,
    pub note: Option<String>,
    pub resource_version: i32,
    pub created_by: Uuid,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub deleted_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Validate, Deserialize)]
pub struct CreatePointRequest {
    pub day_index: i32,
    #[validate(length(min = 1, max = 200))]
    pub name: String,
    pub address: Option<String>,
    pub amap_poi_id: Option<String>,
    pub city: Option<String>,
    pub point_type: Option<String>,
    pub longitude: Decimal,
    pub latitude: Decimal,
    pub stay_minutes: Option<i32>,
    pub tags: Option<Vec<String>>,
    pub note: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct BatchCreatePointsRequest {
    pub points: Vec<CreatePointRequest>,
}

#[derive(Debug, Serialize)]
pub struct BatchCreatePointsResult {
    pub created: Vec<PlanPoint>,
    pub skipped_duplicates: usize,
}

#[derive(Debug, Validate, Deserialize)]
pub struct UpdatePointRequest {
    #[validate(length(min = 1, max = 200))]
    pub name: Option<String>,
    pub address: Option<String>,
    pub amap_poi_id: Option<String>,
    pub city: Option<String>,
    pub point_type: Option<String>,
    pub longitude: Option<Decimal>,
    pub latitude: Option<Decimal>,
    #[validate(range(min = 1))]
    pub stay_minutes: Option<i32>,
    pub tags: Option<Vec<String>>,
    #[validate(range(min = 1))]
    pub day_index: Option<i32>,
    #[validate(length(max = 2000))]
    pub note: Option<String>,
    pub photos: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
pub struct ReorderPointsRequest {
    pub ordered_point_ids: Vec<Uuid>,
}
