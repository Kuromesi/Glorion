use application::ports::MapProvider;
use async_trait::async_trait;
use domain::error::DomainError;
use domain::map::{GeocodeResult, PlaceResult, PoiDetail, ReverseGeocodeResult};
use domain::plan_route::{RouteCalculationResult, RouteMode, RouteStep};
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

pub struct AMapProvider {
    client: reqwest::Client,
    api_key: String,
    /// Session cache of POI details, keyed by AMap poi_id. POI details are
    /// effectively static, so once fetched we never hit AMap again for the same
    /// id — this is what stops the editor's per-load burst of `PoiRatingTag`
    /// lookups from repeatedly tripping AMap's per-second QPS limit.
    poi_cache: Mutex<HashMap<String, PoiDetail>>,
}

/// Outcome of a single AMap POI-detail attempt, so the caller can decide whether
/// to back off and retry (transient QPS) or fail fast (not found / quota / other).
enum PoiFetchError {
    /// Throttled by AMap. `retryable` is true for per-second QPS limits (clear
    /// within ~1s) and false for daily/user quota (retrying only adds load).
    RateLimited {
        msg: String,
        retryable: bool,
    },
    NotFound(String),
    Other(String),
}

/// Per-second / concurrent QPS limits — transient, worth a short backoff retry.
fn is_amap_qps_limited(code: &str) -> bool {
    matches!(code, "10021" | "10019" | "10022" | "10029")
}

/// Any AMap throttle/quota rejection (per-second, per-minute, per-day, per-user).
/// These should surface as 429, not 500.
fn is_amap_rate_limited(code: &str, info: &str) -> bool {
    is_amap_qps_limited(code)
        || matches!(code, "10014" | "10020" | "10044" | "10045")
        || info.to_ascii_uppercase().contains("LIMIT")
}

impl AMapProvider {
    pub fn new(api_key: String) -> Self {
        Self {
            client: crate::http_client(),
            api_key,
            poi_cache: Mutex::new(HashMap::new()),
        }
    }

    /// One AMap POI-detail request + parse. Classifies failures so the caller can
    /// retry transient throttling and cache only real successes.
    async fn poi_detail_once(&self, poi_id: &str) -> Result<PoiDetail, PoiFetchError> {
        let resp = self
            .client
            .get("https://restapi.amap.com/v5/place/detail")
            .query(&[
                ("key", self.api_key.as_str()),
                ("id", poi_id),
                ("show_fields", "business,photos"),
            ])
            .send()
            .await
            .map_err(|e| PoiFetchError::Other(format!("amap request failed: {e}")))?
            .json::<AMapPoiDetailResponse>()
            .await
            .map_err(|e| PoiFetchError::Other(format!("amap parse failed: {e}")))?;

        if resp.status != "1" {
            let info = resp.info.as_deref().unwrap_or("unknown");
            let code = resp.infocode.as_deref().unwrap_or("?");
            let msg = format!("amap poi detail failed: infocode={code} info={info}");
            return Err(if is_amap_rate_limited(code, info) {
                PoiFetchError::RateLimited {
                    msg,
                    retryable: is_amap_qps_limited(code),
                }
            } else {
                PoiFetchError::Other(msg)
            });
        }

        let poi = resp
            .pois
            .and_then(|mut v| {
                if v.is_empty() {
                    None
                } else {
                    Some(v.remove(0))
                }
            })
            .ok_or_else(|| PoiFetchError::NotFound("poi not found".into()))?;

        let (lng, lat) =
            parse_location(&poi.location).map_err(|e| PoiFetchError::Other(e.to_string()))?;
        let business = poi.business.unwrap_or_default();
        let open_time =
            str_opt(&business.opentime_today).or_else(|| str_opt(&business.opentime_week));
        let photos = poi
            .photos
            .unwrap_or_default()
            .into_iter()
            .filter_map(|p| str_opt(&p.url))
            .collect();

        Ok(PoiDetail {
            name: json_value_to_string(&poi.name),
            address: json_value_to_string(&poi.address),
            poi_id: poi.id,
            longitude: lng,
            latitude: lat,
            city: json_value_to_string(&poi.cityname),
            type_name: json_value_to_string(&poi.type_name),
            tel: str_opt(&business.tel),
            rating: f64_opt(&business.rating),
            cost: f64_opt(&business.cost),
            open_time,
            photos,
        })
    }
}

