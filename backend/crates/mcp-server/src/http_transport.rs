use std::{
    collections::HashMap,
    future::Future,
    pin::Pin,
    sync::Arc,
    time::{Duration, Instant},
};

use application::auth_service::AuthService;
use axum::{
    Json, Router,
    body::Body,
    extract::{Request, State},
    http::{HeaderMap, Method, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::get,
};
use domain::error::DomainError;
use futures::StreamExt;
use rmcp::transport::streamable_http_server::{
    StreamableHttpServerConfig, StreamableHttpService, session::local::LocalSessionManager,
};
use serde_json::json;
use tokio::sync::{OwnedSemaphorePermit, RwLock, Semaphore};
use tower_http::limit::RequestBodyLimitLayer;
use uuid::Uuid;

use crate::{
    adapter::{CatalogMcpServer, McpRequestIdentity},
    config::HttpConfig,
};

const SESSION_ID_HEADER: &str = "mcp-session-id";
const MAX_MCP_BODY_BYTES: usize = 1024 * 1024;
// rmcp's local session manager expires idle sessions after five minutes.
// Identity bindings live slightly longer and active sessions renew on use.
const SESSION_OWNER_TTL: Duration = Duration::from_secs(10 * 60);
const REQUEST_WINDOW: Duration = Duration::from_secs(60);
const MAX_REQUESTS_PER_USER_WINDOW: u32 = 120;
const AUTH_TIMEOUT: Duration = Duration::from_secs(3);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_ACTIVE_SESSIONS: usize = 256;
const MAX_ACTIVE_SESSIONS_PER_USER: usize = 16;
const MAX_ACTIVE_SSE_STREAMS: usize = 256;
const MAX_ACTIVE_SSE_STREAMS_PER_USER: usize = 16;

pub fn bearer_token(headers: &HeaderMap) -> Result<&str, BearerError> {
    let mut values = headers.get_all(header::AUTHORIZATION).iter();
    let value = values.next().ok_or(BearerError)?;
    if values.next().is_some() {
        return Err(BearerError);
    }
    let value = value.to_str().map_err(|_| BearerError)?;
    let (scheme, token) = value.split_once(' ').ok_or(BearerError)?;
    let token = token.trim();
    if !scheme.eq_ignore_ascii_case("bearer")
        || token.is_empty()
        || token.len() > 8_192
        || token.chars().any(char::is_whitespace)
    {
        return Err(BearerError);
    }
    Ok(token)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BearerError;

#[derive(Debug, Clone)]
pub struct SessionOwners {
    state: Arc<RwLock<SessionOwnerState>>,
    global: Arc<Semaphore>,
    users: Arc<RwLock<HashMap<Uuid, Arc<Semaphore>>>>,
}

#[derive(Debug, Default)]
struct SessionOwnerState {
    owners: HashMap<String, SessionOwner>,
}

#[derive(Debug)]
struct SessionOwner {
    user_id: Uuid,
    expires_at: Instant,
    _reservation: SessionReservation,
}

#[derive(Debug)]
pub struct SessionReservation {
    _global: OwnedSemaphorePermit,
    _user: OwnedSemaphorePermit,
}

impl Default for SessionOwners {
    fn default() -> Self {
        Self {
            state: Arc::new(RwLock::new(SessionOwnerState::default())),
            global: Arc::new(Semaphore::new(MAX_ACTIVE_SESSIONS)),
            users: Arc::new(RwLock::new(HashMap::new())),
        }
    }
}

impl SessionOwners {
    pub async fn bind(
        &self,
        session_id: &str,
        user_id: Uuid,
        reservation: Option<SessionReservation>,
    ) -> Result<(), SessionAuthError> {
        let mut state = self.state.write().await;
        let now = Instant::now();
        state.owners.retain(|_, owner| owner.expires_at > now);
        match state.owners.get(session_id) {
            Some(owner) if owner.user_id != user_id => Err(SessionAuthError),
            Some(_) => {
                state
                    .owners
                    .get_mut(session_id)
                    .expect("owner checked above")
                    .expires_at = now + SESSION_OWNER_TTL;
                Ok(())
            }
            None => {
                let reservation = reservation.ok_or(SessionAuthError)?;
                state.owners.insert(
                    session_id.to_string(),
                    SessionOwner {
                        user_id,
                        expires_at: now + SESSION_OWNER_TTL,
                        _reservation: reservation,
                    },
                );
                Ok(())
            }
        }
    }

    pub async fn authorize(&self, session_id: &str, user_id: Uuid) -> Result<(), SessionAuthError> {
        let mut state = self.state.write().await;
        let now = Instant::now();
        let owner = state.owners.get_mut(session_id).ok_or(SessionAuthError)?;
        if owner.expires_at <= now {
            state.owners.remove(session_id);
            return Err(SessionAuthError);
        }
        if owner.user_id != user_id {
            return Err(SessionAuthError);
        }
        owner.expires_at = now + SESSION_OWNER_TTL;
        Ok(())
    }

    pub async fn remove(&self, session_id: &str) {
        self.state.write().await.owners.remove(session_id);
    }

    pub async fn reserve(&self, user_id: Uuid) -> Result<SessionReservation, SessionAuthError> {
        self.state
            .write()
            .await
            .owners
            .retain(|_, owner| owner.expires_at > Instant::now());
        let global = Arc::clone(&self.global)
            .try_acquire_owned()
            .map_err(|_| SessionAuthError)?;
        let user_semaphore = {
            let mut users = self.users.write().await;
            Arc::clone(
                users
                    .entry(user_id)
                    .or_insert_with(|| Arc::new(Semaphore::new(MAX_ACTIVE_SESSIONS_PER_USER))),
            )
        };
        let user = user_semaphore
            .try_acquire_owned()
            .map_err(|_| SessionAuthError)?;
        Ok(SessionReservation {
            _global: global,
            _user: user,
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SessionAuthError;

#[derive(Debug, Clone, Default)]
struct RequestAdmission {
    windows: Arc<RwLock<HashMap<Uuid, AdmissionWindow>>>,
}

#[derive(Debug, Clone, Copy)]
struct AdmissionWindow {
    started_at: Instant,
    requests: u32,
}

impl RequestAdmission {
    async fn allow(&self, user_id: Uuid) -> bool {
        let now = Instant::now();
        let mut windows = self.windows.write().await;
        windows.retain(|_, window| now.duration_since(window.started_at) < REQUEST_WINDOW);
        let window = windows.entry(user_id).or_insert(AdmissionWindow {
            started_at: now,
            requests: 0,
        });
        if window.requests >= MAX_REQUESTS_PER_USER_WINDOW {
            return false;
        }
        window.requests += 1;
        true
    }
}

#[derive(Debug, Clone)]
struct SseAdmission {
    global: Arc<Semaphore>,
    users: Arc<RwLock<HashMap<Uuid, Arc<Semaphore>>>>,
}

impl Default for SseAdmission {
    fn default() -> Self {
        Self {
            global: Arc::new(Semaphore::new(MAX_ACTIVE_SSE_STREAMS)),
            users: Arc::new(RwLock::new(HashMap::new())),
        }
    }
}

impl SseAdmission {
    async fn acquire(&self, user_id: Uuid) -> Option<Arc<SsePermit>> {
        let global = Arc::clone(&self.global).try_acquire_owned().ok()?;
        let user_semaphore = {
            let mut users = self.users.write().await;
            Arc::clone(
                users
                    .entry(user_id)
                    .or_insert_with(|| Arc::new(Semaphore::new(MAX_ACTIVE_SSE_STREAMS_PER_USER))),
            )
        };
        let user = user_semaphore.try_acquire_owned().ok()?;
        Some(Arc::new(SsePermit {
            _global: global,
            _user: user,
        }))
    }
}

#[derive(Debug)]
struct SsePermit {
    _global: OwnedSemaphorePermit,
    _user: OwnedSemaphorePermit,
}

#[derive(Clone)]
struct HttpAuthState {
    verifier: Arc<dyn HttpTokenVerifier>,
    sessions: SessionOwners,
    admission: RequestAdmission,
    sse_admission: SseAdmission,
}

#[derive(Clone)]
struct BoundaryState {
    allowed_hosts: Arc<[String]>,
    allowed_origins: Arc<[String]>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum HttpAuthError {
    Unauthorized,
    Unavailable,
}

trait HttpTokenVerifier: Send + Sync {
    fn verify<'a>(
        &'a self,
        token: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<McpRequestIdentity, HttpAuthError>> + Send + 'a>>;
}

impl HttpTokenVerifier for AuthService {
    fn verify<'a>(
        &'a self,
        token: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<McpRequestIdentity, HttpAuthError>> + Send + 'a>> {
        Box::pin(async move {
            self.verify_mcp_token(token)
                .await
                .map(|identity| McpRequestIdentity {
                    user_id: identity.user_id,
                    scopes: identity.scopes,
                })
                .map_err(|error| {
                    if matches!(error, DomainError::Internal(_)) {
                        HttpAuthError::Unavailable
                    } else {
                        HttpAuthError::Unauthorized
                    }
                })
        })
    }
}

pub fn build_router(
    server: CatalogMcpServer,
    auth_service: Arc<AuthService>,
    config: &HttpConfig,
) -> Router {
    let rmcp_config = StreamableHttpServerConfig::default()
        .with_stateful_mode(true)
        .with_json_response(false)
        .with_allowed_hosts(config.allowed_hosts.clone())
        .with_allowed_origins(config.allowed_origins.clone());
    let service: StreamableHttpService<CatalogMcpServer, LocalSessionManager> =
        StreamableHttpService::new(
            move || Ok(server.clone()),
            Arc::new(LocalSessionManager::default()),
            rmcp_config,
        );
    let verifier: Arc<dyn HttpTokenVerifier> = auth_service;
    let auth_state = HttpAuthState {
        verifier,
        sessions: SessionOwners::default(),
        admission: RequestAdmission::default(),
        sse_admission: SseAdmission::default(),
    };
    let boundary_state = BoundaryState {
        allowed_hosts: config.allowed_hosts.clone().into(),
        allowed_origins: config.allowed_origins.clone().into(),
    };
    let mcp = Router::new()
        .nest_service(&config.path, service)
        .layer(RequestBodyLimitLayer::new(MAX_MCP_BODY_BYTES))
        .layer(middleware::from_fn_with_state(
            auth_state,
            authenticate_http_request,
        ))
        .layer(middleware::from_fn_with_state(
            boundary_state,
            validate_http_boundary,
        ));

    Router::new().route("/health", get(health)).merge(mcp)
}

pub async fn serve_http(
    server: CatalogMcpServer,
    auth_service: Arc<AuthService>,
    config: HttpConfig,
) -> std::io::Result<()> {
    let listener = tokio::net::TcpListener::bind(config.bind).await?;
    tracing::info!(bind = %config.bind, path = %config.path, "Starting MCP Streamable HTTP server");
    axum::serve(listener, build_router(server, auth_service, &config))
        .with_graceful_shutdown(shutdown_signal())
        .await
}

async fn health() -> impl IntoResponse {
    Json(json!({"status": "ok"}))
}

async fn authenticate_http_request(
    State(state): State<HttpAuthState>,
    mut request: Request,
    next: Next,
) -> Response {
    let token = match bearer_token(request.headers()) {
        Ok(token) => token.to_string(),
        Err(_) => return authentication_error(StatusCode::UNAUTHORIZED),
    };
    let identity = match tokio::time::timeout(AUTH_TIMEOUT, state.verifier.verify(&token)).await {
        Ok(Ok(identity)) => identity,
        Ok(Err(HttpAuthError::Unavailable)) | Err(_) => {
            tracing::warn!("MCP authentication backend unavailable");
            return authentication_error(StatusCode::SERVICE_UNAVAILABLE);
        }
        Ok(Err(HttpAuthError::Unauthorized)) => {
            return authentication_error(StatusCode::UNAUTHORIZED);
        }
    };
    let user_id = identity.user_id;
    if !state.admission.allow(user_id).await {
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    }

    let session_id = request
        .headers()
        .get(SESSION_ID_HEADER)
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);
    if let Some(session_id) = session_id.as_deref()
        && state.sessions.authorize(session_id, user_id).await.is_err()
    {
        return StatusCode::NOT_FOUND.into_response();
    }

    let method = request.method().clone();
    let mut session_reservation = if method == Method::POST && session_id.is_none() {
        match state.sessions.reserve(user_id).await {
            Ok(reservation) => Some(reservation),
            Err(_) => return StatusCode::TOO_MANY_REQUESTS.into_response(),
        }
    } else {
        None
    };
    let stream_permit = if matches!(method, Method::GET | Method::POST) {
        match state.sse_admission.acquire(user_id).await {
            Some(permit) => Some(permit),
            None => return StatusCode::TOO_MANY_REQUESTS.into_response(),
        }
    } else {
        None
    };
    request.extensions_mut().insert(identity);
    let mut response = match tokio::time::timeout(REQUEST_TIMEOUT, next.run(request)).await {
        Ok(response) => response,
        Err(_) => return StatusCode::GATEWAY_TIMEOUT.into_response(),
    };

    let bind_result = if let Some(new_session_id) = response
        .headers()
        .get(SESSION_ID_HEADER)
        .and_then(|value| value.to_str().ok())
    {
        state
            .sessions
            .bind(new_session_id, user_id, session_reservation.take())
            .await
    } else {
        Ok(())
    };
    if bind_result.is_err() {
        return StatusCode::FORBIDDEN.into_response();
    }
    if method == Method::DELETE
        && response.status().is_success()
        && let Some(session_id) = session_id.as_deref()
    {
        state.sessions.remove(session_id).await;
    }
    if response_is_sse(&response)
        && let Some(permit) = stream_permit
    {
        hold_permit_until_body_drop(&mut response, permit);
    }
    response
}

fn response_is_sse(response: &Response) -> bool {
    response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value.starts_with("text/event-stream"))
}

fn hold_permit_until_body_drop(response: &mut Response, permit: Arc<SsePermit>) {
    let body = std::mem::replace(response.body_mut(), Body::empty());
    let stream = futures::stream::unfold(
        (body.into_data_stream(), permit),
        |(mut body, permit)| async move { body.next().await.map(|item| (item, (body, permit))) },
    );
    *response.body_mut() = Body::from_stream(stream);
}

async fn validate_http_boundary(
    State(state): State<BoundaryState>,
    request: Request,
    next: Next,
) -> Response {
    let host = request
        .headers()
        .get(header::HOST)
        .and_then(|value| value.to_str().ok());
    if !host.is_some_and(|host| host_allowed(host, &state.allowed_hosts)) {
        return StatusCode::BAD_REQUEST.into_response();
    }
    if let Some(origin) = request
        .headers()
        .get(header::ORIGIN)
        .and_then(|value| value.to_str().ok())
        && !state
            .allowed_origins
            .iter()
            .any(|allowed| allowed == origin)
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    next.run(request).await
}

fn host_allowed(host: &str, allowed_hosts: &[String]) -> bool {
    allowed_hosts.iter().any(|allowed| {
        host.eq_ignore_ascii_case(allowed)
            || authority_host(host).is_some_and(|host_only| host_only.eq_ignore_ascii_case(allowed))
    })
}

fn authority_host(authority: &str) -> Option<&str> {
    if let Some(rest) = authority.strip_prefix('[') {
        return rest.split_once(']').map(|(host, _)| host);
    }
    authority
        .rsplit_once(':')
        .filter(|(_, port)| port.chars().all(|c| c.is_ascii_digit()))
        .map(|(host, _)| host)
}

fn authentication_error(status: StatusCode) -> Response {
    let mut response = (
        status,
        Json(json!({
            "error": if status == StatusCode::UNAUTHORIZED {
                "unauthorized"
            } else {
                "authentication_unavailable"
            }
        })),
    )
        .into_response();
    if status == StatusCode::UNAUTHORIZED {
        response.headers_mut().insert(
            header::WWW_AUTHENTICATE,
            axum::http::HeaderValue::from_static("Bearer"),
        );
    }
    response
}

async fn shutdown_signal() {
    if let Err(error) = tokio::signal::ctrl_c().await {
        tracing::warn!(%error, "failed to install shutdown signal");
    }
}

#[cfg(test)]
mod tests {
    use std::{collections::HashMap, future::Future, pin::Pin, sync::Arc};

    use axum::{
        Extension, Router,
        body::Body,
        http::{HeaderMap, HeaderValue, Request, StatusCode, header::AUTHORIZATION},
        middleware,
        response::IntoResponse,
        routing::post,
    };
    use tower::ServiceExt;
    use uuid::Uuid;

    use application::tool_kernel::catalog::ToolScope;

    use super::{
        HttpAuthError, HttpAuthState, HttpTokenVerifier, SessionOwners, authenticate_http_request,
        bearer_token, hold_permit_until_body_drop,
    };
    use crate::adapter::McpRequestIdentity;

    struct FakeVerifier(HashMap<String, Uuid>);

    impl HttpTokenVerifier for FakeVerifier {
        fn verify<'a>(
            &'a self,
            token: &'a str,
        ) -> Pin<Box<dyn Future<Output = Result<McpRequestIdentity, HttpAuthError>> + Send + 'a>>
        {
            Box::pin(async move {
                self.0
                    .get(token)
                    .copied()
                    .map(|user_id| McpRequestIdentity {
                        user_id,
                        scopes: [ToolScope::MapsRead].into_iter().collect(),
                    })
                    .ok_or(HttpAuthError::Unauthorized)
            })
        }
    }

    fn protected_router(tokens: HashMap<String, Uuid>) -> Router {
        let state = HttpAuthState {
            verifier: Arc::new(FakeVerifier(tokens)),
            sessions: SessionOwners::default(),
            admission: super::RequestAdmission::default(),
            sse_admission: super::SseAdmission::default(),
        };
        Router::new()
            .route(
                "/mcp",
                post(
                    |Extension(identity): Extension<McpRequestIdentity>| async move {
                        (
                            [("mcp-session-id", "session-1")],
                            identity.user_id.to_string(),
                        )
                    },
                ),
            )
            .layer(middleware::from_fn_with_state(
                state,
                authenticate_http_request,
            ))
    }

    #[test]
    fn bearer_parser_accepts_one_non_empty_bearer_credential() {
        let mut headers = HeaderMap::new();
        headers.insert(
            AUTHORIZATION,
            HeaderValue::from_static("Bearer short-lived-token"),
        );

        assert_eq!(bearer_token(&headers), Ok("short-lived-token"));
    }

    #[test]
    fn bearer_parser_rejects_missing_wrong_or_ambiguous_credentials() {
        assert!(bearer_token(&HeaderMap::new()).is_err());

        let mut basic = HeaderMap::new();
        basic.insert(AUTHORIZATION, HeaderValue::from_static("Basic abc"));
        assert!(bearer_token(&basic).is_err());

        let mut empty = HeaderMap::new();
        empty.insert(AUTHORIZATION, HeaderValue::from_static("Bearer   "));
        assert!(bearer_token(&empty).is_err());

        let mut multiple = HeaderMap::new();
        multiple.append(AUTHORIZATION, HeaderValue::from_static("Bearer first"));
        multiple.append(AUTHORIZATION, HeaderValue::from_static("Bearer second"));
        assert!(bearer_token(&multiple).is_err());
    }

    #[tokio::test]
    async fn session_owner_rejects_cross_user_reuse_and_supports_cleanup() {
        let owners = SessionOwners::default();
        let alice = Uuid::new_v4();
        let bob = Uuid::new_v4();

        let reservation = owners.reserve(alice).await.expect("reserve");
        owners
            .bind("session-1", alice, Some(reservation))
            .await
            .expect("first bind");
        assert!(owners.authorize("session-1", alice).await.is_ok());
        assert!(owners.authorize("session-1", bob).await.is_err());
        assert!(owners.bind("session-1", bob, None).await.is_err());

        owners.remove("session-1").await;
        assert!(owners.authorize("session-1", alice).await.is_err());
    }

    #[tokio::test]
    async fn session_reservations_enforce_per_user_limit() {
        let owners = SessionOwners::default();
        let alice = Uuid::new_v4();
        let mut reservations = Vec::new();

        for _ in 0..super::MAX_ACTIVE_SESSIONS_PER_USER {
            reservations.push(owners.reserve(alice).await.expect("within user limit"));
        }
        assert!(owners.reserve(alice).await.is_err());

        reservations.pop();
        assert!(owners.reserve(alice).await.is_ok());
    }

    #[tokio::test]
    async fn sse_permit_is_held_by_response_body_until_drop() {
        let admission = super::SseAdmission::default();
        let alice = Uuid::new_v4();
        let mut permits = Vec::new();
        for _ in 1..super::MAX_ACTIVE_SSE_STREAMS_PER_USER {
            permits.push(admission.acquire(alice).await.expect("within user limit"));
        }
        let body_permit = admission.acquire(alice).await.expect("last user permit");
        let mut response = (
            [("content-type", "text/event-stream")],
            Body::from("data: test\n\n"),
        )
            .into_response();
        hold_permit_until_body_drop(&mut response, body_permit);

        assert!(admission.acquire(alice).await.is_none());
        drop(response);
        assert!(admission.acquire(alice).await.is_some());
    }

    #[tokio::test]
    async fn http_boundary_requires_bearer_and_binds_session_to_user() {
        let alice = Uuid::new_v4();
        let bob = Uuid::new_v4();
        let app = protected_router(HashMap::from([
            ("alice-token".into(), alice),
            ("bob-token".into(), bob),
        ]));

        let missing = app
            .clone()
            .oneshot(Request::post("/mcp").body(Body::empty()).expect("request"))
            .await
            .expect("response");
        assert_eq!(missing.status(), StatusCode::UNAUTHORIZED);
        assert_eq!(missing.headers()["www-authenticate"], "Bearer");

        let initialize = app
            .clone()
            .oneshot(
                Request::post("/mcp")
                    .header(AUTHORIZATION, "Bearer alice-token")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(initialize.status(), StatusCode::OK);
        assert_eq!(initialize.headers()["mcp-session-id"], "session-1");

        let stolen = app
            .oneshot(
                Request::post("/mcp")
                    .header(AUTHORIZATION, "Bearer bob-token")
                    .header("mcp-session-id", "session-1")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(stolen.status(), StatusCode::NOT_FOUND);
    }
}
