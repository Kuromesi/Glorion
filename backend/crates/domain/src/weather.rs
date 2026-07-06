use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WeatherData {
    pub current: CurrentWeather,
    pub forecast: Vec<DayForecast>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CurrentWeather {
    pub temp: f64,
    pub feels_like: f64,
    pub humidity: u32,
    pub wind_speed: f64,
    pub condition: String,
    pub icon: String,
    pub uv_index: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DayForecast {
    pub date: String,
    pub day_name: String,
    pub temp_high: f64,
    pub temp_low: f64,
    pub condition: String,
    pub icon: String,
    pub precipitation: u32,
}
