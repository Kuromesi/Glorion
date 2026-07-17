pub mod activity;
pub mod collab;
pub mod config;
pub mod error;
pub mod extractors;
pub mod middleware;
pub mod response;
pub mod routes;

use application::{
    admin_service::AdminService,
    ai_service::AiService,
    auth_service::AuthService,
    connection_service::ConnectionService,
    custom_model_service::CustomModelService,
    friend_service::FriendService,
    member_service::MemberService,
    plan_service::PlanService,
    point_service::PointService,
    ports::{MapProvider, WeatherProvider},
    profile_service::ProfileService,
    public_service::PublicService,
    route_service::RouteService,
    settings_service::SettingsService,
    undo_service::UndoService,
};
use axum::{
    Extension, Router,
    http::{HeaderName, HeaderValue, Method},
    routing::{delete, get, patch, post, put},
};
use collab::{CollabState, room::RoomManager};
use std::sync::Arc;
use tower_governor::GovernorLayer;
use tower_governor::governor::GovernorConfigBuilder;
use tower_governor::key_extractor::SmartIpKeyExtractor;
use tower_http::cors::{AllowHeaders, AllowMethods, AllowOrigin, CorsLayer};
use tower_http::services::ServeDir;
use tower_http::trace::TraceLayer;

/// Build an IP-based rate-limiting layer using `tower_governor`.
///
/// Uses `SmartIpKeyExtractor` so that nginx's `X-Forwarded-For` / `X-Real-IP`
/// headers are honored (falling back to peer IP when not present).
///
/// `rps` is the sustained **requests per second** to allow; `burst` is how many
/// requests may arrive at once before throttling. NOTE: tower_governor's builder
/// takes a *replenish period* (`per_second(n)` = "one token every n seconds"),
/// which is the inverse of a rate — so we convert rps → a per-token period of
/// `1000 / rps` milliseconds. Getting this wrong throttles far harder than
/// intended (e.g. `per_second(20)` = one token every 20s, not 20/s).
fn governor_layer(
    rps: u64,
    burst: u32,
) -> GovernorLayer<SmartIpKeyExtractor, ::governor::middleware::NoOpMiddleware> {
    // Clamp to a minimum of 1 so a misconfigured `RATE_LIMIT_*=0` degrades to the
    // strictest usable limit instead of crashing the server at `finish()`.
    if rps == 0 || burst == 0 {
        tracing::warn!(
            rps,
            burst,
            "rate-limit value of 0 is invalid; clamping to 1 (strictest limit)"
        );
    }
    let rps = rps.max(1);
    let burst = burst.max(1);
    // One token every 1000/rps ms (≥1ms). rps=20 → 50ms; rps=1 → 1000ms.
    let period_ms = (1000 / rps).max(1);
    let config = Arc::new(
        GovernorConfigBuilder::default()
            .per_millisecond(period_ms)
            .burst_size(burst)
            .key_extractor(SmartIpKeyExtractor)
            .finish()
            .expect("valid governor config: period and burst must be > 0"),
    );
    GovernorLayer { config }
}

