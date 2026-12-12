use async_trait::async_trait;
use loco_rs::{
    app::{AppContext, Hooks, Initializer},
    bgworker::Queue,
    boot::{create_app, BootResult, StartMode},
    config::Config,
    controller::AppRoutes,
    db::truncate_table,
    environment::Environment,
    task::Tasks,
    Result,
};
use axum::{
    routing::{get, post},
    Router as AxumRouter,
};
use migration::Migrator;
use std::path::Path;

use crate::{controllers, models::_entities::notes};

pub struct App;
#[async_trait]
impl Hooks for App {
    fn app_name() -> &'static str {
        env!("CARGO_CRATE_NAME")
    }

    fn app_version() -> String {
        env!("CARGO_PKG_VERSION").to_string()
    }

    async fn boot(
        mode: StartMode,
        environment: &Environment,
        config: Config,
    ) -> Result<BootResult> {
        create_app::<Self, Migrator>(mode, environment, config).await
    }

    /// Loco strips the trailing slash from every path it registers
    /// (`/notes/` becomes `/notes`), but the benchmark contract calls
    /// `/notes/` and `/no_db_endpoint/`. Register those exact paths on the
    /// base Axum router, pointing at the same controller handlers; Loco's
    /// middleware stack still wraps them. app_mix's `/feed/` and `/posts/`
    /// are registered the same way.
    async fn before_routes(_ctx: &AppContext) -> Result<AxumRouter<AppContext>> {
        controllers::app::init();
        Ok(AxumRouter::new()
            .route("/no_db_endpoint/", get(controllers::health::no_db_endpoint))
            .route(
                "/notes/",
                get(controllers::notes::list).post(controllers::notes::create),
            )
            .route("/feed/", get(controllers::app::feed))
            .route("/posts/", post(controllers::app::create)))
    }

    async fn initializers(_ctx: &AppContext) -> Result<Vec<Box<dyn Initializer>>> {
        Ok(vec![])
    }

    fn routes(_ctx: &AppContext) -> AppRoutes {
        AppRoutes::with_default_routes()
            .add_route(controllers::health::routes())
            .add_route(controllers::notes::routes())
            .add_route(controllers::app::routes())
    }

    async fn connect_workers(_ctx: &AppContext, _queue: &Queue) -> Result<()> {
        Ok(())
    }

    fn register_tasks(_tasks: &mut Tasks) {}

    async fn truncate(ctx: &AppContext) -> Result<()> {
        truncate_table(&ctx.db, notes::Entity).await?;
        Ok(())
    }

    async fn seed(_ctx: &AppContext, _base: &Path) -> Result<()> {
        Ok(())
    }
}
