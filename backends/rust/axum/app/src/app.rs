//! The app_mix routes: a logged-in user's feed, posts and new posts. The
//! tables and data come from the benchmark's own init script (app_user, post).
//!
//! The login check follows axum's own JWT example: an extractor that reads the
//! bearer token with axum-extra's TypedHeader and checks it with jsonwebtoken.
//! Only these handlers take the extractor, so the notes routes run no check.

use std::sync::LazyLock;

use axum::{
    extract::{FromRequestParts, Path, Query, State},
    http::{request::Parts, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use axum_extra::{
    headers::{authorization::Bearer, Authorization},
    TypedHeader,
};
use chrono::{DateTime, Utc};
use deadpool_postgres::Pool;
use jsonwebtoken::{decode, Algorithm, DecodingKey, Validation};
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::internal_error;

/// The HS256 key and rules every request's token is checked against.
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
        decoding: DecodingKey::from_secret(secret.as_bytes()).expect("JWT_SECRET must not be empty"),
        validation,
    }
});

/// Reads the JWT_SECRET once at start, so a missing secret fails the boot.
pub fn init() {
    LazyLock::force(&KEYS);
}

#[derive(Deserialize)]
struct Claims {
    sub: String,
}

/// A checked token's user id; taking it as an argument makes a route need one.
pub(crate) struct UserId(pub(crate) i32);

fn unauthorized() -> Response {
    (StatusCode::UNAUTHORIZED, Json(json!({ "error": "invalid token" }))).into_response()
}

impl<S: Send + Sync> FromRequestParts<S> for UserId {
    type Rejection = Response;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        let TypedHeader(Authorization(bearer)) =
            TypedHeader::<Authorization<Bearer>>::from_request_parts(parts, state)
                .await
                .map_err(|_| unauthorized())?;
        let data = decode::<Claims>(bearer.token(), &KEYS.decoding, &KEYS.validation)
            .map_err(|_| unauthorized())?;
        data.claims.sub.parse().map(UserId).map_err(|_| unauthorized())
    }
}

#[derive(Serialize)]
pub(crate) struct AppUser {
    pub(crate) id: i32,
    pub(crate) name: String,
    pub(crate) bio: String,
}

#[derive(Serialize)]
pub(crate) struct FeedPost {
    pub(crate) id: i64,
    pub(crate) title: String,
    pub(crate) body: String,
    pub(crate) created_at: DateTime<Utc>,
}

#[derive(Serialize)]
pub(crate) struct Feed {
    pub(crate) user: AppUser,
    pub(crate) posts: Vec<FeedPost>,
    pub(crate) count: usize,
}

#[derive(Serialize)]
pub(crate) struct Post {
    pub(crate) id: i64,
    pub(crate) user_id: i32,
    pub(crate) title: String,
    pub(crate) body: String,
    pub(crate) created_at: DateTime<Utc>,
}

#[derive(Deserialize)]
pub(crate) struct FeedQuery {
    pub(crate) limit: Option<i64>,
}

#[derive(Deserialize)]
pub(crate) struct PostIn {
    pub(crate) title: String,
    pub(crate) body: String,
}

/// The same checks as the Postgres routes: feed limit 1..=50, title 1..=200
/// characters, body 1..=5000.
pub(crate) fn feed_limit(q: &FeedQuery) -> Result<i64, Response> {
    let limit = q.limit.unwrap_or(20);
    if (1..=50).contains(&limit) { Ok(limit) } else { Err(bad_request("limit must be an integer from 1 to 50")) }
}

pub(crate) fn check_post(input: &PostIn) -> Result<(), Response> {
    if !(1..=200).contains(&input.title.chars().count()) {
        return Err(bad_request("title must be 1 to 200 characters"));
    }
    if !(1..=5000).contains(&input.body.chars().count()) {
        return Err(bad_request("body must be 1 to 5000 characters"));
    }
    Ok(())
}