#[allow(clippy::too_many_arguments)]
pub fn create_router(
    auth_service: Arc<AuthService>,
    activity_tracker: Arc<activity::ActivityTracker>,
    plan_service: Arc<PlanService>,
    map_provider: Arc<dyn MapProvider>,
    point_service: Arc<PointService>,
    connection_service: Arc<ConnectionService>,
    route_service: Arc<RouteService>,
    member_service: Arc<MemberService>,
    friend_service: Arc<FriendService>,
    profile_service: Arc<ProfileService>,
    public_service: Arc<PublicService>,
    settings_service: Arc<SettingsService>,
    ai_service: Arc<AiService>,
    memory_service: Arc<application::memory_service::MemoryService>,
    weather_provider: Arc<dyn WeatherProvider>,
    custom_model_service: Arc<CustomModelService>,
    admin_service: Arc<AdminService>,
    undo_service: Arc<UndoService>,
    frontend_url: String,
    rate_limit: config::RateLimitConfig,
    uploads: config::UploadsConfig,
) -> Router {
    // `frontend_url` may be a comma-separated list so one deployment can serve
    // apex + www + preview origins. Each entry must be a valid Origin header value.
    fn parse_allowed_origins(raw: &str) -> Vec<HeaderValue> {
        let origins: Vec<HeaderValue> = raw
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| {
                s.parse::<HeaderValue>()
                    .unwrap_or_else(|_| panic!("invalid FRONTEND_URL origin: {s}"))
            })
            .collect();
        assert!(
            !origins.is_empty(),
            "FRONTEND_URL must contain at least one origin"
        );
        origins
    }

    // Rate limits come from AppConfig (config.toml, env-overridable).
    let auth_routes = Router::new()
        .route("/register", post(routes::auth::register))
        .route("/login", post(routes::auth::login))
        .route("/mcp-token", post(routes::auth::issue_mcp_token))
        .layer(governor_layer(
            rate_limit.auth_per_sec,
            rate_limit.auth_burst,
        ))
        .with_state(auth_service.clone());

    let user_routes = Router::new()
        .route("/me", get(routes::auth::me).patch(routes::auth::update_me))
        .with_state(auth_service.clone());
    let avatar_body_limit = uploads.max_file_bytes.saturating_add(64 * 1024);
    let avatar_routes = Router::new()
        .route("/", post(routes::uploads::upload_avatar))
        .layer(axum::extract::DefaultBodyLimit::max(avatar_body_limit))
        .with_state(auth_service.clone());

    let plan_service_for_collab = plan_service.clone();
    let auth_service_for_collab = auth_service.clone();
    let room_manager = Arc::new(RoomManager::new());

    let plan_routes = Router::new()
        .route(
            "/",
            post(routes::plans::create_plan).get(routes::plans::list_plans),
        )
        .route(
            "/{plan_id}",
            get(routes::plans::get_plan)
                .patch(routes::plans::update_plan)
                .delete(routes::plans::delete_plan),
        )
        .with_state(plan_service);

    let map_routes = Router::new()
        .route("/places/search", get(routes::map::search_places))
        .route("/poi/{poi_id}", get(routes::map::poi_detail))
        .route("/geocode", get(routes::map::geocode))
        .route("/reverse-geocode", get(routes::map::reverse_geocode))
        .with_state(map_provider);

    let point_service_clone = point_service.clone();
    let point_service_for_photos = point_service.clone();
    let point_service_for_collab = point_service.clone();

    let point_routes = Router::new()
        .route(
            "/",
            post(routes::points::add_point).get(routes::points::list_points),
        )
        .route("/batch", post(routes::points::add_points))
        .route(
            "/{point_id}",
            patch(routes::points::update_point).delete(routes::points::delete_point),
        )
        .with_state(point_service);

    let point_order_route = Router::new()
        .route("/", put(routes::points::reorder_points))
        .with_state(point_service_clone);

    let photo_routes = Router::new()
        .route("/", post(routes::uploads::upload_point_photos))
        .with_state(point_service_for_photos);

    let connection_service_for_collab = connection_service.clone();

    let connection_routes = Router::new()
        .route(
            "/",
            post(routes::connections::add_connection).get(routes::connections::list_connections),
        )
        .route(
            "/{connection_id}",
            patch(routes::connections::update_connection)
                .delete(routes::connections::delete_connection),
        )
        .with_state(connection_service);

    let route_routes = Router::new()
        .route("/calculate", post(routes::routes::calculate_route))
        .route("/segment", post(routes::routes::calculate_segment))
        .route("/", get(routes::routes::get_routes))
        .with_state(route_service);

    let member_routes = Router::new()
        .route("/", post(routes::members::invite_member))
        .route("/", get(routes::members::list_members))
        .route("/collaborators", get(routes::members::list_collaborators))
        .route("/{member_id}", patch(routes::members::update_member))
        .route("/{member_id}", delete(routes::members::remove_member))
        .with_state(Arc::new(routes::members::MemberRouteState {
            service: member_service,
            room_manager: room_manager.clone(),
        }));

    let friend_state = Arc::new(routes::friends::FriendRouteState {
        service: friend_service,
    });
    let friend_post_routes = Router::new()
        .route("/", post(routes::friends::send_request))
        .layer(governor_layer(1, 5));
    let friend_routes = Router::new()
        .route("/", get(routes::friends::list_friends))
        .route("/requests", get(routes::friends::list_requests))
        .route("/suggestions", get(routes::friends::suggestions))
        .route("/feed", get(routes::friends::feed))
        .route(
            "/{id}",
            patch(routes::friends::respond).delete(routes::friends::remove),
        )
        .merge(friend_post_routes)
        .with_state(friend_state.clone());
    let user_search_routes = Router::new()
        .route("/search", get(routes::friends::search_users))
        .layer(governor_layer(2, 10))
        .with_state(friend_state.clone());
    let me_friend_routes = Router::new()
        .route("/friend-code", get(routes::friends::friend_code))
        .route(
            "/friend-code/rotate",
            post(routes::friends::rotate_friend_code),
        )
        .with_state(friend_state);

    let profile_routes = Router::new()
        .route("/{id}/profile", get(routes::users::get_user_profile))
        .route("/{id}/plans", get(routes::users::list_user_plans))
        .with_state(profile_service);

    let public_service_clone = public_service.clone();

    let public_routes = Router::new()
        .route("/plans", get(routes::public::list_public_plans))
        .route("/plans/{plan_id}", get(routes::public::get_public_plan))
        .route(
            "/plans/{plan_id}/points",
            get(routes::public::list_public_plan_points),
        )
        .route(
            "/plans/{plan_id}/comments",
            get(routes::public::list_comments),
        )
        .with_state(public_service);

    let review_routes = Router::new()
        .route("/{plan_id}/ratings", post(routes::public::rate_plan))
        .route("/{plan_id}/comments", post(routes::public::add_comment))
        .route(
            "/{plan_id}/comments/{comment_id}",
            delete(routes::public::delete_comment),
        )
        .with_state(public_service_clone);

    let settings_service_clone = settings_service.clone();

    let ai_model_routes = Router::new()
        .route("/models", get(routes::settings::list_models))
        .with_state(settings_service);

    let ai_chat_routes = Router::new()
        .route(
            "/conversations",
            post(routes::ai::create_conversation).get(routes::ai::list_conversations),
        )
        .route(
            "/conversations/{conversation_id}",
            get(routes::ai::get_conversation).delete(routes::ai::delete_conversation),
        )
        .route(
            "/conversations/{conversation_id}/messages/stream",
            post(routes::ai::send_message_stream),
        )
        .route("/plan-title", post(routes::ai::generate_plan_title))
        .with_state(ai_service);

    let memory_routes = Router::new()
        .route(
            "/travel-profile",
            get(routes::memory::get_profile).put(routes::memory::put_profile),
        )
        .route(
            "/memories",
            get(routes::memory::list_memories).post(routes::memory::create_memory),
        )
        .route(
            "/memories/{id}",
            axum::routing::patch(routes::memory::update_memory)
                .delete(routes::memory::delete_memory),
        )
        .with_state(memory_service);

    let user_settings_routes = Router::new()
        .route(
            "/me/settings",
            get(routes::settings::get_settings).patch(routes::settings::update_settings),
        )
        .with_state(settings_service_clone);

    let weather_routes = Router::new()
        .route("/", get(routes::weather::get_weather))
        .with_state(weather_provider);

    let custom_model_routes = Router::new()
        .route(
            "/",
            get(routes::custom_models::list_custom_models)
                .post(routes::custom_models::create_custom_model),
        )
        .route(
            "/{id}",
            patch(routes::custom_models::update_custom_model)
                .delete(routes::custom_models::delete_custom_model),
        )
        .with_state(custom_model_service);

    let admin_routes = Router::new()
        .route("/stats", get(routes::admin::stats))
        .route("/users", get(routes::admin::list_users))
        .route("/users/{id}", patch(routes::admin::update_user))
        .route("/users/{id}/approve", post(routes::admin::approve_user))
        .route("/users/{id}/reject", post(routes::admin::reject_user))
        .route(
            "/settings",
            get(routes::admin::get_settings).patch(routes::admin::update_settings),
        )
        .route("/audit-logs", get(routes::admin::list_audit_logs))
        .route(
            "/app-logs",
            get(routes::admin::list_app_logs).delete(routes::admin::flush_app_logs),
        )
        .with_state(admin_service);

    let api = Router::new()
        .nest("/api/v1/auth", auth_routes)
        .nest("/api/v1/users", user_routes)
        .nest("/api/v1/users/me/avatar", avatar_routes)
        .nest("/api/v1/users", profile_routes)
        .nest("/api/v1/plans", plan_routes)
        .nest("/api/v1/map", map_routes)
        .nest("/api/v1/plans/{plan_id}/points", point_routes)
        .nest("/api/v1/plans/{plan_id}/point-order", point_order_route)
        .nest(
            "/api/v1/plans/{plan_id}/points/{point_id}/photos",
            photo_routes,
        )
        .nest("/api/v1/plans/{plan_id}/connections", connection_routes)
        .nest("/api/v1/plans/{plan_id}/routes", route_routes)
        .nest("/api/v1/plans/{plan_id}/members", member_routes)
        .nest("/api/v1/friends", friend_routes)
        .nest("/api/v1/users", user_search_routes)
        .nest("/api/v1/me", me_friend_routes)
        .nest("/api/v1/public", public_routes)
        .nest("/api/v1/plans", review_routes)
        .nest("/api/v1/ai", ai_model_routes.merge(ai_chat_routes))
        .nest("/api/v1/ai/custom-models", custom_model_routes)
        .nest("/api/v1/memory", memory_routes)
        .nest("/api/v1/weather", weather_routes)
        .nest("/api/v1/users", user_settings_routes)
        .nest("/api/v1/admin", admin_routes)
        .nest_service("/uploads", ServeDir::new("./data/uploads"))
        .layer(axum::extract::DefaultBodyLimit::max(uploads.max_body_bytes))
        .layer(Extension(uploads))
        .layer(Extension(activity_tracker.clone()))
        .layer(Extension(auth_service))
        .layer(governor_layer(
            rate_limit.global_per_sec,
            rate_limit.global_burst,
        ))
        .layer(TraceLayer::new_for_http())
        .layer(
            CorsLayer::new()
                .allow_origin(AllowOrigin::list(parse_allowed_origins(&frontend_url)))
                .allow_methods(AllowMethods::list(vec![
                    Method::GET,
                    Method::POST,
                    Method::PUT,
                    Method::PATCH,
                    Method::DELETE,
                ]))
                .allow_headers(AllowHeaders::list(vec![
                    HeaderName::from_static("authorization"),
                    HeaderName::from_static("content-type"),
                ])),
        );

    // Collaborative-editing WebSocket. Kept outside the `api` block's governor
    // layer: a long-lived socket upgrade is one request, so per-request rate
    // limiting doesn't apply, and SmartIpKeyExtractor would reject the upgrade
    // for the same keyless-request reason as /health.
    let collab_state = Arc::new(CollabState {
        room_manager,
        op_handler: Arc::new(collab::handler::OpHandler::new(
            point_service_for_collab.clone(),
            connection_service_for_collab.clone(),
            plan_service_for_collab.clone(),
        )),
        auth_service: auth_service_for_collab,
        activity_tracker,
        plan_service: plan_service_for_collab,
        point_service: point_service_for_collab,
        connection_service: connection_service_for_collab,
        undo_service,
        connection_limit: Arc::new(tokio::sync::Semaphore::new(collab::MAX_COLLAB_CONNECTIONS)),
        handshake_limit: Arc::new(collab::HandshakeRateLimiter::collab_default()),
        per_ip_limit: Arc::new(collab::PerIpAdmission::new()),
    });
    let collab_routes = Router::new()
        .route("/plans/{plan_id}/collab", get(collab::ws_handler))
        .with_state(collab_state);

    // /health must sit OUTSIDE the governor layer. The deploy healthcheck curls it
    // from inside the container with no X-Forwarded-For, and SmartIpKeyExtractor
    // returns 500 ("Unable To Extract Key") on a keyless request. Merging the route
    // after the layers are applied exempts it from rate limiting entirely.
    Router::new()
        .route("/health", get(|| async { "ok" }))
        .merge(api)
        .merge(collab_routes)
}
