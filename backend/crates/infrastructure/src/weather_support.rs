use std::collections::HashMap;
use std::sync::RwLock;
use std::time::{Duration, Instant};

use chrono::{Datelike, NaiveDate};

use domain::weather::WeatherData;

pub use crate::http_client;

pub const CACHE_TTL: Duration = Duration::from_secs(1800);

/// A small TTL cache keyed by rounded coordinates, shared by the weather providers.
/// Expired entries are purged on write so memory stays bounded to live keys.
pub struct WeatherCache {
    inner: RwLock<HashMap<(i32, i32), (Instant, WeatherData)>>,
}

impl WeatherCache {
    pub fn new() -> Self {
        Self {
            inner: RwLock::new(HashMap::new()),
        }
    }

    fn key(lat: f64, lng: f64) -> (i32, i32) {
        ((lat * 100.0).round() as i32, (lng * 100.0).round() as i32)
    }

    pub fn get(&self, lat: f64, lng: f64) -> Option<WeatherData> {
        let cache = self.inner.read().ok()?;
        let (ts, data) = cache.get(&Self::key(lat, lng))?;
        (ts.elapsed() < CACHE_TTL).then(|| data.clone())
    }

    pub fn set(&self, lat: f64, lng: f64, data: &WeatherData) {
        if let Ok(mut cache) = self.inner.write() {
            cache.retain(|_, (ts, _)| ts.elapsed() < CACHE_TTL);
            cache.insert(Self::key(lat, lng), (Instant::now(), data.clone()));
        }
    }
}

impl Default for WeatherCache {
    fn default() -> Self {
        Self::new()
    }
}

/// Human day label for a forecast entry. The first three days are 今天/明天/后天;
/// beyond that the weekday is derived from the forecast's own date string (which the
/// upstream API returns in the location's timezone), so labels never drift with the
/// server's UTC clock.
pub fn day_label(offset: usize, date: &str) -> String {
    const NAMES: [&str; 3] = ["今天", "明天", "后天"];
    if let Some(name) = NAMES.get(offset) {
        return name.to_string();
    }
    const WEEKDAYS: [&str; 7] = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
    NaiveDate::parse_from_str(date.trim(), "%Y-%m-%d")
        .ok()
        .map(|d| WEEKDAYS[d.weekday().num_days_from_monday() as usize].to_string())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::day_label;

    #[test]
    fn near_days_use_relative_names() {
        assert_eq!(day_label(0, "2026-07-05"), "今天");
        assert_eq!(day_label(1, "2026-07-06"), "明天");
        assert_eq!(day_label(2, "2026-07-07"), "后天");
    }

    #[test]
    fn far_days_use_weekday_from_date() {
        // 2026-07-10 is a Friday.
        assert_eq!(day_label(5, "2026-07-10"), "周五");
    }

    #[test]
    fn unparseable_date_is_empty() {
        assert_eq!(day_label(5, "not-a-date"), "");
    }
}
