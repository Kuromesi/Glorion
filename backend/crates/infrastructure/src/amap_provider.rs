use async_trait::async_trait;
use application::ports::MapProvider;
use domain::error::DomainError;
use domain::map::{PlaceResult, GeocodeResult, ReverseGeocodeResult};
use serde::Deserialize;

pub struct AMapProvider {
    client: reqwest::Client,
    api_key: String,
}

impl AMapProvider {
    pub fn new(api_key: String) -> Self {
        Self {
            client: reqwest::Client::new(),
            api_key,
        }
    }
}

// AMap API response structures (internal, for deserialization)
#[derive(Deserialize)]
struct AMapSearchResponse {
    status: String,
    pois: Option<Vec<AMapPoi>>,
}

#[derive(Deserialize)]
struct AMapPoi {
    name: String,
    address: String,
    id: String,
    location: String,  // "lng,lat"
    cityname: String,
    #[serde(rename = "type")]
    type_name: String,
}

#[derive(Deserialize)]
struct AMapGeocodeResponse {
    status: String,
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
    city: serde_json::Value,
    district: serde_json::Value,
    streetname: serde_json::Value,
}

fn parse_location(location: &str) -> Result<(f64, f64), DomainError> {
    let parts: Vec<&str> = location.split(',').collect();
    if parts.len() != 2 {
        return Err(DomainError::Internal(format!("invalid location format: {location}")));
    }
    let lng = parts[0].parse::<f64>().map_err(|e| DomainError::Internal(e.to_string()))?;
    let lat = parts[1].parse::<f64>().map_err(|e| DomainError::Internal(e.to_string()))?;
    Ok((lng, lat))
}

fn json_value_to_string(v: &serde_json::Value) -> String {
    match v {
        serde_json::Value::String(s) => s.clone(),
        _ => String::new(),
    }
}

#[async_trait]
impl MapProvider for AMapProvider {
    async fn search_places(&self, keyword: &str, city: &str) -> Result<Vec<PlaceResult>, DomainError> {
        let resp = self.client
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
            return Err(DomainError::Internal("amap search failed".into()));
        }

        let results = resp.pois.unwrap_or_default().into_iter().filter_map(|poi| {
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
        }).collect();

        Ok(results)
    }

    async fn geocode(&self, address: &str) -> Result<Vec<GeocodeResult>, DomainError> {
        let resp = self.client
            .get("https://restapi.amap.com/v3/geocode/geo")
            .query(&[
                ("key", self.api_key.as_str()),
                ("address", address),
            ])
            .send()
            .await
            .map_err(|e| DomainError::Internal(format!("amap request failed: {e}")))?
            .json::<AMapGeocodeResponse>()
            .await
            .map_err(|e| DomainError::Internal(format!("amap parse failed: {e}")))?;

        if resp.status != "1" {
            return Err(DomainError::Internal("amap geocode failed".into()));
        }

        let results = resp.geocodes.unwrap_or_default().into_iter().filter_map(|geo| {
            let (lng, lat) = parse_location(&geo.location).ok()?;
            Some(GeocodeResult {
                formatted_address: geo.formatted_address,
                longitude: lng,
                latitude: lat,
                city: json_value_to_string(&geo.city),
                district: json_value_to_string(&geo.district),
            })
        }).collect();

        Ok(results)
    }

    async fn reverse_geocode(&self, longitude: f64, latitude: f64) -> Result<ReverseGeocodeResult, DomainError> {
        let location = format!("{longitude},{latitude}");
        let resp = self.client
            .get("https://restapi.amap.com/v3/geocode/regeo")
            .query(&[
                ("key", self.api_key.as_str()),
                ("location", location.as_str()),
            ])
            .send()
            .await
            .map_err(|e| DomainError::Internal(format!("amap request failed: {e}")))?
            .json::<AMapReverseGeocodeResponse>()
            .await
            .map_err(|e| DomainError::Internal(format!("amap parse failed: {e}")))?;

        if resp.status != "1" {
            return Err(DomainError::Internal("amap reverse geocode failed".into()));
        }

        let regeo = resp.regeocode.ok_or_else(|| DomainError::Internal("no regeocode result".into()))?;

        Ok(ReverseGeocodeResult {
            formatted_address: regeo.formatted_address,
            city: json_value_to_string(&regeo.address_component.city),
            district: json_value_to_string(&regeo.address_component.district),
            street: json_value_to_string(&regeo.address_component.streetname),
        })
    }
}
