use application::{
    ai_service::{
        DEFAULT_LLM_CONTEXT_WINDOW, LlmApiFormat, LlmProviderConfig, resolve_context_window,
    },
    auth_service::AuthService,
    connection_service::ConnectionService,
    friend_service::FriendService,
    member_service::MemberService,
    memory_service::MemoryService,
    plan_service::PlanService,
    point_service::PointService,
    public_service::PublicService,
    route_service::RouteService,
    settings_service::SettingsService,
    undo_service::UndoService,
};
use domain::user_settings::AvailableModel;
use infrastructure::{
    ai_usage_repo::PgAiUsageRepository, amap_provider::AMapProvider,
    bailian_provider::BailianSearchProvider, comment_repo::PgCommentRepository,
    connection_repo::PgConnectionRepository, custom_model_repo::PgCustomModelRepository, db,
    friend_repo::PgFriendRepository, member_repo::PgMemberRepository,
    memory_repo::PgMemoryRepository, memory_search::KeywordMemorySearch,
    open_meteo_provider::OpenMeteoProvider, openweathermap_provider::OpenWeatherMapProvider,
    operation_log_repo::PgOperationLogRepository, plan_repo::PgPlanRepository,
    point_repo::PgPointRepository, rating_repo::PgRatingRepository, route_repo::PgRouteRepository,
    settings_repo::PgSettingsRepository, tavily_provider::TavilyProvider,
    travel_profile_repo::PgTravelProfileRepository, undo_tx_repo::PgUndoTxRepository,
    user_repo::PgUserRepository,
};
use std::collections::HashMap;
use std::sync::Arc;
use tracing_subscriber::Layer;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

async fn bootstrap_admin(
    user_repo: &infrastructure::user_repo::PgUserRepository,
    admin_repo: &infrastructure::admin_repo::PgAdminRepository,
    cfg: &api_server::config::AdminConfig,
) {
    use application::ports::{AdminRepository, UserRepository};
    use domain::user::{ROLE_ADMIN, STATUS_ACTIVE};

    let password = std::env::var("ADMIN_PASSWORD")
        .expect("ADMIN_PASSWORD must be set when [admin] is configured");

    match user_repo
        .find_by_email(&cfg.email)
        .await
        .expect("admin lookup failed")
    {
        Some(existing) => {
            // Idempotent: ensure the configured account is an active admin.
            if existing.role != ROLE_ADMIN || existing.status != STATUS_ACTIVE {
                admin_repo
                    .update_user_role_status(existing.id, Some(ROLE_ADMIN), Some(STATUS_ACTIVE))
                    .await
                    .expect("failed to enforce admin role");
            }
            tracing::info!(email = %cfg.email, "admin account present");
        }
        None => {
            use argon2::password_hash::{SaltString, rand_core::OsRng};
            use argon2::{Argon2, PasswordHasher};
            let salt = SaltString::generate(&mut OsRng);
            let hash = Argon2::default()
                .hash_password(password.as_bytes(), &salt)
                .expect("admin password hashing failed")
                .to_string();
            let created = user_repo
                .create(&cfg.email, &hash, &cfg.display_name, STATUS_ACTIVE)
                .await
                .expect("failed to create admin");
            admin_repo
                .update_user_role_status(created.id, Some(ROLE_ADMIN), Some(STATUS_ACTIVE))
                .await
                .expect("failed to set admin role");
            tracing::info!(email = %cfg.email, "admin account created");
        }
    }
}