pub(crate) fn bad_request(msg: &str) -> Response {
    (StatusCode::BAD_REQUEST, Json(json!({ "error": msg }))).into_response()
}

async fn feed(UserId(user_id): UserId, State(pool): State<Pool>, Query(q): Query<FeedQuery>) -> Response {
    let limit = q.limit.unwrap_or(20);
    if !(1..=50).contains(&limit) {
        return bad_request("limit must be an integer from 1 to 50");
    }
    let client = match pool.get().await {
        Ok(c) => c,
        Err(e) => return internal_error(e),
    };
    let user = match client.prepare_cached("SELECT id, name, bio FROM app_user WHERE id = $1").await {
        Ok(stmt) => client.query_opt(&stmt, &[&user_id]).await,
        Err(e) => Err(e),
    };
    let user = match user {
        Ok(Some(r)) => AppUser { id: r.get(0), name: r.get(1), bio: r.get(2) },
        Ok(None) => return (StatusCode::NOT_FOUND, Json(json!({ "error": "user not found" }))).into_response(),
        Err(e) => return internal_error(e),
    };
    let rows = match client
        .prepare_cached(
            "SELECT id, title, body, created_at FROM post WHERE user_id = $1 \
             ORDER BY created_at DESC, id DESC LIMIT $2",
        )
        .await
    {
        Ok(stmt) => client.query(&stmt, &[&user.id, &limit]).await,
        Err(e) => Err(e),
    };
    match rows {
        Ok(rows) => {
            let posts: Vec<FeedPost> = rows
                .iter()
                .map(|r| FeedPost { id: r.get(0), title: r.get(1), body: r.get(2), created_at: r.get(3) })
                .collect();
            let count = posts.len();
            Json(Feed { user, posts, count }).into_response()
        }
        Err(e) => internal_error(e),
    }
}

async fn get_post(_user: UserId, State(pool): State<Pool>, Path(id): Path<i64>) -> Response {
    let client = match pool.get().await {
        Ok(c) => c,
        Err(e) => return internal_error(e),
    };
    let row = match client
        .prepare_cached("SELECT id, user_id, title, body, created_at FROM post WHERE id = $1")
        .await
    {
        Ok(stmt) => client.query_opt(&stmt, &[&id]).await,
        Err(e) => Err(e),
    };
    match row {
        Ok(Some(r)) => Json(Post {
            id: r.get(0),
            user_id: r.get(1),
            title: r.get(2),
            body: r.get(3),
            created_at: r.get(4),
        })
        .into_response(),
        Ok(None) => (StatusCode::NOT_FOUND, Json(json!({ "error": "not found" }))).into_response(),
        Err(e) => internal_error(e),
    }
}

async fn create_post(UserId(user_id): UserId, State(pool): State<Pool>, Json(input): Json<PostIn>) -> Response {
    let PostIn { title, body } = input;
    if !(1..=200).contains(&title.chars().count()) {
        return bad_request("title must be 1 to 200 characters");
    }
    if !(1..=5000).contains(&body.chars().count()) {
        return bad_request("body must be 1 to 5000 characters");
    }
    let client = match pool.get().await {
        Ok(c) => c,
        Err(e) => return internal_error(e),
    };
    let row = match client
        .prepare_cached("INSERT INTO post (user_id, title, body) VALUES ($1, $2, $3) RETURNING id, created_at")
        .await
    {
        Ok(stmt) => client.query_one(&stmt, &[&user_id, &title, &body]).await,
        Err(e) => Err(e),
    };
    match row {
        Ok(r) => (
            StatusCode::CREATED,
            Json(Post { id: r.get(0), user_id, title, body, created_at: r.get(1) }),
        )
            .into_response(),
        Err(e) => internal_error(e),
    }
}

pub fn routes() -> Router<Pool> {
    Router::new()
        .route("/feed/", get(feed))
        .route("/posts/", post(create_post))
        .route("/posts/{id}", get(get_post))
}