// AMap API response structures (internal, for deserialization)
#[derive(Deserialize)]
struct AMapSearchResponse {
    status: String,
    #[serde(default)]
    info: Option<String>,
    #[serde(default)]
    infocode: Option<String>,
    pois: Option<Vec<AMapPoi>>,
}

#[derive(Deserialize)]
struct AMapPoiDetailResponse {
    status: String,
    #[serde(default)]
    info: Option<String>,
    #[serde(default)]
    infocode: Option<String>,
    pois: Option<Vec<AMapPoiDetail>>,
}

#[derive(Deserialize)]
struct AMapPoiDetail {
    name: serde_json::Value,
    address: serde_json::Value,
    id: String,
    location: String, // "lng,lat"
    cityname: serde_json::Value,
    #[serde(rename = "type")]
    type_name: serde_json::Value,
    #[serde(default)]
    business: Option<AMapBusiness>,
    #[serde(default)]
    photos: Option<Vec<AMapPhoto>>,
}

#[derive(Deserialize, Default)]
struct AMapBusiness {
    #[serde(default)]
    rating: String,
    #[serde(default)]
    cost: String,
    #[serde(default)]
    tel: String,
    #[serde(default)]
    opentime_today: String,
    #[serde(default)]
    opentime_week: String,
}

#[derive(Deserialize)]
struct AMapPhoto {
    #[serde(default)]
    url: String,
}

#[derive(Deserialize)]
struct AMapPoi {
    name: String,
    address: String,
    id: String,
    location: String, // "lng,lat"
    cityname: String,
    #[serde(rename = "type")]
    type_name: String,
}

#[derive(Deserialize)]
struct AMapGeocodeResponse {
    status: String,
    #[serde(default)]
    info: Option<String>,
    #[serde(default)]
    infocode: Option<String>,
    geocodes: Option<Vec<AMapGeocode>>,
}

#[derive(Deserialize)]
struct AMapGeocode {
    formatted_address: String,
    location: String,
    city: serde_json::Value,     // can be String or empty array
    district: serde_json::Value, // same
}

#[derive(Deserialize)]
struct AMapReverseGeocodeResponse {
    status: String,
    #[serde(default)]
    info: Option<String>,
    #[serde(default)]
    infocode: Option<String>,
    regeocode: Option<AMapRegeocode>,
}

#[derive(Deserialize)]
struct AMapRegeocode {
    formatted_address: String,
    #[serde(rename = "addressComponent")]
    address_component: AMapAddressComponent,
}

#[derive(Deserialize)]
struct AMapAddressComponent {
    #[serde(default)]
    city: serde_json::Value,
    #[serde(default)]
    district: serde_json::Value,
    #[serde(default)]
    streetname: serde_json::Value,
    #[serde(rename = "streetNumber", default)]
    street_number: serde_json::Value,
}

fn parse_location(location: &str) -> Result<(f64, f64), DomainError> {
    let parts: Vec<&str> = location.split(',').collect();
    if parts.len() != 2 {
        return Err(DomainError::Internal(format!(
            "invalid location format: {location}"
        )));
    }
    let lng = parts[0]
        .parse::<f64>()
        .map_err(|e| DomainError::Internal(e.to_string()))?;
    let lat = parts[1]
        .parse::<f64>()
        .map_err(|e| DomainError::Internal(e.to_string()))?;
    Ok((lng, lat))
}

