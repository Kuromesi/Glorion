use std::sync::Arc;

use domain::map::PlaceResult;
use serde::Deserialize;

use crate::ports::MapProvider;

use super::{context::ToolContext, error::ToolKernelError};

#[derive(Debug, Deserialize)]
pub struct SearchPlacesArgs {
    pub keyword: String,
    pub city: String,
}

#[derive(Clone)]
pub struct ToolKernel {
    map_provider: Arc<dyn MapProvider>,
}

impl ToolKernel {
    pub fn new(map_provider: Arc<dyn MapProvider>) -> Self {
        Self { map_provider }
    }

    pub async fn search_places(
        &self,
        args: &SearchPlacesArgs,
        _context: &ToolContext,
    ) -> Result<Vec<PlaceResult>, ToolKernelError> {
        self.map_provider
            .search_places(&args.keyword, &args.city)
            .await
            .map_err(ToolKernelError::from)
    }
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Mutex};

    use async_trait::async_trait;
    use domain::{
        error::DomainError,
        map::{GeocodeResult, PlaceResult, PoiDetail, ReverseGeocodeResult},
        plan_route::{RouteCalculationResult, RouteMode},
    };

    use crate::ports::MapProvider;

    use super::{SearchPlacesArgs, ToolKernel};
    use crate::tool_kernel::context::{Principal, ToolAudience, ToolContext, ToolPermissions};

    struct MockMapProvider {
        received: Arc<Mutex<Vec<(String, String)>>>,
    }

    #[async_trait]
    impl MapProvider for MockMapProvider {
        async fn search_places(
            &self,
            keyword: &str,
            city: &str,
        ) -> Result<Vec<PlaceResult>, DomainError> {
            self.received
                .lock()
                .expect("received calls")
                .push((keyword.to_string(), city.to_string()));
            Ok(vec![PlaceResult {
                name: "西湖".into(),
                address: "杭州市西湖区".into(),
                poi_id: "poi-1".into(),
                longitude: 120.14,
                latitude: 30.25,
                city: "杭州".into(),
                type_name: "风景名胜".into(),
            }])
        }

        async fn poi_detail(&self, _poi_id: &str) -> Result<PoiDetail, DomainError> {
            unreachable!("not used by this test")
        }

        async fn geocode(&self, _address: &str) -> Result<Vec<GeocodeResult>, DomainError> {
            unreachable!("not used by this test")
        }

        async fn reverse_geocode(
            &self,
            _longitude: f64,
            _latitude: f64,
        ) -> Result<ReverseGeocodeResult, DomainError> {
            unreachable!("not used by this test")
        }

        async fn calculate_route(
            &self,
            _origin: (f64, f64),
            _destination: (f64, f64),
            _waypoints: &[(f64, f64)],
            _mode: RouteMode,
        ) -> Result<RouteCalculationResult, DomainError> {
            unreachable!("not used by this test")
        }
    }

    fn context() -> ToolContext {
        ToolContext {
            principal: Principal::User(uuid::Uuid::new_v4()),
            bound_plan_id: None,
            conversation_id: None,
            action_id: uuid::Uuid::new_v4(),
            audience: ToolAudience::InternalAgent,
            permissions: ToolPermissions::internal(),
        }
    }

    #[tokio::test]
    async fn search_places_forwards_keyword_and_city_and_returns_typed_results() {
        let received = Arc::new(Mutex::new(Vec::new()));
        let kernel = ToolKernel::new(Arc::new(MockMapProvider {
            received: received.clone(),
        }));

        let results = kernel
            .search_places(
                &SearchPlacesArgs {
                    keyword: "西湖".into(),
                    city: "杭州".into(),
                },
                &context(),
            )
            .await
            .expect("search succeeds");

        assert_eq!(
            received.lock().expect("received calls").as_slice(),
            &[("西湖".to_string(), "杭州".to_string())]
        );
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].poi_id, "poi-1");
    }
}
