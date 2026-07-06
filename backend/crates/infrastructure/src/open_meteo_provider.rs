use crate::weather_support::{WeatherCache, day_label, http_client};
use application::ports::WeatherProvider;
use async_trait::async_trait;
use domain::error::DomainError;
use domain::weather::{CurrentWeather, DayForecast, WeatherData};
use serde::Deserialize;

pub struct OpenMeteoProvider {
    client: reqwest::Client,
    cache: WeatherCache,
}

impl OpenMeteoProvider {
    pub fn new() -> Self {
        Self {
            client: http_client(),
            cache: WeatherCache::new(),
        }
    }
}

impl Default for OpenMeteoProvider {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Deserialize)]
struct OmResponse {
    current: OmCurrent,
    daily: OmDaily,
}

#[derive(Deserialize)]
struct OmCurrent {
    temperature_2m: f64,
    relative_humidity_2m: i32,
    apparent_temperature: f64,
    weather_code: i32,
    wind_speed_10m: f64,
    uv_index: f64,
}

#[derive(Deserialize)]
struct OmDaily {
    time: Vec<String>,
    weather_code: Vec<i32>,
    temperature_2m_max: Vec<f64>,
    temperature_2m_min: Vec<f64>,
    precipitation_probability_max: Vec<i32>,
}

fn wmo_to_icon(code: i32) -> &'static str {
    match code {
        0 => "01d",
        1 => "02d",
        2 => "03d",
        3 => "04d",
        45 | 48 => "50d",
        51 | 53 | 55 | 56 | 57 => "09d",
        61 | 63 | 65 | 66 | 67 => "10d",
        71 | 73 | 75 | 77 | 85 | 86 => "13d",
        80 | 81 | 82 => "09d",
        95 | 96 | 99 => "11d",
        _ => "02d",
    }
}

fn wmo_to_condition(code: i32) -> &'static str {
    match code {
        0 => "晴",
        1 => "晴间多云",
        2 => "多云",
        3 => "阴",
        45 | 48 => "雾",
        51 | 53 | 55 => "毛毛雨",
        56 | 57 => "冻毛毛雨",
        61 => "小雨",
        63 => "中雨",
        65 => "大雨",
        66 | 67 => "冻雨",
        71 => "小雪",
        73 => "中雪",
        75 => "大雪",
        77 => "雪粒",
        80 | 81 | 82 => "阵雨",
        85 | 86 => "阵雪",
        95 => "雷暴",
        96 | 99 => "雷暴伴冰雹",
        _ => "未知",
    }
}

#[async_trait]
impl WeatherProvider for OpenMeteoProvider {
    async fn get_weather(&self, lat: f64, lng: f64) -> Result<WeatherData, DomainError> {
        if let Some(cached) = self.cache.get(lat, lng) {
            return Ok(cached);
        }

        let resp = self
            .client
            .get("https://api.open-meteo.com/v1/forecast")
            .query(&[
                ("latitude", lat.to_string()),
                ("longitude", lng.to_string()),
                ("current", "temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,uv_index".into()),
                ("daily", "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max".into()),
                ("timezone", "auto".into()),
                ("forecast_days", "7".into()),
            ])
            .send()
            .await
            .map_err(|e| DomainError::Internal(format!("open-meteo request failed: {e}")))?
            .error_for_status()
            .map_err(|e| DomainError::Internal(format!("open-meteo returned error status: {e}")))?
            .json::<OmResponse>()
            .await
            .map_err(|e| DomainError::Internal(format!("open-meteo parse failed: {e}")))?;

        let cur = &resp.current;

        let forecast: Vec<DayForecast> = resp
            .daily
            .time
            .iter()
            .enumerate()
            .map(|(i, date)| {
                let code = resp.daily.weather_code.get(i).copied().unwrap_or(0);
                DayForecast {
                    date: date.clone(),
                    day_name: day_label(i, date),
                    temp_high: (resp.daily.temperature_2m_max.get(i).copied().unwrap_or(0.0)
                        * 10.0)
                        .round()
                        / 10.0,
                    temp_low: (resp.daily.temperature_2m_min.get(i).copied().unwrap_or(0.0) * 10.0)
                        .round()
                        / 10.0,
                    condition: wmo_to_condition(code).into(),
                    icon: wmo_to_icon(code).into(),
                    precipitation: resp
                        .daily
                        .precipitation_probability_max
                        .get(i)
                        .copied()
                        .unwrap_or(0) as u32,
                }
            })
            .collect();

        let data = WeatherData {
            current: CurrentWeather {
                temp: (cur.temperature_2m * 10.0).round() / 10.0,
                feels_like: (cur.apparent_temperature * 10.0).round() / 10.0,
                humidity: cur.relative_humidity_2m as u32,
                wind_speed: (cur.wind_speed_10m * 10.0).round() / 10.0,
                condition: wmo_to_condition(cur.weather_code).into(),
                icon: wmo_to_icon(cur.weather_code).into(),
                uv_index: (cur.uv_index * 10.0).round() / 10.0,
            },
            forecast,
        };

        self.cache.set(lat, lng, &data);
        Ok(data)
    }
}
