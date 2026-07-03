use crate::error::ApiError;
use crate::extractors::AuthUser;
use crate::response::ApiResponse;
use application::ports::MapProvider;
use axum::extract::{Path, Query, State};
use serde::Deserialize;
use std::sync::Arc;

#[derive(Deserialize)]
pub struct SearchQuery {
    pub keyword: String,
    #[serde(default = "default_city")]
    pub city: String,
}

fn default_city() -> String {
    String::new()
}

#[derive(Deserialize)]
pub struct GeocodeQuery {
    pub address: String,
}

#[derive(Deserialize)]
pub struct ReverseGeocodeQuery {
    pub longitude: f64,
    pub latitude: f64,
}

pub async fn search_places(
    State(map): State<Arc<dyn MapProvider>>,
    _auth: AuthUser,
    Query(q): Query<SearchQuery>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let results = map.search_places(&q.keyword, &q.city).await?;
    Ok(ApiResponse(results))
}

pub async fn poi_detail(
    State(map): State<Arc<dyn MapProvider>>,
    _auth: AuthUser,
    Path(poi_id): Path<String>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let result = map.poi_detail(&poi_id).await?;
    Ok(ApiResponse(result))
}

pub async fn geocode(
    State(map): State<Arc<dyn MapProvider>>,
    _auth: AuthUser,
    Query(q): Query<GeocodeQuery>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let results = map.geocode(&q.address).await?;
    Ok(ApiResponse(results))
}

pub async fn reverse_geocode(
    State(map): State<Arc<dyn MapProvider>>,
    _auth: AuthUser,
    Query(q): Query<ReverseGeocodeQuery>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let result = map.reverse_geocode(q.longitude, q.latitude).await?;
    Ok(ApiResponse(result))
}