fn json_value_to_string(v: &serde_json::Value) -> String {
    match v {
        serde_json::Value::String(s) => s.clone(),
        _ => String::new(),
    }
}

fn reverse_geocode_street(component: &AMapAddressComponent) -> String {
    let legacy_street = json_value_to_string(&component.streetname);
    if !legacy_street.is_empty() {
        return legacy_street;
    }

    component
        .street_number
        .get("street")
        .map(json_value_to_string)
        .unwrap_or_default()
}

fn reqwest_error_kind(error: &reqwest::Error) -> &'static str {
    if error.is_timeout() {
        "timeout"
    } else if error.is_connect() {
        "connect"
    } else if error.is_decode() {
        "decode"
    } else if error.is_request() {
        "request"
    } else if error.is_body() {
        "body"
    } else {
        "unknown"
    }
}

/// 空串 / 纯空白 归一为 None
fn str_opt(s: &str) -> Option<String> {
    let t = s.trim();
    if t.is_empty() {
        None
    } else {
        Some(t.to_string())
    }
}

/// 可解析为 f64 的非空串才返回 Some
fn f64_opt(s: &str) -> Option<f64> {
    s.trim().parse::<f64>().ok()
}

fn parse_polyline(encoded: &str) -> Vec<[f64; 2]> {
    encoded
        .split(';')
        .filter_map(|pair| {
            let parts: Vec<&str> = pair.split(',').collect();
            if parts.len() == 2 {
                let lng = parts[0].parse::<f64>().ok()?;
                let lat = parts[1].parse::<f64>().ok()?;
                Some([lng, lat])
            } else {
                None
            }
        })
        .collect()
}

// Walking/Driving v3 response
#[derive(Deserialize)]
struct AMapDirectionResponse {
    status: Option<String>,
    route: Option<AMapRoute>,
    // v4 bicycling fields
    errcode: Option<i32>,
    data: Option<AMapRoute>,
}

#[derive(Deserialize)]
struct AMapRoute {
    paths: Option<Vec<AMapPath>>,
    transits: Option<Vec<AMapTransit>>,
}

#[derive(Deserialize)]
struct AMapPath {
    distance: Option<serde_json::Value>,
    duration: Option<serde_json::Value>,
    steps: Option<Vec<AMapStep>>,
}

#[derive(Deserialize)]
struct AMapStep {
    instruction: Option<String>,
    distance: Option<serde_json::Value>,
    duration: Option<serde_json::Value>,
    polyline: Option<String>,
}

// Transit-specific
#[derive(Deserialize)]
struct AMapTransit {
    distance: Option<serde_json::Value>,
    duration: Option<serde_json::Value>,
    segments: Option<Vec<AMapTransitSegment>>,
}

#[derive(Deserialize)]
struct AMapTransitSegment {
    #[serde(default, deserialize_with = "opt_struct_or_empty")]
    walking: Option<AMapTransitWalking>,
    #[serde(default, deserialize_with = "opt_struct_or_empty")]
    bus: Option<AMapTransitBus>,
}

#[derive(Deserialize)]
struct AMapTransitWalking {
    #[allow(dead_code)]
    distance: Option<serde_json::Value>,
    #[allow(dead_code)]
    duration: Option<serde_json::Value>,
    steps: Option<Vec<AMapStep>>,
}

#[derive(Deserialize)]
struct AMapTransitBus {
    buslines: Option<Vec<AMapBusLine>>,
}

#[derive(Deserialize)]
struct AMapBusLine {
    name: Option<String>,
    distance: Option<serde_json::Value>,
    duration: Option<serde_json::Value>,
    polyline: Option<String>,
}

/// AMap 对缺失的嵌套字段返回空数组 `[]` 而非 null/对象。将 `[]` 与 null 归一为
/// None，否则按目标结构体反序列化。
fn opt_struct_or_empty<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: serde::de::DeserializeOwned,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    match value {
        serde_json::Value::Null => Ok(None),
        serde_json::Value::Array(a) if a.is_empty() => Ok(None),
        other => serde_json::from_value(other)
            .map(Some)
            .map_err(serde::de::Error::custom),
    }
}

