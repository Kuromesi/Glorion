use crate::config::UploadsConfig;
use crate::error::ApiError;
use crate::extractors::AuthUser;
use crate::response::ApiResponse;
use application::auth_service::AuthService;
use application::point_service::PointService;
use axum::Extension;
use axum::extract::{Multipart, Path, State};
use domain::error::DomainError;
use domain::plan_operation::{ActorKind, OpContext};
use domain::user::STATUS_ACTIVE;
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader};
use std::io::Cursor;
use std::sync::{Arc, LazyLock};
use std::time::Duration;
use tokio::sync::Semaphore;
use uuid::Uuid;

const UPLOAD_DIR: &str = "./data/uploads";
const MAX_AVATAR_DIMENSION: u32 = 1024;
const MAX_AVATAR_PIXELS: u64 = 1_048_576;
const AVATAR_UPLOAD_TIMEOUT: Duration = Duration::from_secs(20);
static AVATAR_PROCESSING: LazyLock<Arc<Semaphore>> = LazyLock::new(|| Arc::new(Semaphore::new(2)));

fn sanitize_avatar(data: &[u8]) -> Result<(Vec<u8>, &'static str), DomainError> {
    let (format, extension) = match infer::get(data).map(|kind| kind.mime_type()) {
        Some("image/png") => (ImageFormat::Png, "png"),
        Some("image/webp") => (ImageFormat::WebP, "webp"),
        Some("image/jpeg") => (ImageFormat::Jpeg, "jpg"),
        _ => Err(DomainError::Validation(
            "only PNG, JPEG, or WebP avatar images are allowed".into(),
        ))?,
    };
    let mut decoder = ImageReader::with_format(Cursor::new(data), format)
        .into_decoder()
        .map_err(|_| DomainError::Validation("avatar image is malformed".into()))?;
    let (width, height) = decoder.dimensions();
    let pixels = u64::from(width) * u64::from(height);
    if width == 0
        || height == 0
        || width > MAX_AVATAR_DIMENSION
        || height > MAX_AVATAR_DIMENSION
        || pixels > MAX_AVATAR_PIXELS
    {
        return Err(DomainError::Validation(format!(
            "avatar dimensions must be at most {MAX_AVATAR_DIMENSION}px per side and {MAX_AVATAR_PIXELS} pixels total"
        )));
    }
    let orientation = decoder
        .orientation()
        .map_err(|_| DomainError::Validation("avatar metadata is malformed".into()))?;
    let mut decoded = DynamicImage::from_decoder(decoder)
        .map_err(|_| DomainError::Validation("avatar image is malformed".into()))?;
    decoded.apply_orientation(orientation);
    let mut sanitized = Cursor::new(Vec::new());
    decoded
        .write_to(&mut sanitized, format)
        .map_err(|error| DomainError::Internal(format!("encode avatar: {error}")))?;
    Ok((sanitized.into_inner(), extension))
}

fn managed_avatar_path(user_id: Uuid, url: &str) -> Option<std::path::PathBuf> {
    let prefix = format!("/uploads/avatar-{user_id}-");
    let filename = url.strip_prefix(&prefix)?;
    let (id, extension) = filename.rsplit_once('.')?;
    if Uuid::parse_str(id).is_err() || !matches!(extension, "png" | "jpg" | "webp") {
        return None;
    }
    Some(std::path::Path::new(UPLOAD_DIR).join(filename_with_prefix(user_id, filename)))
}

fn filename_with_prefix(user_id: Uuid, suffix: &str) -> String {
    format!("avatar-{user_id}-{suffix}")
}

