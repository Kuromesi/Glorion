use axum::{Json, http::StatusCode, response::IntoResponse};
use domain::pagination::PaginationInfo;
use serde::Serialize;
use serde_json::json;

pub struct ApiResponse<T: Serialize>(pub T);

impl<T: Serialize> IntoResponse for ApiResponse<T> {
    fn into_response(self) -> axum::response::Response {
        let body = json!({
            "success": true,
            "data": self.0,
            "error": null,
            "pagination": null
        });
        (StatusCode::OK, Json(body)).into_response()
    }
}

pub struct ApiCreated<T: Serialize>(pub T);

impl<T: Serialize> IntoResponse for ApiCreated<T> {
    fn into_response(self) -> axum::response::Response {
        let body = json!({
            "success": true,
            "data": self.0,
            "error": null,
            "pagination": null
        });
        (StatusCode::CREATED, Json(body)).into_response()
    }
}

pub struct ApiPaginated<T: Serialize> {
    pub items: Vec<T>,
    pub pagination: PaginationInfo,
}

impl<T: Serialize> IntoResponse for ApiPaginated<T> {
    fn into_response(self) -> axum::response::Response {
        let body = json!({
            "success": true,
            "data": self.items,
            "error": null,
            "pagination": self.pagination
        });
        (StatusCode::OK, Json(body)).into_response()
    }
}
