use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlaceResult {
    pub name: String,
    pub address: String,
    pub poi_id: String,
    pub longitude: f64,
    pub latitude: f64,
    pub city: String,
    pub type_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PoiDetail {
    pub name: String,
    pub address: String,
    pub poi_id: String,
    pub longitude: f64,
    pub latitude: f64,
    pub city: String,
    pub type_name: String,
    pub tel: Option<String>,
    pub rating: Option<f64>,
    pub cost: Option<f64>,
    pub open_time: Option<String>,
    pub photos: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GeocodeResult {
    pub formatted_address: String,
    pub longitude: f64,
    pub latitude: f64,
    pub city: String,
    pub district: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReverseGeocodeResult {
    pub formatted_address: String,
    pub city: String,
    pub district: String,
    pub street: String,
}
