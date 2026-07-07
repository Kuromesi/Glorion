use crate::config::UploadsConfig;
use crate::error::ApiError;
use crate::extractors::AuthUser;
use crate::response::ApiResponse;
use application::point_service::PointService;
use axum::Extension;
use axum::extract::{Multipart, Path, State};
use domain::error::DomainError;
use std::sync::Arc;
use uuid::Uuid;

const UPLOAD_DIR: &str = "./data/uploads";

pub async fn upload_point_photos(
    State(svc): State<Arc<PointService>>,
    Extension(limits): Extension<UploadsConfig>,
    AuthUser(user_id): AuthUser,
    Path((plan_id, point_id)): Path<(Uuid, Uuid)>,
    mut multipart: Multipart,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    tokio::fs::create_dir_all(UPLOAD_DIR)
        .await
        .map_err(|e| ApiError(DomainError::Internal(format!("create upload dir: {e}"))))?;

    let mut urls = Vec::new();
    let mut count = 0usize;
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| ApiError(DomainError::Validation(format!("multipart read: {e}"))))?
    {
        count += 1;
        if count > limits.max_files {
            return Err(ApiError(DomainError::Validation(format!(
                "too many files (max {})",
                limits.max_files
            ))));
        }
        let data = field
            .bytes()
            .await
            .map_err(|e| ApiError(DomainError::Validation(format!("read field bytes: {e}"))))?;
        if data.len() > limits.max_file_bytes {
            return Err(ApiError(DomainError::Validation(format!(
                "file too large (max {} bytes)",
                limits.max_file_bytes
            ))));
        }
        let kind = infer::get(&data)
            .filter(|k| k.matcher_type() == infer::MatcherType::Image);
        let ext = match kind.map(|k| k.mime_type()) {
            Some("image/png") => "png",
            Some("image/webp") => "webp",
            Some("image/gif") => "gif",
            Some("image/jpeg") => "jpg",
            _ => {
                return Err(ApiError(DomainError::Validation(
                    "only PNG/JPEG/WebP/GIF images are allowed".into(),
                )))
            }
        };
        let fname = format!("{}.{ext}", Uuid::new_v4());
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
