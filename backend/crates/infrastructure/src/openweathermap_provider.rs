use crate::weather_support::{WeatherCache, day_label, http_client};
use application::ports::WeatherProvider;
use async_trait::async_trait;
use domain::error::DomainError;
use domain::weather::{CurrentWeather, DayForecast, WeatherData};
use serde::Deserialize;

pub struct OpenWeatherMapProvider {
    client: reqwest::Client,
    api_key: String,
    cache: WeatherCache,
}

impl OpenWeatherMapProvider {
    pub fn new(api_key: String) -> Self {
        Self {
            client: http_client(),
            api_key,
            cache: WeatherCache::new(),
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
    #[allow(dead_code)]
    dt: i64,
    dt_txt: String,
    main: OwmMain,
    weather: Vec<OwmWeather>,
    pop: Option<f64>,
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
        .map(|(i, (date, high, low, cond, icon, pop))| {
            let day_name = day_label(i, &date);
            DayForecast {
                date,
                day_name,
                temp_high: (high * 10.0).round() / 10.0,
                temp_low: (low * 10.0).round() / 10.0,
                condition: cond,
                icon,
                precipitation: (pop * 100.0).round() as u32,
            }
        })
        .collect()
}

#[async_trait]
impl WeatherProvider for OpenWeatherMapProvider {
    async fn get_weather(&self, lat: f64, lng: f64) -> Result<WeatherData, DomainError> {
        if let Some(cached) = self.cache.get(lat, lng) {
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
            .error_for_status()
            .map_err(|e| DomainError::Internal(format!("weather returned error status: {e}")))?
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
            .error_for_status()
            .map_err(|e| DomainError::Internal(format!("forecast returned error status: {e}")))?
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

        self.cache.set(lat, lng, &data);

        Ok(data)
    }
}
