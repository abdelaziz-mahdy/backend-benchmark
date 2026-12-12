//! The app_mix routes: a logged-in user's feed, posts and new posts. The
//! tables and data come from the benchmark's own init script (app_user, post).
#![allow(clippy::unused_async)]
use std::sync::LazyLock;

use axum::{
    extract::FromRequestParts,
    http::{header::AUTHORIZATION, request::Parts, StatusCode},
};
use jsonwebtoken::{decode, Algorithm, DecodingKey, Validation};
use loco_rs::controller::extractor::validate::QueryValidate;
use loco_rs::prelude::*;
use serde::Deserialize;

use crate::{
    dtos::app::{CreatePost, FeedDto, FeedParams, FeedPostDto, PostDto, UserDto},
    models::_entities::{app_user, post},
};

/// The HS256 key and rules every request's token is checked against.
///
/// Loco's own `auth::JWT` extractor cannot read the benchmark's tokens: it
/// verifies only its configured algorithm (HS512 by default), wants a `pid`
/// claim rather than `sub`, and takes a base64 secret from config. So the
/// check uses jsonwebtoken, the library Loco's JWT support was built on.
struct Keys {
    decoding: DecodingKey,
    validation: Validation,
}

static KEYS: LazyLock<Keys> = LazyLock::new(|| {
    let secret = std::env::var("JWT_SECRET").expect("JWT_SECRET must be set");
    // Validation::new checks the signature and requires an unexpired exp.
    let mut validation = Validation::new(Algorithm::HS256);
    validation.set_required_spec_claims(&["exp", "sub"]);
    Keys {
        decoding: DecodingKey::from_secret(secret.as_bytes())
            .expect("JWT_SECRET must not be empty"),
        validation,
    }
});

/// Reads JWT_SECRET once at boot, so a missing secret fails the start.
pub fn init() {
    LazyLock::force(&KEYS);
}

#[derive(Deserialize)]
struct Claims {
    sub: String,
}

/// A checked token's user id; taking it as an argument makes a route need one.
pub struct CurrentUser(i32);

impl<S: Send + Sync> FromRequestParts<S> for CurrentUser {
    type Rejection = Error;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self> {
        let unauthorized = || Error::Unauthorized("token is not valid".to_string());
        let token = parts
            .headers
            .get(AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer "))
            .ok_or_else(unauthorized)?;
        let data = decode::<Claims>(token, &KEYS.decoding, &KEYS.validation)
            .map_err(|_| unauthorized())?;
        data.claims
            .sub
            .parse()
            .map(CurrentUser)
            .map_err(|_| unauthorized())
    }
}

/// A 404 answered as a response, as the notes controller does.
fn not_found(what: &str) -> Response {
    let body =
        serde_json::json!({ "error": "not_found", "description": format!("{what} not found") });
    (StatusCode::NOT_FOUND, Json(body)).into_response()
}

#[debug_handler]
pub async fn feed(
    CurrentUser(user_id): CurrentUser,
    State(ctx): State<AppContext>,
    QueryValidate(params): QueryValidate<FeedParams>,
) -> Result<Response> {
    let Some(user) = app_user::Entity::find_by_id(user_id).one(&ctx.db).await? else {
        return Ok(not_found("user"));
    };
    let posts = post::Entity::find()
        .filter(post::Column::UserId.eq(user.id))
        .order_by_desc(post::Column::CreatedAt)
        .order_by_desc(post::Column::Id)
        .limit(params.limit.unwrap_or(20))
        .all(&ctx.db)
        .await?;
    let posts: Vec<FeedPostDto> = posts.into_iter().map(FeedPostDto::from).collect();
    format::json(FeedDto {
        user: UserDto::from(user),
        count: posts.len(),
        posts,
    })
}

#[debug_handler]
async fn get_one(
    _user: CurrentUser,
    State(ctx): State<AppContext>,
    Path(id): Path<i64>,
) -> Result<Response> {
    let Some(model) = post::Entity::find_by_id(id).one(&ctx.db).await? else {
        return Ok(not_found("post"));
    };
    format::json(PostDto::from(model))
}

#[debug_handler]
pub async fn create(
    CurrentUser(user_id): CurrentUser,
    State(ctx): State<AppContext>,
    JsonValidate(params): JsonValidate<CreatePost>,
) -> Result<Response> {
    let item = post::ActiveModel {
        user_id: Set(user_id),
        title: Set(params.title),
        body: Set(params.body),
        ..Default::default()
    };
    let item = item.insert(&ctx.db).await?;
    format::render()
        .status(StatusCode::CREATED)
        .json(PostDto::from(item))
}

/// `/feed/` and `/posts/` keep their trailing slash, so they are registered in
/// `before_routes` (see app.rs); this is the one Loco route.
pub fn routes() -> Routes {
    Routes::new().prefix("/posts").add("/{id}", get(get_one))
}