fn json_to_f64(v: &serde_json::Value) -> f64 {
    match v {
        serde_json::Value::String(s) => s.parse::<f64>().unwrap_or(0.0),
        serde_json::Value::Number(n) => n.as_f64().unwrap_or(0.0),
        _ => 0.0,
    }
}

#[async_trait]
impl MapProvider for AMapProvider {
    async fn search_places(
        &self,
        keyword: &str,
        city: &str,
    ) -> Result<Vec<PlaceResult>, DomainError> {
        let resp = self
            .client
            .get("https://restapi.amap.com/v5/place/text")
            .query(&[
                ("key", self.api_key.as_str()),
                ("keywords", keyword),
                ("region", city),
                ("page_size", "20"),
            ])
            .send()
            .await
            .map_err(|e| DomainError::Internal(format!("amap request failed: {e}")))?
            .json::<AMapSearchResponse>()
            .await
            .map_err(|e| DomainError::Internal(format!("amap parse failed: {e}")))?;

        if resp.status != "1" {
            let info = resp.info.as_deref().unwrap_or("unknown");
            let code = resp.infocode.as_deref().unwrap_or("?");
            return Err(DomainError::Internal(format!(
                "amap search failed: infocode={code} info={info}"
            )));
        }

        let results = resp
            .pois
            .unwrap_or_default()
            .into_iter()
            .filter_map(|poi| {
                let (lng, lat) = parse_location(&poi.location).ok()?;
                Some(PlaceResult {
                    name: poi.name,
                    address: poi.address,
                    poi_id: poi.id,
                    longitude: lng,
                    latitude: lat,
                    city: poi.cityname,
                    type_name: poi.type_name,
                })
            })
            .collect();

        Ok(results)
    }

    async fn poi_detail(&self, poi_id: &str) -> Result<PoiDetail, DomainError> {
        // Serve from the session cache when possible so repeated views of the same
        // POI (e.g. re-rendering AI candidate cards) never re-hit AMap.
        if let Some(cached) = self
            .poi_cache
            .lock()
            .expect("poi_cache mutex poisoned")
            .get(poi_id)
            .cloned()
        {
            return Ok(cached);
        }

        // Up to 3 attempts: a per-second QPS rejection usually clears within a
        // second, so back off briefly and retry before surfacing 429.
        const MAX_ATTEMPTS: u32 = 3;
        let mut last_err = DomainError::Internal("amap poi detail failed".into());
        for attempt in 0..MAX_ATTEMPTS {
            match self.poi_detail_once(poi_id).await {
                Ok(detail) => {
                    self.poi_cache
                        .lock()
                        .expect("poi_cache mutex poisoned")
                        .insert(poi_id.to_string(), detail.clone());
                    return Ok(detail);
                }
                Err(PoiFetchError::RateLimited { msg, retryable }) => {
                    last_err = DomainError::RateLimited(msg);
                    if retryable && attempt + 1 < MAX_ATTEMPTS {
                        tokio::time::sleep(Duration::from_millis(250 * (attempt as u64 + 1))).await;
                    } else {
                        break;
                    }
                }
                Err(PoiFetchError::NotFound(msg)) => return Err(DomainError::NotFound(msg)),
                Err(PoiFetchError::Other(msg)) => return Err(DomainError::Internal(msg)),
            }
        }
        Err(last_err)
    }