pub async fn upload_avatar(
    State(auth): State<Arc<AuthService>>,
    Extension(limits): Extension<UploadsConfig>,
    AuthUser(user_id): AuthUser,
    mut multipart: Multipart,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let current_user = auth.get_profile(user_id).await?;
    if current_user.status != STATUS_ACTIVE {
        return Err(ApiError(DomainError::Forbidden(
            "active account required".into(),
        )));
    }
    let field = tokio::time::timeout(AVATAR_UPLOAD_TIMEOUT, multipart.next_field())
        .await
        .map_err(|_| ApiError(DomainError::RateLimited("avatar upload timed out".into())))?
        .map_err(|error| ApiError(DomainError::Validation(format!("multipart read: {error}"))))?
        .ok_or_else(|| ApiError(DomainError::Validation("avatar file is required".into())))?;
    if field.name() != Some("file") {
        return Err(ApiError(DomainError::Validation(
            "avatar multipart field must be named file".into(),
        )));
    }
    let data = tokio::time::timeout(AVATAR_UPLOAD_TIMEOUT, field.bytes())
        .await
        .map_err(|_| ApiError(DomainError::RateLimited("avatar upload timed out".into())))?
        .map_err(|error| {
            ApiError(DomainError::Validation(format!(
                "read field bytes: {error}"
            )))
        })?;
    if data.is_empty() {
        return Err(ApiError(DomainError::Validation(
            "avatar file must not be empty".into(),
        )));
    }
    if data.len() > limits.max_file_bytes {
        return Err(ApiError(DomainError::Validation(format!(
            "file too large (max {} bytes)",
            limits.max_file_bytes
        ))));
    }
    let processing_permit = AVATAR_PROCESSING.clone().try_acquire_owned().map_err(|_| {
        ApiError(DomainError::RateLimited(
            "avatar processing is busy; try again shortly".into(),
        ))
    })?;
    let avatar_data = data.to_vec();
    let (sanitized, extension) = tokio::task::spawn_blocking(move || {
        let _processing_permit = processing_permit;
        sanitize_avatar(&avatar_data)
    })
    .await
    .map_err(|error| {
        ApiError(DomainError::Internal(format!(
            "avatar processor failed: {error}"
        )))
    })?
    .map_err(ApiError)?;
    if sanitized.len() > limits.max_file_bytes {
        return Err(ApiError(DomainError::Validation(format!(
            "processed file too large (max {} bytes)",
            limits.max_file_bytes
        ))));
    }
    if tokio::time::timeout(AVATAR_UPLOAD_TIMEOUT, multipart.next_field())
        .await
        .map_err(|_| ApiError(DomainError::RateLimited("avatar upload timed out".into())))?
        .map_err(|error| ApiError(DomainError::Validation(format!("multipart read: {error}"))))?
        .is_some()
    {
        return Err(ApiError(DomainError::Validation(
            "only one avatar file is allowed".into(),
        )));
    }

    tokio::fs::create_dir_all(UPLOAD_DIR)
        .await
        .map_err(|error| ApiError(DomainError::Internal(format!("create upload dir: {error}"))))?;
    let filename = format!("avatar-{user_id}-{}.{extension}", Uuid::new_v4());
    let path = std::path::Path::new(UPLOAD_DIR).join(&filename);
    tokio::fs::write(&path, &sanitized)
        .await
        .map_err(|error| ApiError(DomainError::Internal(format!("write avatar: {error}"))))?;
    let url = format!("/uploads/{filename}");

    let (updated, previous_avatar_url) = match auth.update_avatar(user_id, url).await {
        Ok(result) => result,
        Err(error) => {
            if let Err(cleanup_error) = tokio::fs::remove_file(&path).await {
                tracing::warn!(error = %cleanup_error, "failed to remove uncommitted avatar");
            }
            return Err(ApiError(error));
        }
    };
    if let Some(old_path) = previous_avatar_url
        .as_deref()
        .and_then(|old_url| managed_avatar_path(user_id, old_url))
        && let Err(error) = tokio::fs::remove_file(old_path).await
        && error.kind() != std::io::ErrorKind::NotFound
    {
        tracing::warn!(error = %error, "failed to remove replaced avatar");
    }
    Ok(ApiResponse(updated))
}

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
        let kind = infer::get(&data).filter(|k| k.matcher_type() == infer::MatcherType::Image);
        let ext = match kind.map(|k| k.mime_type()) {
            Some("image/png") => "png",
            Some("image/webp") => "webp",
            Some("image/gif") => "gif",
            Some("image/jpeg") => "jpg",
            _ => {
                return Err(ApiError(DomainError::Validation(
                    "only PNG/JPEG/WebP/GIF images are allowed".into(),
                )));
            }
        };
        let fname = format!("{}.{ext}", Uuid::new_v4());
        tokio::fs::write(format!("{UPLOAD_DIR}/{fname}"), &data)
            .await
            .map_err(|e| ApiError(DomainError::Internal(format!("write file: {e}"))))?;
        urls.push(format!("/uploads/{fname}"));
    }

    let ctx = OpContext::new(user_id, ActorKind::User);
    let point = svc
        .add_point_photos(plan_id, point_id, user_id, urls, &ctx)
        .await?;
    Ok(ApiResponse(point.photos))
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{DynamicImage, GenericImageView, RgbaImage};

    #[test]
    fn avatar_is_decoded_and_reencoded_before_storage() {
        let image = DynamicImage::ImageRgba8(RgbaImage::new(2, 2));
        let mut source = Cursor::new(Vec::new());
        image.write_to(&mut source, ImageFormat::Png).unwrap();

        let (sanitized, extension) = sanitize_avatar(&source.into_inner()).unwrap();
        assert_eq!(extension, "png");
        assert_eq!(
            image::load_from_memory(&sanitized).unwrap().dimensions(),
            (2, 2)
        );
        assert!(sanitize_avatar(b"\x89PNG\r\n\x1a\n").is_err());
        assert!(sanitize_avatar(b"GIF89a").is_err());
        assert!(sanitize_avatar(b"not an image").is_err());
    }

    #[test]
    fn avatar_rejects_dimensions_above_the_processing_limit() {
        let image = DynamicImage::ImageRgba8(RgbaImage::new(MAX_AVATAR_DIMENSION + 1, 1));
        let mut source = Cursor::new(Vec::new());
        image.write_to(&mut source, ImageFormat::Png).unwrap();

        assert!(sanitize_avatar(&source.into_inner()).is_err());
    }

    #[test]
    fn managed_avatar_path_rejects_foreign_and_traversal_urls() {
        let user_id = Uuid::new_v4();
        let image_id = Uuid::new_v4();
        let url = format!("/uploads/avatar-{user_id}-{image_id}.webp");
        assert!(managed_avatar_path(user_id, &url).is_some());
        assert!(managed_avatar_path(Uuid::new_v4(), &url).is_none());
        assert!(managed_avatar_path(user_id, "/uploads/../../secret").is_none());
    }
}
