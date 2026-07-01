use application::{auth_service::AuthService, member_service::MemberService, plan_service::PlanService, point_service::PointService, public_service::PublicService, route_service::RouteService, settings_service::SettingsService};
use infrastructure::{amap_provider::AMapProvider, comment_repo::PgCommentRepository, db, member_repo::PgMemberRepository, plan_repo::PgPlanRepository, point_repo::PgPointRepository, rating_repo::PgRatingRepository, route_repo::PgRouteRepository, settings_repo::PgSettingsRepository, user_repo::PgUserRepository};
use std::sync::Arc;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

#[tokio::main]
async fn main() {
    dotenvy::dotenv().ok();

    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "api_server=debug,tower_http=debug".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let database_url = std::env::var("DATABASE_URL").expect("DATABASE_URL must be set");
    let jwt_secret = std::env::var("JWT_SECRET").expect("JWT_SECRET must be set");

    let pool = db::create_pool(&database_url)
        .await
        .expect("Failed to connect to database");

    sqlx::migrate!("../migration/migrations")
        .run(&pool)
        .await
        .expect("Failed to run migrations");

    tracing::info!("Migrations applied successfully");

    let user_repo = Arc::new(PgUserRepository::new(pool.clone()));
    let plan_repo: Arc<PgPlanRepository> = Arc::new(PgPlanRepository::new(pool.clone()));
    let point_repo: Arc<PgPointRepository> = Arc::new(PgPointRepository::new(pool.clone()));
    let route_repo = Arc::new(PgRouteRepository::new(pool.clone()));
    let member_repo = Arc::new(PgMemberRepository::new(pool.clone()));

    let amap_key = std::env::var("AMAP_WEB_SERVICE_KEY").unwrap_or_default();
    let map_provider: Arc<dyn application::ports::MapProvider> = Arc::new(AMapProvider::new(amap_key));

    let auth_service = Arc::new(AuthService::new(user_repo.clone(), jwt_secret));
    let plan_service = Arc::new(PlanService::new(plan_repo.clone()));
    let point_service = Arc::new(PointService::new(point_repo.clone(), plan_repo.clone()));
    let route_service = Arc::new(RouteService::new(route_repo, plan_repo.clone(), point_repo.clone(), map_provider.clone()));
    let rating_repo = Arc::new(PgRatingRepository::new(pool.clone()));
    let comment_repo = Arc::new(PgCommentRepository::new(pool.clone()));

    let member_service = Arc::new(MemberService::new(member_repo, plan_repo.clone(), user_repo));
    let public_service = Arc::new(PublicService::new(plan_repo, point_repo.clone(), rating_repo, comment_repo));

    let settings_repo = Arc::new(PgSettingsRepository::new(pool.clone()));
    let llm_model = std::env::var("LLM_MODEL").unwrap_or_else(|_| "claude-sonnet-4".into());
    let settings_service = Arc::new(SettingsService::new(settings_repo, llm_model));

    let app = api_server::create_router(auth_service, plan_service, map_provider, point_service, route_service, member_service, public_service, settings_service);

    let listener = tokio::net::TcpListener::bind("0.0.0.0:3000")
        .await
        .unwrap();
    tracing::info!("listening on {}", listener.local_addr().unwrap());
    axum::serve(listener, app).await.unwrap();
}
