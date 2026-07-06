use application::ports::WeatherProvider;
use axum::{
    extract::{Query, State},
    response::IntoResponse,
};
use serde::Deserialize;
use std::sync::Arc;

use crate::{error::ApiError, extractors::AuthUser, response::ApiResponse};

#[derive(Deserialize)]
pub struct WeatherQuery {
    pub lat: f64,
    pub lng: f64,
}

pub async fn get_weather(
    State(provider): State<Arc<dyn WeatherProvider>>,
    _auth: AuthUser,
    Query(q): Query<WeatherQuery>,
) -> Result<impl IntoResponse, ApiError> {
    let data = provider.get_weather(q.lat, q.lng).await?;
    Ok(ApiResponse(data))
}