#[tokio::main]
async fn main() {
    dotenvy::dotenv().ok();

    // App log ring buffer — must be created before tracing init so it captures events from startup.
    let app_log_buffer = infrastructure::app_log_buffer::AppLogBuffer::new(2000);

    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "api_server=info,tower_http=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .with(
            app_log_buffer
                .clone()
                .with_filter(tracing_subscriber::filter::LevelFilter::INFO),
        )
        .init();

    let database_url = std::env::var("DATABASE_URL").expect("DATABASE_URL must be set");
    let jwt_secret = std::env::var("JWT_SECRET").expect("JWT_SECRET must be set");
    assert!(
        jwt_secret.len() >= 32,
        "JWT_SECRET must be at least 32 characters (generate with `openssl rand -hex 32`)"
    );
    let frontend_url =
        std::env::var("FRONTEND_URL").unwrap_or_else(|_| "http://localhost:5173".into());

    // Runtime config: defaults < config.toml (CONFIG_PATH) < env overrides.
    let config = api_server::config::load_config();

    let pool = db::create_pool(&database_url)
        .await
        .expect("Failed to connect to database");

    sqlx::migrate!("../migration/migrations")
        .run(&pool)
        .await
        .expect("Failed to run migrations");

    tracing::info!("Migrations applied successfully");

    let user_repo = Arc::new(PgUserRepository::new(pool.clone()));
    let activity_tracker = Arc::new(api_server::activity::ActivityTracker::new(
        user_repo.clone(),
    ));
    let system_settings_repo = Arc::new(
        infrastructure::system_settings_repo::PgSystemSettingsRepository::new(pool.clone()),
    );
    let plan_repo: Arc<PgPlanRepository> = Arc::new(PgPlanRepository::new(pool.clone()));
    let point_repo: Arc<PgPointRepository> = Arc::new(PgPointRepository::new(pool.clone()));
    let route_repo = Arc::new(PgRouteRepository::new(pool.clone()));
    let member_repo = Arc::new(PgMemberRepository::new(pool.clone()));

    let admin_repo = Arc::new(infrastructure::admin_repo::PgAdminRepository::new(
        pool.clone(),
    ));
    let audit_log_repo = Arc::new(infrastructure::audit_log_repo::PgAuditLogRepository::new(
        pool.clone(),
    ));

    // Bootstrap the configured admin (identity in config.toml, password in env).
    if let Some(admin_cfg) = &config.admin {
        bootstrap_admin(&PgUserRepository::new(pool.clone()), &admin_repo, admin_cfg).await;
    }

    // Read-only config snapshot for the admin UI (secrets masked to hints).
    fn mask_hint(raw: &str) -> String {
        let s = raw.trim();
        if s.is_empty() {
            return "(未设置)".into();
        }
        let tail: String = s
            .chars()
            .rev()
            .take(4)
            .collect::<String>()
            .chars()
            .rev()
            .collect();
        format!("••••{tail}")
    }
    let admin_config_snapshot = application::admin_service::AdminConfigSnapshot {
        ai_daily_limit: config.ai.daily_limit,
        default_model: config.models.default_model.clone(),
        fast_model: config
            .models
            .fast_model
            .clone()
            .unwrap_or_else(|| config.models.default_model.clone()),
        api_format: config.models.api_format.clone(),
        rate_limit_auth_per_sec: config.rate_limit.auth_per_sec,
        rate_limit_auth_burst: config.rate_limit.auth_burst,
        rate_limit_global_per_sec: config.rate_limit.global_per_sec,
        rate_limit_global_burst: config.rate_limit.global_burst,
        uploads_max_files: config.uploads.max_files,
        uploads_max_file_bytes: config.uploads.max_file_bytes,
        uploads_max_body_bytes: config.uploads.max_body_bytes,
        auth_access_token_ttl_secs: config.auth.access_token_ttl_secs,
        models: config
            .models
            .list
            .iter()
            .map(|m| application::admin_service::AdminModelInfo {
                id: m.id.clone(),
                name: m.name.clone(),
                provider: m.provider.clone(),
            })
            .collect(),
        secret_hints: vec![
            application::admin_service::AdminSecretHint {
                label: "LLM_API_KEY".into(),
                hint: mask_hint(&std::env::var("LLM_API_KEY").unwrap_or_default()),
            },
            application::admin_service::AdminSecretHint {
                label: "LLM_BASE_URL".into(),
                hint: std::env::var("LLM_BASE_URL").unwrap_or_else(|_| "(未设置)".into()),
            },
            application::admin_service::AdminSecretHint {
                label: "AMAP_WEB_SERVICE_KEY".into(),
                hint: mask_hint(&std::env::var("AMAP_WEB_SERVICE_KEY").unwrap_or_default()),
            },
        ],
    };

    let admin_service = Arc::new(application::admin_service::AdminService::new(
        admin_repo.clone(),
        system_settings_repo.clone(),
        audit_log_repo,
        Arc::new(app_log_buffer.clone()),
        admin_config_snapshot,
    ));

    let amap_key = std::env::var("AMAP_WEB_SERVICE_KEY").unwrap_or_default();
    let map_provider: Arc<dyn application::ports::MapProvider> =
        Arc::new(AMapProvider::new(amap_key));

    let weather_provider: Arc<dyn application::ports::WeatherProvider> =
        match std::env::var("WEATHER_PROVIDER").as_deref() {
            Ok("openweathermap") => {
                let key = std::env::var("WEATHER_API_KEY").unwrap_or_default();
                Arc::new(OpenWeatherMapProvider::new(key))
            }
            _ => Arc::new(OpenMeteoProvider::new()),
        };

    let search_provider: Arc<dyn application::ports::WebSearchProvider> =
        match config.search.provider.as_str() {
            "bailian" => Arc::new(BailianSearchProvider::new(
                std::env::var("BAILIAN_API_KEY").unwrap_or_default(),
            )),
            _ => Arc::new(TavilyProvider::new(
                std::env::var("TAVILY_API_KEY").unwrap_or_default(),
            )),
        };

    let auth_service = Arc::new(AuthService::new(
        user_repo.clone(),
        system_settings_repo.clone(),
        jwt_secret,
        config.auth.access_token_ttl_secs,
    ));
    let plan_service = Arc::new(PlanService::new(plan_repo.clone(), member_repo.clone()));
    let connection_repo = Arc::new(PgConnectionRepository::new(pool.clone()));
    let point_service = Arc::new(PointService::new(
        point_repo.clone(),
        plan_repo.clone(),
        member_repo.clone(),
        connection_repo.clone(),
    ));
    let connection_service = Arc::new(ConnectionService::new(
        connection_repo,
        plan_repo.clone(),
        member_repo.clone(),
    ));
    // UndoService needs its own handles to the op-log and entity repos. The
    // original Arcs above were moved into PointService / ConnectionService, so we
    // construct fresh ones from the shared pool — same DB, independent ownership.
    let undo_service = Arc::new(UndoService::new(
        Arc::new(PgOperationLogRepository::new(pool.clone())),
        Arc::new(PgUndoTxRepository::new(pool.clone())),
        plan_repo.clone(),
        member_repo.clone(),
    ));
    let route_service = Arc::new(RouteService::new(
        route_repo,
        plan_repo.clone(),
        point_repo.clone(),
        map_provider.clone(),
        member_repo.clone(),
    ));
    let rating_repo = Arc::new(PgRatingRepository::new(pool.clone()));
    let comment_repo = Arc::new(PgCommentRepository::new(pool.clone()));

    let friend_repo = Arc::new(PgFriendRepository::new(pool.clone()));
    // ProfileService needs user_repo, plan_repo, friend_repo — all of which are
    // about to be moved into FriendService / PublicService below. Clone them here
    // so we don't have to reconstruct or fabricate a second pool.
    let profile_service = Arc::new(application::profile_service::ProfileService::new(
        user_repo.clone(),
        plan_repo.clone(),
        friend_repo.clone(),
    ));
    let member_service = Arc::new(MemberService::new(
        member_repo,
        plan_repo.clone(),
        user_repo.clone(),
        friend_repo.clone(),
    ));
    let friend_service = Arc::new(FriendService::new(
        friend_repo.clone(),
        user_repo,
        frontend_url.clone(),
    ));
    let public_service = Arc::new(PublicService::new(
        plan_repo,
        point_repo.clone(),
        rating_repo,
        comment_repo,
        friend_repo,
    ));

    let settings_repo = Arc::new(PgSettingsRepository::new(pool.clone()));

    let custom_model_repo = Arc::new(PgCustomModelRepository::new(pool.clone()));
    let api_key_secret = std::env::var("API_KEY_SECRET").expect("API_KEY_SECRET must be set");
    let encryption_key = domain::crypto::derive_key_from_hex(&api_key_secret)
        .expect("API_KEY_SECRET must be a valid 64-char hex string");
    let custom_model_service =
        Arc::new(application::custom_model_service::CustomModelService::new(
            custom_model_repo,
            encryption_key,
        ));

    let models_config = &config.models;

    // Display-only model list for the frontend/settings (never carries secrets).
    let available_models: Vec<AvailableModel> = models_config
        .list
        .iter()
        .map(|m| AvailableModel {
            id: m.id.clone(),
            name: m.name.clone(),
            provider: m.provider.clone(),
            description: m.description.clone(),
            tags: m.tags.clone(),
            is_default: false,
            is_custom: false,
        })
        .collect();
    let settings_service = Arc::new(SettingsService::new(
        settings_repo,
        available_models,
        models_config.default_model.clone(),
        custom_model_service.clone(),
    ));

    let conversation_repo =
        Arc::new(infrastructure::conversation_repo::PgConversationRepository::new(pool.clone()));
    let message_repo = Arc::new(infrastructure::message_repo::PgMessageRepository::new(
        pool.clone(),
    ));

    // Global LLM defaults; each model may override via config.toml [models].
    let llm_api_key = std::env::var("LLM_API_KEY").unwrap_or_default();
    let llm_base_url = std::env::var("LLM_BASE_URL").ok().filter(|s| !s.is_empty());
    let llm_max_tokens = std::env::var("LLM_MAX_TOKENS")
        .ok()
        .and_then(|s| s.parse::<u64>().ok())
        .filter(|n| *n > 0)
        .unwrap_or(4096);

    // Resolve a per-model provider config, so models of different providers can
    // coexist. Unset per-model fields fall back to the global defaults above.
    let mut llm_providers: HashMap<String, LlmProviderConfig> = HashMap::new();
    for m in &models_config.list {
        let format =
            LlmApiFormat::from_config(m.api_format.as_deref().unwrap_or(&models_config.api_format));
        let api_key = m
            .api_key_env
            .as_ref()
            .and_then(|env| std::env::var(env).ok())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| llm_api_key.clone());
        let base_url = m
            .base_url
            .clone()
            .filter(|s| !s.is_empty())
            .or_else(|| llm_base_url.clone());
        let max_tokens = m.max_tokens.filter(|n| *n > 0).unwrap_or(llm_max_tokens);
        let context_window = resolve_context_window(m.context_window);
        llm_providers.insert(
            m.id.clone(),
            LlmProviderConfig {
                format,
                api_key,
                base_url,
                max_tokens,
                context_window,
            },
        );
    }
    let default_provider = LlmProviderConfig {
        format: LlmApiFormat::from_config(&models_config.api_format),
        api_key: llm_api_key,
        base_url: llm_base_url,
        max_tokens: llm_max_tokens,
        context_window: DEFAULT_LLM_CONTEXT_WINDOW,
    };

    let ai_usage_repo = Arc::new(PgAiUsageRepository::new(pool.clone()));
    let ai_daily_limit = config.ai.daily_limit;

    let travel_profile_repo = Arc::new(PgTravelProfileRepository::new(pool.clone()));
    let memory_repo = Arc::new(PgMemoryRepository::new(pool.clone()));
    let memory_search = Arc::new(KeywordMemorySearch::new(pool.clone()));
    let memory_service = Arc::new(MemoryService::new(
        travel_profile_repo,
        memory_repo,
        memory_search,
    ));
    let ai_service = Arc::new(application::ai_service::AiService::new(
        conversation_repo,
        message_repo,
        point_service.clone(),
        route_service.clone(),
        map_provider.clone(),
        weather_provider.clone(),
        search_provider,
        settings_service.clone(),
        plan_service.clone(),
        custom_model_service.clone(),
        ai_usage_repo,
        ai_daily_limit,
        models_config.default_model.clone(),
        models_config
            .fast_model
            .clone()
            .unwrap_or_else(|| models_config.default_model.clone()),
        llm_providers,
        default_provider,
        memory_service.clone(),
    ));

    let app = api_server::create_router(
        auth_service,
        activity_tracker,
        plan_service,
        map_provider,
        point_service,
        connection_service,
        route_service,
        member_service,
        friend_service,
        profile_service,
        public_service,
        settings_service,
        ai_service,
        memory_service,
        weather_provider,
        custom_model_service,
        admin_service,
        undo_service,
        frontend_url,
        config.rate_limit.clone(),
        config.uploads.clone(),
    );

    let listener = tokio::net::TcpListener::bind("0.0.0.0:3000").await.unwrap();
    tracing::info!("listening on {}", listener.local_addr().unwrap());
    // ConnectInfo gives tower_governor's SmartIpKeyExtractor a peer-IP fallback for
    // direct requests that carry no X-Forwarded-For / X-Real-IP header (e.g. local
    // calls and the container healthcheck), instead of failing key extraction.
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<std::net::SocketAddr>(),
    )
    .await
    .unwrap();
}
