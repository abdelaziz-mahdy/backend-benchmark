#![allow(clippy::unused_async)]
use loco_rs::prelude::*;
use serde_json::json;

use crate::models::_entities::notes::Entity;

/// 200 once the database answers and the `notes` table exists. Migrations run
/// at boot, before the server binds, so this is ready as soon as it listens.
#[debug_handler]
async fn health(State(ctx): State<AppContext>) -> Result<Response> {
    Entity::find().limit(1).all(&ctx.db).await?;
    format::text("ok")
}

#[debug_handler]
pub async fn no_db_endpoint() -> Result<Response> {
    format::json(json!({ "message": "No db endpoint" }))
}

pub fn routes() -> Routes {
    Routes::new()
        .add("/health", get(health))
        .add("/no_db_endpoint/", get(no_db_endpoint))
}
