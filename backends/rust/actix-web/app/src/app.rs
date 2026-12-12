//! The app_mix routes: a logged-in user's feed, posts and new posts. The
//! tables and data come from the benchmark's own init script (app_user, post).

use actix_web::{dev::ServiceRequest, error, web, Error, HttpMessage, HttpResponse};
use actix_web_httpauth::{extractors::bearer::BearerAuth, middleware::HttpAuthentication};
use chrono::{DateTime, Utc};
use deadpool_postgres::Pool;
use jsonwebtoken::{decode, Algorithm, DecodingKey, Validation};
use serde::{Deserialize, Serialize};
use serde_json::json;

/// The HS256 key and rules every request's token is checked against.
pub struct JwtKey {
    key: DecodingKey,
    validation: Validation,
}

impl JwtKey {
    pub fn from_env() -> anyhow::Result<Self> {
        let secret = std::env::var("JWT_SECRET")?;
        // Validation::new checks the signature and requires an unexpired exp.
        let mut validation = Validation::new(Algorithm::HS256);
        validation.set_required_spec_claims(&["exp", "sub"]);
        Ok(Self { key: DecodingKey::from_secret(secret.as_bytes())?, validation })
    }
}

#[derive(Deserialize)]
struct Claims {
    sub: String,
}

/// The user id from a checked token, put on the request by `validator`.
#[derive(Clone, Copy)]
struct UserId(i32);

#[derive(Serialize)]
struct AppUser {
    id: i32,
    name: String,
    bio: String,
}

#[derive(Serialize)]
struct FeedPost {
    id: i64,
    title: String,
    body: String,
    created_at: DateTime<Utc>,
}

#[derive(Serialize)]
struct Feed {
    user: AppUser,
    posts: Vec<FeedPost>,
    count: usize,
}

#[derive(Serialize)]
struct Post {
    id: i64,
    user_id: i32,
    title: String,
    body: String,
    created_at: DateTime<Utc>,
}

#[derive(Deserialize)]
struct FeedQuery {
    limit: Option<i64>,
}

#[derive(Deserialize)]
struct PostIn {
    title: String,
    body: String,
}

/// actix-web-httpauth calls this with the bearer token; a missing or
/// malformed Authorization header never gets here (the middleware answers 401).
async fn validator(
    req: ServiceRequest,
    credentials: BearerAuth,
) -> Result<ServiceRequest, (Error, ServiceRequest)> {
    let user = req.app_data::<web::Data<JwtKey>>().and_then(|jwt| {
        decode::<Claims>(credentials.token(), &jwt.key, &jwt.validation)
            .ok()
            .and_then(|t| t.claims.sub.parse::<i32>().ok())
    });
    match user {
        Some(id) => {
            req.extensions_mut().insert(UserId(id));
            Ok(req)
        }
        None => Err((error::ErrorUnauthorized("invalid token"), req)),
    }
}

fn bad_request(msg: &str) -> HttpResponse {
    HttpResponse::BadRequest().json(json!({ "error": msg }))
}

fn not_found() -> HttpResponse {
    HttpResponse::NotFound().json(json!({ "error": "not found" }))
}

async fn feed(
    pool: web::Data<Pool>,
    user: web::ReqData<UserId>,
    query: web::Query<FeedQuery>,
) -> Result<HttpResponse, Error> {
    let limit = query.limit.unwrap_or(20);
    if !(1..=50).contains(&limit) {
        return Ok(bad_request("limit must be an integer from 1 to 50"));
    }
    let client = pool.get().await.map_err(error::ErrorInternalServerError)?;
    let stmt = client
        .prepare_cached("SELECT id, name, bio FROM app_user WHERE id = $1")
        .await
        .map_err(error::ErrorInternalServerError)?;
    let Some(row) = client
        .query_opt(&stmt, &[&user.0])
        .await
        .map_err(error::ErrorInternalServerError)?
    else {
        return Ok(HttpResponse::NotFound().json(json!({ "error": "user not found" })));
    };
    let user = AppUser { id: row.get(0), name: row.get(1), bio: row.get(2) };
    let stmt = client
        .prepare_cached(
            "SELECT id, title, body, created_at FROM post WHERE user_id = $1 \
             ORDER BY created_at DESC, id DESC LIMIT $2",
        )
        .await
        .map_err(error::ErrorInternalServerError)?;
    let posts: Vec<FeedPost> = client
        .query(&stmt, &[&user.id, &limit])
        .await
        .map_err(error::ErrorInternalServerError)?
        .iter()
        .map(|r| FeedPost { id: r.get(0), title: r.get(1), body: r.get(2), created_at: r.get(3) })
        .collect();
    let count = posts.len();
    Ok(HttpResponse::Ok().json(Feed { user, posts, count }))
}

async fn get_post(pool: web::Data<Pool>, id: web::Path<i64>) -> Result<HttpResponse, Error> {
    let client = pool.get().await.map_err(error::ErrorInternalServerError)?;
    let stmt = client
        .prepare_cached("SELECT id, user_id, title, body, created_at FROM post WHERE id = $1")
        .await
        .map_err(error::ErrorInternalServerError)?;
    let row = client
        .query_opt(&stmt, &[&id.into_inner()])
        .await
        .map_err(error::ErrorInternalServerError)?;
    Ok(match row {
        Some(r) => HttpResponse::Ok().json(Post {
            id: r.get(0),
            user_id: r.get(1),
            title: r.get(2),
            body: r.get(3),
            created_at: r.get(4),
        }),
        None => not_found(),
    })
}

async fn create_post(
    pool: web::Data<Pool>,
    user: web::ReqData<UserId>,
    input: web::Json<PostIn>,
) -> Result<HttpResponse, Error> {
    let PostIn { title, body } = input.into_inner();
    if !(1..=200).contains(&title.chars().count()) {
        return Ok(bad_request("title must be 1 to 200 characters"));
    }
    if !(1..=5000).contains(&body.chars().count()) {
        return Ok(bad_request("body must be 1 to 5000 characters"));
    }
    let client = pool.get().await.map_err(error::ErrorInternalServerError)?;
    let stmt = client
        .prepare_cached("INSERT INTO post (user_id, title, body) VALUES ($1, $2, $3) RETURNING id, created_at")
        .await
        .map_err(error::ErrorInternalServerError)?;
    let row = client
        .query_one(&stmt, &[&user.0, &title, &body])
        .await
        .map_err(error::ErrorInternalServerError)?;
    Ok(HttpResponse::Created().json(Post { id: row.get(0), user_id: user.0, title, body, created_at: row.get(1) }))
}

/// The app_mix scopes; only these run the JWT middleware.
pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.service(
        web::scope("/feed")
            .wrap(HttpAuthentication::bearer(validator))
            .route("/", web::get().to(feed)),
    )
    .service(
        web::scope("/posts")
            .wrap(HttpAuthentication::bearer(validator))
            .route("/", web::post().to(create_post))
            .route("/{id}", web::get().to(get_post)),
    );
}
