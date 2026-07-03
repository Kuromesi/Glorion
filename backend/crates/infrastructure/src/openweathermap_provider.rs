use application::ports::WeatherProvider;
use async_trait::async_trait;
use domain::error::DomainError;
use domain::weather::{CurrentWeather, DayForecast, WeatherData};
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::RwLock;
use std::time::Instant;

const CACHE_TTL_SECS: u64 = 1800; // 30 minutes

fn cache_key(lat: f64, lng: f64) -> (i32, i32) {
    ((lat * 100.0).round() as i32, (lng * 100.0).round() as i32)
}

pub struct OpenWeatherMapProvider {
    client: reqwest::Client,
    api_key: String,
    cache: RwLock<HashMap<(i32, i32), (Instant, WeatherData)>>,
}

impl OpenWeatherMapProvider {
    pub fn new(api_key: String) -> Self {
        Self {
            client: reqwest::Client::new(),
            api_key,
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

// OWM Current Weather response
#[derive(Deserialize)]
struct OwmCurrentResponse {
    main: OwmMain,
    weather: Vec<OwmWeather>,
    wind: Option<OwmWind>,
}

#[derive(Deserialize)]
struct OwmMain {
    temp: f64,
    feels_like: f64,
    humidity: u32,
}

#[derive(Deserialize)]
struct OwmWeather {
    description: String,
    icon: String,
}

#[derive(Deserialize)]
struct OwmWind {
    speed: Option<f64>,
}

// OWM 5-day forecast response
#[derive(Deserialize)]
struct OwmForecastResponse {
    list: Vec<OwmForecastItem>,
}

#[derive(Deserialize)]
struct OwmForecastItem {
    dt: i64,
    dt_txt: String,
    main: OwmMain,
    weather: Vec<OwmWeather>,
    pop: Option<f64>,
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
    // Jan 1 1970 was Thursday (index 4)
    let weekday_idx = ((target_day + 4) % 7) as usize;
    weekdays[weekday_idx].to_string()
}

fn aggregate_daily_forecasts(items: &[OwmForecastItem]) -> Vec<DayForecast> {
    let mut daily: Vec<(String, f64, f64, String, String, f64)> = Vec::new();
    let mut current_date = String::new();

    for item in items {
        let date = item.dt_txt.split(' ').next().unwrap_or("").to_string();
        if date != current_date {
            current_date = date.clone();
            let weather = item.weather.first();
            daily.push((
                date,
                item.main.temp,
                item.main.temp,
                weather.map(|w| w.description.clone()).unwrap_or_default(),
                weather.map(|w| w.icon.clone()).unwrap_or_default(),
                item.pop.unwrap_or(0.0),
            ));
        } else if let Some(last) = daily.last_mut() {
            if item.main.temp > last.1 {
                last.1 = item.main.temp;
            }
            if item.main.temp < last.2 {
                last.2 = item.main.temp;
            }
            if item.pop.unwrap_or(0.0) > last.5 {
                last.5 = item.pop.unwrap_or(0.0);
                if let Some(w) = item.weather.first() {
                    last.3 = w.description.clone();
                    last.4 = w.icon.clone();
                }
            }
        }
    }

    daily
        .into_iter()
        .take(7)
        .enumerate()
        .map(|(i, (date, high, low, cond, icon, pop))| DayForecast {
            date,
            day_name: day_name_from_offset(i),
            temp_high: (high * 10.0).round() / 10.0,
            temp_low: (low * 10.0).round() / 10.0,
            condition: cond,
            icon,
            precipitation: (pop * 100.0).round() as u32,
        })
        .collect()
}

#[async_trait]
impl WeatherProvider for OpenWeatherMapProvider {
    async fn get_weather(&self, lat: f64, lng: f64) -> Result<WeatherData, DomainError> {
        if let Some(cached) = self.get_cached(lat, lng) {
            return Ok(cached);
        }

        if self.api_key.is_empty() {
            return Err(DomainError::Internal(
                "WEATHER_API_KEY not configured".into(),
            ));
        }

        let current_resp = self
            .client
            .get("https://api.openweathermap.org/data/2.5/weather")
            .query(&[
                ("lat", lat.to_string()),
                ("lon", lng.to_string()),
                ("appid", self.api_key.clone()),
                ("units", "metric".into()),
                ("lang", "zh_cn".into()),
            ])
            .send()
            .await
            .map_err(|e| DomainError::Internal(format!("weather request failed: {e}")))?
            .json::<OwmCurrentResponse>()
            .await
            .map_err(|e| DomainError::Internal(format!("weather parse failed: {e}")))?;

        let forecast_resp = self
            .client
            .get("https://api.openweathermap.org/data/2.5/forecast")
            .query(&[
                ("lat", lat.to_string()),
                ("lon", lng.to_string()),
                ("appid", self.api_key.clone()),
                ("units", "metric".into()),
                ("lang", "zh_cn".into()),
            ])
            .send()
            .await
            .map_err(|e| DomainError::Internal(format!("forecast request failed: {e}")))?
            .json::<OwmForecastResponse>()
            .await
            .map_err(|e| DomainError::Internal(format!("forecast parse failed: {e}")))?;

        let weather_info = current_resp.weather.first();

        let data = WeatherData {
            current: CurrentWeather {
                temp: (current_resp.main.temp * 10.0).round() / 10.0,
                feels_like: (current_resp.main.feels_like * 10.0).round() / 10.0,
                humidity: current_resp.main.humidity,
                wind_speed: current_resp
                    .wind
                    .as_ref()
                    .and_then(|w| w.speed)
                    .map(|s| (s * 3.6 * 10.0).round() / 10.0) // m/s → km/h
                    .unwrap_or(0.0),
                condition: weather_info
                    .map(|w| w.description.clone())
                    .unwrap_or_default(),
                icon: weather_info.map(|w| w.icon.clone()).unwrap_or_default(),
                uv_index: 0.0, // free tier doesn't include UV; can be added with One Call API
            },
            forecast: aggregate_daily_forecasts(&forecast_resp.list),
        };

        self.set_cached(lat, lng, &data);

        Ok(data)
    }
}
