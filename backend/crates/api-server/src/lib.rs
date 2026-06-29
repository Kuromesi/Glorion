pub mod error;
pub mod extractors;
pub mod middleware;
pub mod response;
pub mod routes;

use application::{auth_service::AuthService, plan_service::PlanService};
use axum::{
    routing::{get, post},
    Extension, Router,
};
use std::sync::Arc;
use tower_http::cors::{Any, CorsLayer};
use tower_http::trace::TraceLayer;

pub fn create_router(auth_service: Arc<AuthService>, plan_service: Arc<PlanService>) -> Router {
    let auth_routes = Router::new()
        .route("/register", post(routes::auth::register))
        .route("/login", post(routes::auth::login))
        .with_state(auth_service.clone());

    let user_routes = Router::new()
        .route("/me", get(routes::auth::me))
        .with_state(auth_service.clone());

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

    Router::new()
        .nest("/api/v1/auth", auth_routes)
        .nest("/api/v1/users", user_routes)
        .nest("/api/v1/plans", plan_routes)
        .layer(Extension(auth_service))
        .layer(TraceLayer::new_for_http())
        .layer(
            CorsLayer::new()
                .allow_origin(Any)
                .allow_methods(Any)
                .allow_headers(Any),
        )
}
