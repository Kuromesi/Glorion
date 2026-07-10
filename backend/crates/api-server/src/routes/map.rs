use crate::error::ApiError;
use crate::extractors::AuthUser;
use crate::response::ApiResponse;
use application::ports::MapProvider;
use axum::extract::{Path, Query, State};
use domain::error::DomainError;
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

fn validate_reverse_geocode_coordinates(longitude: f64, latitude: f64) -> Result<(), ApiError> {
    if !longitude.is_finite() || !latitude.is_finite() {
        return Err(DomainError::Validation("coordinates must be finite".into()).into());
    }
    if !(-180.0..=180.0).contains(&longitude) {
        return Err(
            DomainError::Validation("longitude must be between -180 and 180".into()).into(),
        );
    }
    if !(-90.0..=90.0).contains(&latitude) {
        return Err(DomainError::Validation("latitude must be between -90 and 90".into()).into());
    }
    Ok(())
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
    validate_reverse_geocode_coordinates(q.longitude, q.latitude)?;
    let result = map.reverse_geocode(q.longitude, q.latitude).await?;
    Ok(ApiResponse(result))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reverse_geocode_rejects_non_finite_coordinates() {
        for (longitude, latitude) in [
            (f64::NAN, 39.9),
            (116.4, f64::NAN),
            (f64::INFINITY, 39.9),
            (116.4, f64::NEG_INFINITY),
        ] {
            assert!(matches!(
                validate_reverse_geocode_coordinates(longitude, latitude),
                Err(ApiError(DomainError::Validation(_)))
            ));
        }
    }

    #[test]
    fn reverse_geocode_rejects_out_of_range_coordinates() {
        for (longitude, latitude) in [
            (-180.000_001, 0.0),
            (180.000_001, 0.0),
            (0.0, -90.000_001),
            (0.0, 90.000_001),
        ] {
            assert!(matches!(
                validate_reverse_geocode_coordinates(longitude, latitude),
                Err(ApiError(DomainError::Validation(_)))
            ));
        }
    }

    #[test]
    fn reverse_geocode_accepts_coordinate_boundaries() {
        for (longitude, latitude) in [(-180.0, -90.0), (180.0, 90.0), (116.397_428, 39.909_23)] {
            assert!(validate_reverse_geocode_coordinates(longitude, latitude).is_ok());
        }
    }
}
