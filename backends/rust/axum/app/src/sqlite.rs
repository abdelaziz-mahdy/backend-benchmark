//! The same routes on SQLite in the app's own process (the storage
//! variants): one file in WAL mode. `sqlite` syncs every commit to disk
//! before the reply (`synchronous=FULL`, as Postgres with
//! `synchronous_commit=on`). `sqlite-normal` uses `synchronous=NORMAL`, the
//! usual production setting with WAL: a commit is written to the WAL but
//! synced only at checkpoints, so an app crash loses nothing and a power
//! cut can lose the last commits.
//!
//! SQLite takes one writer at a time, so writes go through a pool of one
//! connection and reads through their own pool, the usual way to serve
//! SQLite from many threads. rusqlite calls block, so deadpool-sqlite runs
//! each on tokio's blocking threads (`interact`).
//!
//! SQLite copies the WAL back into the file by itself, but can only start it
//! over when no read is running, which under steady load never happens: the
//! log then grows without end and slows every read. So every
//! CHECKPOINT_EVERY writes, the writer waits for the running reads to finish
//! and starts the log over (`wal_checkpoint(RESTART)`), as SQLite's own
//! documentation advises for this case.
//!
//! On first start the file gets the Everyday use rows that
//! bench/sql/app_schema.sql gives Postgres: the same ids, text and times.

use std::sync::atomic::{AtomicU64, Ordering};

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use chrono::{DateTime, TimeZone, Utc};
use deadpool_sqlite::{rusqlite, Config, Hook, HookError, Pool, PoolConfig, Runtime};
use rusqlite::{params, OptionalExtension};

use crate::app::{check_post, feed_limit, AppUser, Feed, FeedPost, FeedQuery, Post, PostIn, UserId};
use crate::internal_error;
use crate::models::{NewNote, Note, Page};

const PATH: &str = "/data/bench.db";
const READERS: usize = 20;
const CHECKPOINT_EVERY: u64 = 1_000;
const USERS: i64 = 1000;
const POSTS: i64 = 50_000;
const BODY_TAIL: &str = ": this is a seeded post body, long enough that a feed of twenty \
of them weighs about as much as a real social feed reply. It carries no \
meaning; its only job is to make the JSON encoder and the network do the \
work a real reply would ask of them, the same for every backend tested.";

#[derive(Clone)]
pub struct Db {
    read: Pool,
    write: Pool,
}

/// FULL for `sqlite`, NORMAL for `sqlite-normal` (BENCH_VARIANT).
fn synchronous() -> &'static str {
    if std::env::var("BENCH_VARIANT").as_deref() == Ok("sqlite-normal") {
        "NORMAL"
    } else {
        "FULL"
    }
}

fn pool(size: usize) -> anyhow::Result<Pool> {
    let mut cfg = Config::new(PATH);
    cfg.pool = Some(PoolConfig::new(size));
    Ok(cfg
        .builder(Runtime::Tokio1)?
        .post_create(Hook::async_fn(|conn, _| {
            Box::pin(async move {
                conn.interact(|c| {
                    c.execute_batch(&format!(
                        "PRAGMA synchronous = {}; PRAGMA busy_timeout = 5000;",
                        synchronous()
                    ))
                })
                .await
                .map_err(|e| HookError::message(e.to_string()))?
                .map_err(HookError::Backend)
            })
        }))
        .build()?)
}

