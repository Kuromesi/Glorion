use application::ports::WeatherProvider;
use async_trait::async_trait;
use domain::error::DomainError;
use domain::weather::{CurrentWeather, DayForecast, WeatherData};
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::RwLock;
use std::time::Instant;

const CACHE_TTL_SECS: u64 = 1800;

fn cache_key(lat: f64, lng: f64) -> (i32, i32) {
    ((lat * 100.0).round() as i32, (lng * 100.0).round() as i32)
}

pub struct OpenMeteoProvider {
    client: reqwest::Client,
    cache: RwLock<HashMap<(i32, i32), (Instant, WeatherData)>>,
}

impl OpenMeteoProvider {
    pub fn new() -> Self {
        Self {
            client: reqwest::Client::new(),
            cache: RwLock::new(HashMap::new()),
        }
    }

    fn get_cached(&self, lat: f64, lng: f64) -> Option<WeatherData> {
        let key = cache_key(lat, lng);
        let cache = self.cache.read().ok()?;
        let (ts, data) = cache.get(&key)?;
        if ts.elapsed().as_secs() < CACHE_TTL_SECS {
            Some(data.clone())
        } else {
            None
        }
    }

    fn set_cached(&self, lat: f64, lng: f64, data: &WeatherData) {
        let key = cache_key(lat, lng);
        if let Ok(mut cache) = self.cache.write() {
            cache.insert(key, (Instant::now(), data.clone()));
        }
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

fn day_name_from_offset(offset: usize) -> String {
    let names = ["今天", "明天", "后天"];
    let weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

    if offset < names.len() {
        return names[offset].to_string();
    }

    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let target_day = now / 86400 + offset as u64;
    let weekday_idx = ((target_day + 4) % 7) as usize;
    weekdays[weekday_idx].to_string()
}

#[async_trait]
impl WeatherProvider for OpenMeteoProvider {
    async fn get_weather(&self, lat: f64, lng: f64) -> Result<WeatherData, DomainError> {
        if let Some(cached) = self.get_cached(lat, lng) {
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
                    day_name: day_name_from_offset(i),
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

        self.set_cached(lat, lng, &data);
        Ok(data)
    }
}
