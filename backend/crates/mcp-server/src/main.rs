use std::sync::Arc;

use application::{
    auth_service::AuthService, memory_service::MemoryService, plan_service::PlanService,
    point_service::PointService, route_service::RouteService, tool_kernel::runtime::ToolRuntime,
};
use infrastructure::{
    amap_provider::AMapProvider, bailian_provider::BailianSearchProvider,
    connection_repo::PgConnectionRepository, db, member_repo::PgMemberRepository,
    memory_repo::PgMemoryRepository, memory_search::KeywordMemorySearch,
    open_meteo_provider::OpenMeteoProvider, plan_repo::PgPlanRepository,
    point_repo::PgPointRepository, route_repo::PgRouteRepository,
    system_settings_repo::PgSystemSettingsRepository, tavily_provider::TavilyProvider,
    travel_profile_repo::PgTravelProfileRepository, user_repo::PgUserRepository,
};
use mcp_server::{
    adapter::CatalogMcpServer,
    config::{McpConfig, TransportMode},
    http_transport::serve_http,
};
use rmcp::ServiceExt;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

#[tokio::main]
async fn main() {
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "mcp_server=debug".into()),
        )
        .with(tracing_subscriber::fmt::layer().with_writer(std::io::stderr))
        .init();

    let database_url = std::env::var("DATABASE_URL").expect("DATABASE_URL must be set");
    let jwt_secret = std::env::var("JWT_SECRET").expect("JWT_SECRET must be set");
    assert!(
        jwt_secret.len() >= 32,
        "JWT_SECRET must be at least 32 characters (generate with `openssl rand -hex 32`)"
    );

    let pool = db::create_pool(&database_url)
        .await
        .expect("Failed to connect to database");

    let user_repo = Arc::new(PgUserRepository::new(pool.clone()));
    let system_settings_repo = Arc::new(PgSystemSettingsRepository::new(pool.clone()));
    let plan_repo = Arc::new(PgPlanRepository::new(pool.clone()));
    let point_repo = Arc::new(PgPointRepository::new(pool.clone()));
    let route_repo = Arc::new(PgRouteRepository::new(pool.clone()));

    let amap_key = std::env::var("AMAP_WEB_SERVICE_KEY").unwrap_or_default();
    let map_provider: Arc<dyn application::ports::MapProvider> =
        Arc::new(AMapProvider::new(amap_key));
    let weather_provider: Arc<dyn application::ports::WeatherProvider> =
        Arc::new(OpenMeteoProvider::new());
    let search_provider: Arc<dyn application::ports::WebSearchProvider> =
        match std::env::var("SEARCH_PROVIDER")
            .unwrap_or_else(|_| "tavily".into())
            .as_str()
        {
            "bailian" => Arc::new(BailianSearchProvider::new(
                std::env::var("BAILIAN_API_KEY").unwrap_or_default(),
            )),
            _ => Arc::new(TavilyProvider::new(
                std::env::var("TAVILY_API_KEY").unwrap_or_default(),
            )),
        };

    // The MCP server only verifies tokens (TTL is unused here); keep it in sync
    // with the API server's default via the same env override.
    let access_token_ttl = std::env::var("AUTH_ACCESS_TOKEN_TTL_SECS")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(900);
    let auth_service = Arc::new(AuthService::new(
        user_repo,
        system_settings_repo,
        jwt_secret,
        access_token_ttl,
    ));
    let member_repo = Arc::new(PgMemberRepository::new(pool.clone()));
    let connection_repo = Arc::new(PgConnectionRepository::new(pool.clone()));
    let plan_service = Arc::new(PlanService::new(plan_repo.clone(), member_repo.clone()));
    let point_service = Arc::new(PointService::new(
        point_repo.clone(),
        plan_repo.clone(),
        member_repo.clone(),
        connection_repo,
    ));
    let route_service = Arc::new(RouteService::new(
        route_repo,
        plan_repo,
        point_repo,
        map_provider.clone(),
        member_repo,
    ));
    let travel_profile_repo = Arc::new(PgTravelProfileRepository::new(pool.clone()));
    let memory_repo = Arc::new(PgMemoryRepository::new(pool.clone()));
    let memory_search = Arc::new(KeywordMemorySearch::new(pool.clone()));
    let memory_service = Arc::new(MemoryService::new(
        travel_profile_repo,
        memory_repo,
        memory_search,
    ));
    let runtime = Arc::new(ToolRuntime::new(
        map_provider,
        weather_provider,
        search_provider,
        plan_service,
        point_service,
        route_service,
        memory_service,
    ));
    let config = McpConfig::from_env().expect("invalid MCP transport configuration");
    match config.transport {
        TransportMode::Stdio => {
            let access_token = std::env::var("MCP_ACCESS_TOKEN")
                .expect("MCP_ACCESS_TOKEN must be set for the stdio MCP server");
            let server =
                CatalogMcpServer::new_stdio(runtime, auth_service, access_token, config.scopes)
                    .await
                    .expect("Failed to initialize the MCP tool catalog");
            tracing::info!("Starting MCP server on stdio");
            let service = server
                .serve(rmcp::transport::io::stdio())
                .await
                .expect("Failed to start MCP server");
            service.waiting().await.expect("MCP server error");
        }
        TransportMode::Http => {
            let server = CatalogMcpServer::new_http(runtime, config.scopes)
                .await
                .expect("Failed to initialize the MCP tool catalog");
            serve_http(server, auth_service, config.http)
                .await
                .expect("MCP Streamable HTTP server failed");
        }
    }
}