    async fn geocode(&self, address: &str) -> Result<Vec<GeocodeResult>, DomainError> {
        let resp = self
            .client
            .get("https://restapi.amap.com/v3/geocode/geo")
            .query(&[("key", self.api_key.as_str()), ("address", address)])
            .send()
            .await
            .map_err(|e| DomainError::Internal(format!("amap request failed: {e}")))?
            .json::<AMapGeocodeResponse>()
            .await
            .map_err(|e| DomainError::Internal(format!("amap parse failed: {e}")))?;

        if resp.status != "1" {
            let info = resp.info.as_deref().unwrap_or("unknown");
            let code = resp.infocode.as_deref().unwrap_or("?");
            return Err(DomainError::Internal(format!(
                "amap geocode failed: infocode={code} info={info}"
            )));
        }

        let results = resp
            .geocodes
            .unwrap_or_default()
            .into_iter()
            .filter_map(|geo| {
                let (lng, lat) = parse_location(&geo.location).ok()?;
                Some(GeocodeResult {
                    formatted_address: geo.formatted_address,
                    longitude: lng,
                    latitude: lat,
                    city: json_value_to_string(&geo.city),
                    district: json_value_to_string(&geo.district),
                })
            })
            .collect();

        Ok(results)
    }

    async fn reverse_geocode(
        &self,
        longitude: f64,
        latitude: f64,
    ) -> Result<ReverseGeocodeResult, DomainError> {
        let location = format!("{longitude},{latitude}");
        let resp = self
            .client
            .get("https://restapi.amap.com/v3/geocode/regeo")
            .query(&[
                ("key", self.api_key.as_str()),
                ("location", location.as_str()),
            ])
            .send()
            .await
            .map_err(|e| {
                DomainError::Internal(format!(
                    "amap reverse geocode request failed: {}",
                    reqwest_error_kind(&e)
                ))
            })?
            .json::<AMapReverseGeocodeResponse>()
            .await
            .map_err(|e| {
                DomainError::Internal(format!(
                    "amap reverse geocode parse failed: {}",
                    reqwest_error_kind(&e)
                ))
            })?;

        if resp.status != "1" {
            let info = resp.info.as_deref().unwrap_or("unknown");
            let code = resp.infocode.as_deref().unwrap_or("?");
            return Err(DomainError::Internal(format!(
                "amap reverse geocode failed: infocode={code} info={info}"
            )));
        }

        let regeo = resp
            .regeocode
            .ok_or_else(|| DomainError::Internal("no regeocode result".into()))?;

        Ok(ReverseGeocodeResult {
            formatted_address: regeo.formatted_address,
            city: json_value_to_string(&regeo.address_component.city),
            district: json_value_to_string(&regeo.address_component.district),
            street: reverse_geocode_street(&regeo.address_component),
        })
    }