/// Created at start: tables, then the seeded rows if the file is new.
fn setup(c: &mut rusqlite::Connection) -> rusqlite::Result<()> {
    c.execute_batch(
        "PRAGMA journal_mode = WAL;
         CREATE TABLE IF NOT EXISTS note (
           id INTEGER PRIMARY KEY, title TEXT NOT NULL, content TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS app_user (
           id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, bio TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS post (
           id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES app_user(id),
           title TEXT NOT NULL, body TEXT NOT NULL,
           created_at INTEGER NOT NULL); -- microseconds since 1970, UTC
         CREATE INDEX IF NOT EXISTS post_user_newest ON post (user_id, created_at DESC, id DESC);",
    )?;
    let seeded: i64 = c.query_row("SELECT count(*) FROM app_user", [], |r| r.get(0))?;
    if seeded > 0 {
        return Ok(());
    }
    let tx = c.transaction()?;
    {
        let mut users = tx.prepare("INSERT INTO app_user (id, name, email, bio) VALUES (?1, ?2, ?3, ?4)")?;
        for n in 1..=USERS {
            users.execute(params![
                n,
                format!("User {n}"),
                format!("user{n}@example.com"),
                format!(
                    "Writes about backends, databases and the occasional benchmark. \
                     Has opinions on connection pools. User number {n}."
                ),
            ])?;
        }
        let mut posts = tx.prepare("INSERT INTO post (id, user_id, title, body, created_at) VALUES (?1, ?2, ?3, ?4, ?5)")?;
        // Ten minutes apart, the last at 2026-01-01T00:00:00Z.
        let end = Utc.with_ymd_and_hms(2026, 1, 1, 0, 0, 0).unwrap().timestamp_micros();
        for i in 1..=POSTS {
            posts.execute(params![
                i,
                (i - 1) % USERS + 1,
                format!("Post number {i}"),
                format!("Post {i}{BODY_TAIL}"),
                end - (POSTS - i) * 600_000_000,
            ])?;
        }
    }
    tx.commit()?;
    c.execute_batch("ANALYZE;")
}

pub async fn db() -> anyhow::Result<Db> {
    std::fs::create_dir_all("/data")?;
    let write = pool(1)?;
    write
        .get()
        .await?
        .interact(setup)
        .await
        .map_err(|e| anyhow::anyhow!(e.to_string()))??;
    Ok(Db { read: pool(READERS)?, write })
}

fn time(micros: i64) -> DateTime<Utc> {
    DateTime::from_timestamp_micros(micros).unwrap_or_default()
}

/// Runs `f` on a connection from `pool` on a blocking thread.
async fn with<T, F>(pool: &Pool, f: F) -> Result<T, Response>
where
    T: Send + 'static,
    F: FnOnce(&mut rusqlite::Connection) -> rusqlite::Result<T> + Send + 'static,
{
    let conn = pool.get().await.map_err(internal_error)?;
    conn.interact(f).await.map_err(internal_error)?.map_err(internal_error)
}

/// Runs a write on the one writing connection.
async fn write<T, F>(db: &Db, f: F) -> Result<T, Response>
where
    T: Send + 'static,
    F: FnOnce(&mut rusqlite::Connection) -> rusqlite::Result<T> + Send + 'static,
{
    static WRITES: AtomicU64 = AtomicU64::new(0);
    with(&db.write, move |c| {
        let row = f(c)?;
        if (WRITES.fetch_add(1, Ordering::Relaxed) + 1) % CHECKPOINT_EVERY == 0 {
            // Busy or not, the write itself is done; the next turn tries again.
            let _ = c.query_row("PRAGMA wal_checkpoint(RESTART)", [], |_| Ok(()));
        }
        Ok(row)
    })
    .await
}

async fn health(State(db): State<Db>) -> Response {
    match with(&db.read, |c| c.query_row("SELECT 1", [], |r| r.get::<_, i64>(0))).await {
        Ok(_) => "ok".into_response(),
        Err(_) => (StatusCode::SERVICE_UNAVAILABLE, "database not ready").into_response(),
    }
}

fn note(r: &rusqlite::Row<'_>) -> rusqlite::Result<Note> {
    Ok(Note { id: r.get(0)?, title: r.get(1)?, content: r.get(2)? })
}

async fn list_notes(State(db): State<Db>, Query(page): Query<Page>) -> Response {
    let limit = page.limit.filter(|v| *v >= 0).unwrap_or(20);
    let offset = page.offset.filter(|v| *v >= 0).unwrap_or(0);
    let rows = with(&db.read, move |c| {
        let mut stmt = c.prepare_cached("SELECT id, title, content FROM note ORDER BY id LIMIT ?1 OFFSET ?2")?;
        let notes = stmt.query_map(params![limit, offset], note)?.collect::<rusqlite::Result<Vec<_>>>();
        notes
    })
    .await;
    match rows {
        Ok(notes) => Json(notes).into_response(),
        Err(e) => e,
    }
}

async fn get_note(State(db): State<Db>, Path(id): Path<i32>) -> Response {
    let row = with(&db.read, move |c| {
        c.prepare_cached("SELECT id, title, content FROM note WHERE id = ?1")?
            .query_row(params![id], note)
            .optional()
    })
    .await;
    match row {
        Ok(Some(n)) => Json(n).into_response(),
        Ok(None) => (StatusCode::NOT_FOUND, "not found").into_response(),
        Err(e) => e,
    }
}

async fn create_note(State(db): State<Db>, Json(n): Json<NewNote>) -> Response {
    let row = write(&db, move |c| {
        c.prepare_cached("INSERT INTO note (title, content) VALUES (?1, ?2) RETURNING id, title, content")?
            .query_row(params![n.title, n.content], note)
    })
    .await;
    match row {
        Ok(n) => (StatusCode::CREATED, Json(n)).into_response(),
        Err(e) => e,
    }
}

async fn feed(UserId(user_id): UserId, State(db): State<Db>, Query(q): Query<FeedQuery>) -> Response {
    let limit = match feed_limit(&q) {
        Ok(l) => l,
        Err(e) => return e,
    };
    let found = with(&db.read, move |c| {
        let user = c
            .prepare_cached("SELECT id, name, bio FROM app_user WHERE id = ?1")?
            .query_row(params![user_id], |r| Ok(AppUser { id: r.get(0)?, name: r.get(1)?, bio: r.get(2)? }))
            .optional()?;
        let Some(user) = user else { return Ok(None) };
        let mut stmt = c.prepare_cached(
            "SELECT id, title, body, created_at FROM post WHERE user_id = ?1 \
             ORDER BY created_at DESC, id DESC LIMIT ?2",
        )?;
        let posts = stmt
            .query_map(params![user.id, limit], |r| {
                Ok(FeedPost { id: r.get(0)?, title: r.get(1)?, body: r.get(2)?, created_at: time(r.get(3)?) })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(Some((user, posts)))
    })
    .await;
    match found {
        Ok(Some((user, posts))) => {
            let count = posts.len();
            Json(Feed { user, posts, count }).into_response()
        }
        Ok(None) => (StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": "user not found" }))).into_response(),
        Err(e) => e,
    }
}

async fn get_post(_user: UserId, State(db): State<Db>, Path(id): Path<i64>) -> Response {
    let row = with(&db.read, move |c| {
        c.prepare_cached("SELECT id, user_id, title, body, created_at FROM post WHERE id = ?1")?
            .query_row(params![id], |r| {
                Ok(Post { id: r.get(0)?, user_id: r.get(1)?, title: r.get(2)?, body: r.get(3)?, created_at: time(r.get(4)?) })
            })
            .optional()
    })
    .await;
    match row {
        Ok(Some(p)) => Json(p).into_response(),
        Ok(None) => (StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": "not found" }))).into_response(),
        Err(e) => e,
    }
}

async fn create_post(UserId(user_id): UserId, State(db): State<Db>, Json(input): Json<PostIn>) -> Response {
    if let Err(e) = check_post(&input) {
        return e;
    }
    let PostIn { title, body } = input;
    let now = Utc::now().timestamp_micros();
    let row = write(&db, move |c| {
        let id: i64 = c
            .prepare_cached("INSERT INTO post (user_id, title, body, created_at) VALUES (?1, ?2, ?3, ?4) RETURNING id")?
            .query_row(params![user_id, &title, &body, now], |r| r.get(0))?;
        Ok(Post { id, user_id, title, body, created_at: time(now) })
    })
    .await;
    match row {
        Ok(p) => (StatusCode::CREATED, Json(p)).into_response(),
        Err(e) => e,
    }
}

pub fn routes() -> Router<Db> {
    Router::new()
        .route("/health", get(health))
        .route("/no_db_endpoint/", get(crate::no_db_endpoint))
        .route("/notes/", get(list_notes).post(create_note))
        .route("/notes/{id}", get(get_note))
        .route("/feed/", get(feed))
        .route("/posts/", post(create_post))
        .route("/posts/{id}", get(get_post))
}
