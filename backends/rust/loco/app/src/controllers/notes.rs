#![allow(clippy::unused_async)]
use axum::http::StatusCode;
use loco_rs::prelude::*;

use crate::{
    dtos::notes::{CreateNote, ListParams, NoteDto},
    models::_entities::notes::{ActiveModel, Column, Entity},
};

/// A 404 answered as a response, the way `loco generate scaffold` writes it.
/// Returning `Error::NotFound` instead would log a `controller_error` line for
/// every missing id.
fn note_not_found() -> Response {
    let body = serde_json::json!({ "error": "not_found", "description": "note not found" });
    (StatusCode::NOT_FOUND, Json(body)).into_response()
}

#[debug_handler]
pub async fn list(
    State(ctx): State<AppContext>,
    Query(params): Query<ListParams>,
) -> Result<Response> {
    let rows = Entity::find()
        .order_by_asc(Column::Id)
        .limit(params.limit.unwrap_or(20))
        .offset(params.offset.unwrap_or(0))
        .all(&ctx.db)
        .await?;
    format::json(rows.into_iter().map(NoteDto::from).collect::<Vec<_>>())
}

#[debug_handler]
async fn get_one(State(ctx): State<AppContext>, Path(id): Path<i64>) -> Result<Response> {
    let Some(model) = Entity::find_by_id(id).one(&ctx.db).await? else {
        return Ok(note_not_found());
    };
    format::json(NoteDto::from(model))
}

#[debug_handler]
pub async fn create(
    State(ctx): State<AppContext>,
    Json(params): Json<CreateNote>,
) -> Result<Response> {
    let item = ActiveModel {
        title: Set(params.title),
        content: Set(params.content),
        ..Default::default()
    };
    let item = item.insert(&ctx.db).await?;
    format::render()
        .status(StatusCode::CREATED)
        .json(NoteDto::from(item))
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("/notes")
        .add("/", get(list))
        .add("/", post(create))
        .add("/{id}", get(get_one))
}