    async fn calculate_route(
        &self,
        origin: (f64, f64),
        destination: (f64, f64),
        waypoints: &[(f64, f64)],
        mode: RouteMode,
    ) -> Result<RouteCalculationResult, DomainError> {
        let origin_str = format!("{},{}", origin.0, origin.1);
        let dest_str = format!("{},{}", destination.0, destination.1);

        let api_path = match mode {
            RouteMode::Walking => "v3/direction/walking",
            RouteMode::Driving => "v3/direction/driving",
            RouteMode::Bicycling => "v4/direction/bicycling",
            RouteMode::Transit => "v3/direction/transit/integrated",
        };

        let url = format!("https://restapi.amap.com/{api_path}");

        let waypoints_str = waypoints
            .iter()
            .map(|(lng, lat)| format!("{lng},{lat}"))
            .collect::<Vec<_>>()
            .join(";");

        // Transit needs a city param; derive it from the origin instead of assuming a
        // fixed city, falling back only if reverse-geocoding yields nothing.
        let city_str = if mode == RouteMode::Transit {
            self.reverse_geocode(origin.0, origin.1)
                .await
                .ok()
                .map(|r| r.city)
                .filter(|c| !c.trim().is_empty())
                .unwrap_or_else(|| "上海".to_string())
        } else {
            String::new()
        };

        let mut query = vec![
            ("key", self.api_key.as_str()),
            ("origin", origin_str.as_str()),
            ("destination", dest_str.as_str()),
        ];
        if !waypoints_str.is_empty() && mode == RouteMode::Driving {
            query.push(("waypoints", waypoints_str.as_str()));
        }
        if mode == RouteMode::Transit {
            query.push(("city", city_str.as_str()));
        }

        let resp_text = self
            .client
            .get(&url)
            .query(&query)
            .send()
            .await
            .map_err(|e| DomainError::Internal(format!("amap direction request failed: {e}")))?
            .text()
            .await
            .map_err(|e| DomainError::Internal(format!("amap direction read failed: {e}")))?;

        let resp: AMapDirectionResponse = serde_json::from_str(&resp_text)
            .map_err(|e| DomainError::Internal(format!("amap direction parse failed: {e}")))?;

        // v4 bicycling uses errcode instead of status
        if mode == RouteMode::Bicycling {
            if resp.errcode.unwrap_or(-1) != 0 {
                return Err(DomainError::Internal(format!(
                    "amap bicycling failed: {resp_text}"
                )));
            }
            let route = resp
                .data
                .ok_or_else(|| DomainError::Internal("no data in bicycling response".into()))?;
            return self.parse_paths_response(route);
        }

        // v3 walking/driving/transit uses status
        if resp.status.as_deref() != Some("1") {
            return Err(DomainError::Internal(format!(
                "amap direction failed: {resp_text}"
            )));
        }

        let route = resp
            .route
            .ok_or_else(|| DomainError::Internal("no route in response".into()))?;

        // Transit uses transits instead of paths
        if mode == RouteMode::Transit {
            return self.parse_transit_response(route);
        }

        self.parse_paths_response(route)
    }
}

impl AMapProvider {
    fn parse_paths_response(
        &self,
        route: AMapRoute,
    ) -> Result<RouteCalculationResult, DomainError> {
        let path = route
            .paths
            .and_then(|p| p.into_iter().next())
            .ok_or_else(|| DomainError::Internal("no path in route".into()))?;

        let distance_meters = path.distance.as_ref().map(json_to_f64).unwrap_or(0.0) as i32;
        let duration_seconds = path.duration.as_ref().map(json_to_f64).unwrap_or(0.0) as i32;

        let mut polyline = Vec::new();
        let mut steps = Vec::new();

        for step in path.steps.unwrap_or_default() {
            if let Some(ref pl) = step.polyline {
                polyline.extend(parse_polyline(pl));
            }
            steps.push(RouteStep {
                instruction: step.instruction.unwrap_or_default(),
                distance_meters: step.distance.as_ref().map(json_to_f64).unwrap_or(0.0) as i32,
                duration_seconds: step.duration.as_ref().map(json_to_f64).unwrap_or(0.0) as i32,
            });
        }

        Ok(RouteCalculationResult {
            distance_meters,
            duration_seconds,
            polyline,
            steps,
        })
    }

