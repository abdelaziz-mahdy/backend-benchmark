use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use deadpool_postgres::{Config, ManagerConfig, Pool, PoolConfig, RecyclingMethod, Runtime};
use serde_json::json;
use std::env;
use tokio_postgres::{NoTls, Row};

mod app;
mod models;
mod sqlite;
use models::{NewNote, Note, Page};

const MIGRATION: &str = include_str!("../migration.sql");

fn env_or(key: &str, fallback: &str) -> String {
    env::var(key).ok().filter(|v| !v.is_empty()).unwrap_or_else(|| fallback.to_string())
}

fn to_note(row: &Row) -> Note {
    Note { id: row.get(0), title: row.get(1), content: row.get(2) }
}

pub(crate) fn internal_error<E: ToString>(e: E) -> Response {
    (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response()
}

async fn health(State(pool): State<Pool>) -> Response {
    match pool.get().await {
        Ok(client) => match client.batch_execute(MIGRATION).await {
            Ok(_) => "ok".into_response(),
            Err(e) => (StatusCode::SERVICE_UNAVAILABLE, e.to_string()).into_response(),
        },
        Err(e) => (StatusCode::SERVICE_UNAVAILABLE, e.to_string()).into_response(),
    }
}

pub(crate) async fn no_db_endpoint() -> Response {
    Json(json!({ "message": "No db endpoint" })).into_response()
}

async fn list_notes(State(pool): State<Pool>, Query(page): Query<Page>) -> Response {
    let limit = page.limit.filter(|v| *v >= 0).unwrap_or(20);
    let offset = page.offset.filter(|v| *v >= 0).unwrap_or(0);
    let client = match pool.get().await {
        Ok(c) => c,
        Err(e) => return internal_error(e),
    };
    let stmt = client
        .prepare_cached("SELECT id, title, content FROM note ORDER BY id LIMIT $1 OFFSET $2")
        .await;
    let rows = match stmt {
        Ok(stmt) => client.query(&stmt, &[&limit, &offset]).await,
        Err(e) => Err(e),
    };
    match rows {
        Ok(rows) => Json(rows.iter().map(to_note).collect::<Vec<_>>()).into_response(),
        Err(e) => internal_error(e),
    }
}

async fn get_note(State(pool): State<Pool>, Path(id): Path<i32>) -> Response {
    let client = match pool.get().await {
        Ok(c) => c,
        Err(e) => return internal_error(e),
    };
    let stmt = client.prepare_cached("SELECT id, title, content FROM note WHERE id = $1").await;
    let row = match stmt {
        Ok(stmt) => client.query_opt(&stmt, &[&id]).await,
        Err(e) => Err(e),
    };
    match row {
        Ok(Some(row)) => Json(to_note(&row)).into_response(),
        Ok(None) => (StatusCode::NOT_FOUND, "not found").into_response(),
        Err(e) => internal_error(e),
    }
}

async fn create_note(State(pool): State<Pool>, Json(note): Json<NewNote>) -> Response {
    let client = match pool.get().await {
        Ok(c) => c,
        Err(e) => return internal_error(e),
    };
    let stmt = client
        .prepare_cached("INSERT INTO note (title, content) VALUES ($1, $2) RETURNING id, title, content")
        .await;
    let row = match stmt {
        Ok(stmt) => client.query_one(&stmt, &[&note.title, &note.content]).await,
        Err(e) => Err(e),
    };
    match row {
        Ok(row) => (StatusCode::CREATED, Json(to_note(&row))).into_response(),
        Err(e) => internal_error(e),
    }
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    app::init();
    let listener = tokio::net::TcpListener::bind("0.0.0.0:8000").await?;
    // The storage variants: SQLite in this process instead of Postgres.
    if env_or("BENCH_VARIANT", "postgres").starts_with("sqlite") {
        let app = sqlite::routes().with_state(sqlite::db().await?);
        axum::serve(listener, app).await?;
        return Ok(());
    }

    let mut cfg = Config::new();
    cfg.host = Some(env_or("DATABASE_HOST", "db"));
    cfg.port = Some(env_or("DATABASE_PORT", "5432").parse()?);
    cfg.user = Some(env_or("DATABASE_USER", "postgres"));
    cfg.password = Some(env_or("DATABASE_PASSWORD", "postgres"));
    cfg.dbname = Some(env_or("DATABASE_NAME", "postgres"));
    cfg.manager = Some(ManagerConfig { recycling_method: RecyclingMethod::Fast });
    cfg.pool = Some(PoolConfig::new(20));
    let pool = cfg.create_pool(Some(Runtime::Tokio1), NoTls)?;

    let app = Router::new()
        .route("/health", get(health))
        .route("/no_db_endpoint/", get(no_db_endpoint))
        .route("/notes/", get(list_notes).post(create_note))
        .route("/notes/{id}", get(get_note))
        .merge(app::routes())
        .with_state(pool);

    axum::serve(listener, app).await?;
    Ok(())
}
