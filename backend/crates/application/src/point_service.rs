use std::sync::Arc;
use uuid::Uuid;
use validator::Validate;

use domain::error::DomainError;
use domain::plan_point::{CreatePointRequest, PlanPoint, UpdatePointRequest};

use crate::ports::{PlanRepository, PointRepository};

const DUPLICATE_COORD_THRESHOLD: f64 = 0.0002;

pub struct PointService {
    point_repo: Arc<dyn PointRepository>,
    plan_repo: Arc<dyn PlanRepository>,
}

impl PointService {
    pub fn new(point_repo: Arc<dyn PointRepository>, plan_repo: Arc<dyn PlanRepository>) -> Self {
        Self {
            point_repo,
            plan_repo,
        }
    }

    pub async fn add_point(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        req: CreatePointRequest,
    ) -> Result<PlanPoint, DomainError> {
        req.validate()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        // Check plan ownership
        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;
        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden("not plan owner".into()));
        }
        self.ensure_not_duplicate_point(plan_id, &req).await?;
        self.point_repo.create(plan_id, user_id, &req).await
    }

    async fn ensure_not_duplicate_point(
        &self,
        plan_id: Uuid,
        req: &CreatePointRequest,
    ) -> Result<(), DomainError> {
        let existing_points = self.point_repo.list_by_plan(plan_id).await?;
        let requested_poi_id = req
            .amap_poi_id
            .as_deref()
            .map(str::trim)
            .filter(|id| !id.is_empty());
        let requested_name = normalize_point_name(&req.name);
        let requested_lng = decimal_to_f64(&req.longitude);
        let requested_lat = decimal_to_f64(&req.latitude);

        let duplicate = existing_points.iter().any(|point| {
            let same_poi = requested_poi_id
                .zip(point.amap_poi_id.as_deref().map(str::trim))
                .is_some_and(|(requested, existing)| !existing.is_empty() && requested == existing);

            let existing_name = normalize_point_name(&point.name);
            let same_name = !requested_name.is_empty() && existing_name == requested_name;
            let same_nearby_place = same_name
                && coordinates_are_close(
                    requested_lng,
                    requested_lat,
                    decimal_to_f64(&point.longitude),
                    decimal_to_f64(&point.latitude),
                );

            same_poi || same_name || same_nearby_place
        });

        if duplicate {
            return Err(DomainError::Conflict(format!(
                "point already exists in this plan: {}",
                req.name
            )));
        }

        Ok(())
    }

    pub async fn list_points(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
    ) -> Result<Vec<PlanPoint>, DomainError> {
        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;
        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden("not plan owner".into()));
        }
        self.point_repo.list_by_plan(plan_id).await
    }

    pub async fn delete_point(
        &self,
        plan_id: Uuid,
        point_id: Uuid,
        user_id: Uuid,
    ) -> Result<(), DomainError> {
        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;
        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden("not plan owner".into()));
        }
        self.point_repo.delete(point_id).await
    }

    pub async fn update_point(
        &self,
        plan_id: Uuid,
        point_id: Uuid,
        user_id: Uuid,
        req: UpdatePointRequest,
    ) -> Result<PlanPoint, DomainError> {
        req.validate()
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let allowed_types = ["scenic", "food", "hotel", "transit"];
        if let Some(point_type) = req.point_type.as_deref() {
            if !allowed_types.contains(&point_type) {
                return Err(DomainError::Validation("invalid point_type".into()));
            }
        }

        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;
        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden("not plan owner".into()));
        }
        self.point_repo.update(plan_id, point_id, &req).await
    }

    pub async fn add_point_photos(
        &self,
        plan_id: Uuid,
        point_id: Uuid,
        user_id: Uuid,
        urls: Vec<String>,
    ) -> Result<PlanPoint, DomainError> {
        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;
        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden("not plan owner".into()));
        }
        self.point_repo
            .append_photos(plan_id, point_id, &urls)
            .await
    }

    pub async fn reorder_points(
        &self,
        plan_id: Uuid,
        user_id: Uuid,
        ordered_ids: Vec<Uuid>,
    ) -> Result<(), DomainError> {
        let plan = self
            .plan_repo
            .find_by_id(plan_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("plan not found".into()))?;
        if plan.owner_id != user_id {
            return Err(DomainError::Forbidden("not plan owner".into()));
        }
        self.point_repo.reorder(plan_id, &ordered_ids).await
    }
}