    fn parse_transit_response(
        &self,
        route: AMapRoute,
    ) -> Result<RouteCalculationResult, DomainError> {
        // Empty `transits` is an expected outcome (no public-transit route between the
        // two points, e.g. cross-city or too close), not a server fault — surface it as
        // a client-facing NotFound (404) rather than a logged 500 Internal.
        let transit = route
            .transits
            .and_then(|t| t.into_iter().next())
            .ok_or_else(|| DomainError::NotFound("未找到公共交通路线".into()))?;

        let distance_meters = transit.distance.as_ref().map(json_to_f64).unwrap_or(0.0) as i32;
        let duration_seconds = transit.duration.as_ref().map(json_to_f64).unwrap_or(0.0) as i32;

        let mut polyline = Vec::new();
        let mut steps = Vec::new();

        for segment in transit.segments.unwrap_or_default() {
            if let Some(walking) = segment.walking {
                for step in walking.steps.unwrap_or_default() {
                    if let Some(ref pl) = step.polyline {
                        polyline.extend(parse_polyline(pl));
                    }
                    steps.push(RouteStep {
                        instruction: step.instruction.unwrap_or_else(|| "步行".into()),
                        distance_meters: step.distance.as_ref().map(json_to_f64).unwrap_or(0.0)
                            as i32,
                        duration_seconds: step.duration.as_ref().map(json_to_f64).unwrap_or(0.0)
                            as i32,
                    });
                }
            }
            if let Some(bus) = segment.bus {
                for line in bus.buslines.unwrap_or_default() {
                    if let Some(ref pl) = line.polyline {
                        polyline.extend(parse_polyline(pl));
                    }
                    steps.push(RouteStep {
                        instruction: format!("乘坐 {}", line.name.unwrap_or_else(|| "公交".into())),
                        distance_meters: line.distance.as_ref().map(json_to_f64).unwrap_or(0.0)
                            as i32,
                        duration_seconds: line.duration.as_ref().map(json_to_f64).unwrap_or(0.0)
                            as i32,
                    });
                }
            }
        }

        Ok(RouteCalculationResult {
            distance_meters,
            duration_seconds,
            polyline,
            steps,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reverse_geocode_response_accepts_nested_street_number() {
        let payload = r#"{
            "status": "1",
            "info": "OK",
            "infocode": "10000",
            "regeocode": {
                "formatted_address": "北京市东城区东华门街道天安门",
                "addressComponent": {
                    "city": [],
                    "district": "东城区",
                    "streetNumber": {
                        "street": "东长安街",
                        "number": "1号"
                    }
                }
            }
        }"#;

        let response = serde_json::from_str::<AMapReverseGeocodeResponse>(payload)
            .expect("actual AMap response should deserialize");
        let component = &response
            .regeocode
            .expect("response should contain regeocode")
            .address_component;

        assert_eq!(reverse_geocode_street(component), "东长安街");
    }

    #[test]
    fn str_opt_blank_is_none() {
        assert_eq!(str_opt(""), None);
        assert_eq!(str_opt("  "), None);
        assert_eq!(str_opt("0879-2158888"), Some("0879-2158888".to_string()));
    }

    #[test]
    fn f64_opt_parses_and_rejects_blank() {
        assert_eq!(f64_opt(""), None);
        assert_eq!(f64_opt("abc"), None);
        assert_eq!(f64_opt("4.6"), Some(4.6));
    }

    #[test]
    fn transit_response_tolerates_empty_array_walking() {
        // Real AMap transit responses return `[]` (empty array) instead of an
        // object/null for absent nested legs like `walking`/`bus`.
        let json = r#"{
            "status": "1",
            "info": "OK",
            "infocode": "10000",
            "route": {
                "transits": [
                    {
                        "distance": "7477",
                        "duration": "2522",
                        "segments": [
                            {
                                "bus": {
                                    "buslines": [
                                        {
                                            "name": "906路",
                                            "distance": "7477",
                                            "duration": "2522",
                                            "polyline": "117.2,39.1;117.3,39.2"
                                        }
                                    ]
                                }
                            },
                            {
                                "walking": []
                            }
                        ]
                    }
                ]
            }
        }"#;

        // Before the fix, deserializing `"walking": []` into
        // Option<AMapTransitWalking> fails and this is an Err.
        let response = serde_json::from_str::<AMapDirectionResponse>(json)
            .expect("transit response with empty-array walking should deserialize");

        let route = response.route.expect("response should contain a route");
        let result = AMapProvider::new("test".into())
            .parse_transit_response(route)
            .expect("parse_transit_response should succeed");

        assert!(
            result
                .steps
                .iter()
                .any(|s| s.instruction.starts_with("乘坐")),
            "expected a bus step whose instruction starts with 乘坐, got {:?}",
            result.steps
        );
        assert!(result.duration_seconds > 0, "duration should be populated");
        assert!(result.distance_meters > 0, "distance should be populated");
    }
}
