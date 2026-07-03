use crate::error::ApiError;
use crate::extractors::AuthUser;
use crate::response::ApiResponse;
use application::point_service::PointService;
use axum::extract::{Multipart, Path, State};
use domain::error::DomainError;
use std::sync::Arc;
use uuid::Uuid;

const UPLOAD_DIR: &str = "./data/uploads";
const MAX_BYTES: usize = 5 * 1024 * 1024;

pub async fn upload_point_photos(
    State(svc): State<Arc<PointService>>,
    AuthUser(user_id): AuthUser,
    Path((plan_id, point_id)): Path<(Uuid, Uuid)>,
    mut multipart: Multipart,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    tokio::fs::create_dir_all(UPLOAD_DIR)
        .await
        .map_err(|e| ApiError(DomainError::Internal(format!("create upload dir: {e}"))))?;

    let mut urls = Vec::new();
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| ApiError(DomainError::Validation(format!("multipart read: {e}"))))?
    {
        let ct = field.content_type().unwrap_or("").to_string();
        if !ct.starts_with("image/") {
            return Err(ApiError(DomainError::Validation(
                "only image files are allowed".into(),
            )));
        }
        let ext = match ct.as_str() {
            "image/png" => "png",
            "image/webp" => "webp",
            "image/gif" => "gif",
            _ => "jpg",
        };
        let data = field
            .bytes()
            .await
            .map_err(|e| ApiError(DomainError::Validation(format!("read field bytes: {e}"))))?;
        if data.len() > MAX_BYTES {
            return Err(ApiError(DomainError::Validation(format!(
                "file too large (max {} bytes)",
                MAX_BYTES
            ))));
        }
        let fname = format!("{}.{}", Uuid::new_v4(), ext);
        tokio::fs::write(format!("{UPLOAD_DIR}/{fname}"), &data)
            .await
            .map_err(|e| ApiError(DomainError::Internal(format!("write file: {e}"))))?;
        urls.push(format!("/uploads/{fname}"));
    }

    let point = svc
        .add_point_photos(plan_id, point_id, user_id, urls)
        .await?;
    Ok(ApiResponse(point.photos))
}