fn normalize_point_name(name: &str) -> String {
    name.split_whitespace()
        .collect::<Vec<_>>()
        .join("")
        .to_lowercase()
}

fn decimal_to_f64(value: &rust_decimal::Decimal) -> f64 {
    value.to_string().parse::<f64>().unwrap_or(0.0)
}

fn coordinates_are_close(lng_a: f64, lat_a: f64, lng_b: f64, lat_b: f64) -> bool {
    (lng_a - lng_b).abs() <= DUPLICATE_COORD_THRESHOLD
        && (lat_a - lat_b).abs() <= DUPLICATE_COORD_THRESHOLD
}

#[cfg(test)]
mod tests {
    use super::*;
    use async_trait::async_trait;
    use chrono::Utc;
    use domain::{
        pagination::{PaginatedResult, PaginationParams},
        trip_plan::{CreatePlanRequest, PlanVisibility, TripPlan, UpdatePlanRequest},
    };
    use rust_decimal::Decimal;
    use std::str::FromStr;

    struct MockPlanRepo {
        plan: TripPlan,
    }

    #[async_trait]
    impl PlanRepository for MockPlanRepo {
        async fn create(
            &self,
            _owner_id: Uuid,
            _req: &CreatePlanRequest,
        ) -> Result<TripPlan, DomainError> {
            unimplemented!()
        }

        async fn find_by_id(&self, _id: Uuid) -> Result<Option<TripPlan>, DomainError> {
            Ok(Some(self.plan.clone()))
        }

        async fn list_by_owner(
            &self,
            _owner_id: Uuid,
            _params: &PaginationParams,
        ) -> Result<PaginatedResult<TripPlan>, DomainError> {
            unimplemented!()
        }

        async fn update(
            &self,
            _id: Uuid,
            _req: &UpdatePlanRequest,
        ) -> Result<TripPlan, DomainError> {
            unimplemented!()
        }

        async fn list_public(
            &self,
            _params: &PaginationParams,
            _city: Option<&str>,
        ) -> Result<PaginatedResult<TripPlan>, DomainError> {
            unimplemented!()
        }

        async fn soft_delete(&self, _id: Uuid) -> Result<(), DomainError> {
            unimplemented!()
        }
    }

    struct MockPointRepo {
        points: Vec<PlanPoint>,
    }

    #[async_trait]
    impl PointRepository for MockPointRepo {
        async fn create(
            &self,
            _plan_id: Uuid,
            _created_by: Uuid,
            req: &CreatePointRequest,
        ) -> Result<PlanPoint, DomainError> {
            Ok(make_point(
                _plan_id,
                _created_by,
                &req.name,
                req.amap_poi_id.as_deref(),
                req.longitude,
                req.latitude,
            ))
        }

        async fn list_by_plan(&self, _plan_id: Uuid) -> Result<Vec<PlanPoint>, DomainError> {
            Ok(self.points.clone())
        }

        async fn update(
            &self,
            _plan_id: Uuid,
            _point_id: Uuid,
            _req: &UpdatePointRequest,
        ) -> Result<PlanPoint, DomainError> {
            unimplemented!()
        }

        async fn append_photos(
            &self,
            _plan_id: Uuid,
            _point_id: Uuid,
            _urls: &[String],
        ) -> Result<PlanPoint, DomainError> {
            unimplemented!()
        }

        async fn delete(&self, _id: Uuid) -> Result<(), DomainError> {
            unimplemented!()
        }

        async fn reorder(&self, _plan_id: Uuid, _ordered_ids: &[Uuid]) -> Result<(), DomainError> {
            unimplemented!()
        }
    }

    #[tokio::test]
    async fn add_point_rejects_duplicate_amap_poi_id() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let service = make_service(
            owner_id,
            plan_id,
            vec![make_point(
                plan_id,
                owner_id,
                "杭州西湖风景名胜区",
                Some("B023B187XT"),
                dec("120.141380"),
                dec("30.259244"),
            )],
        );

        let result = service
            .add_point(
                plan_id,
                owner_id,
                make_request(
                    "西湖",
                    Some("B023B187XT"),
                    dec("120.141381"),
                    dec("30.259245"),
                ),
            )
            .await;

        assert!(matches!(result, Err(DomainError::Conflict(_))));
    }

    #[tokio::test]
    async fn add_point_rejects_same_name_with_nearby_coordinates() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let service = make_service(
            owner_id,
            plan_id,
            vec![make_point(
                plan_id,
                owner_id,
                "杭州西湖风景名胜区",
                None,
                dec("120.141380"),
                dec("30.259244"),
            )],
        );

        let result = service
            .add_point(
                plan_id,
                owner_id,
                make_request(
                    "杭州 西湖 风景名胜区",
                    None,
                    dec("120.141450"),
                    dec("30.259300"),
                ),
            )
            .await;

        assert!(matches!(result, Err(DomainError::Conflict(_))));
    }

    #[tokio::test]
    async fn add_point_rejects_same_name_even_when_coordinates_are_far_apart() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let service = make_service(
            owner_id,
            plan_id,
            vec![make_point(
                plan_id,
                owner_id,
                "咖啡店",
                None,
                dec("120.141380"),
                dec("30.259244"),
            )],
        );

        let result = service
            .add_point(
                plan_id,
                owner_id,
                make_request("咖啡店", None, dec("120.151380"), dec("30.269244")),
            )
            .await;

        assert!(matches!(result, Err(DomainError::Conflict(_))));
    }

    fn make_service(owner_id: Uuid, plan_id: Uuid, points: Vec<PlanPoint>) -> PointService {
        PointService::new(
            Arc::new(MockPointRepo { points }),
            Arc::new(MockPlanRepo {
                plan: TripPlan {
                    id: plan_id,
                    owner_id,
                    title: "测试规划".into(),
                    destination_city: "杭州".into(),
                    start_date: None,
                    end_date: None,
                    description: None,
                    visibility: PlanVisibility::Private,
                    cover_image_url: None,
                    day_count: 1,
                    version: 1,
                    published_at: None,
                    created_at: Utc::now(),
                    updated_at: Utc::now(),
                    deleted_at: None,
                },
            }),
        )
    }

    fn make_request(
        name: &str,
        amap_poi_id: Option<&str>,
        longitude: Decimal,
        latitude: Decimal,
    ) -> CreatePointRequest {
        CreatePointRequest {
            day_index: 1,
            name: name.into(),
            address: None,
            amap_poi_id: amap_poi_id.map(str::to_string),
            city: Some("杭州".into()),
            point_type: None,
            longitude,
            latitude,
            stay_minutes: None,
            tags: None,
            note: None,
        }
    }

    fn make_point(
        plan_id: Uuid,
        created_by: Uuid,
        name: &str,
        amap_poi_id: Option<&str>,
        longitude: Decimal,
        latitude: Decimal,
    ) -> PlanPoint {
        PlanPoint {
            id: Uuid::new_v4(),
            plan_id,
            day_index: 1,
            sort_order: 1,
            name: name.into(),
            address: None,
            amap_poi_id: amap_poi_id.map(str::to_string),
            city: Some("杭州".into()),
            point_type: None,
            longitude,
            latitude,
            stay_minutes: None,
            tags: vec![],
            photos: vec![],
            note: None,
            created_by,
            created_at: Utc::now(),
            updated_at: Utc::now(),
            deleted_at: None,
        }
    }

    fn dec(value: &str) -> Decimal {
        Decimal::from_str(value).expect("valid decimal")
    }

    #[tokio::test]
    async fn update_point_rejects_bad_day_index() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let point_id = Uuid::new_v4();
        let svc = make_service(owner_id, plan_id, vec![]);
        let req = UpdatePointRequest {
            name: None,
            address: None,
            amap_poi_id: None,
            city: None,
            point_type: None,
            longitude: None,
            latitude: None,
            stay_minutes: None,
            tags: None,
            day_index: Some(0),
            note: None,
            photos: None,
        };
        let err = svc
            .update_point(plan_id, point_id, owner_id, req)
            .await
            .unwrap_err();
        assert!(matches!(err, DomainError::Validation(_)));
    }

    #[tokio::test]
    async fn update_point_rejects_bad_type() {
        let owner_id = Uuid::new_v4();
        let plan_id = Uuid::new_v4();
        let point_id = Uuid::new_v4();
        let svc = make_service(owner_id, plan_id, vec![]);
        let req = UpdatePointRequest {
            name: None,
            address: None,
            amap_poi_id: None,
            city: None,
            point_type: Some("spa".into()),
            longitude: None,
            latitude: None,
            stay_minutes: None,
            tags: None,
            day_index: None,
            note: None,
            photos: None,
        };
        let err = svc
            .update_point(plan_id, point_id, owner_id, req)
            .await
            .unwrap_err();
        assert!(matches!(err, DomainError::Validation(_)));
    }
}
