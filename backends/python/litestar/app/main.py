"""Litestar with an asyncpg pool and hand-written SQL, served by uvicorn workers."""
import os
from datetime import datetime
from typing import Annotated, Any

import asyncpg
import msgspec
from litestar import Litestar, Request, Response, get, post
from litestar.connection import ASGIConnection
from litestar.exceptions import NotFoundException
from litestar.params import Parameter
from litestar.security.jwt import JWTAuth, Token

WORKERS = int(os.getenv("BENCH_CPUS", "1"))
# 20 connections in total, split across workers (same budget as python/fast-api).
POOL_SIZE = max(1, 20 // WORKERS)

MIGRATION = """
CREATE TABLE IF NOT EXISTS note (
  id serial PRIMARY KEY,
  title text NOT NULL,
  content text NOT NULL
)
"""
# Any fixed key: serializes the CREATE TABLE across uvicorn workers, which
# otherwise race on the pg_type unique index when both run it at once.
MIGRATION_LOCK = 7_402_311


class NoteIn(msgspec.Struct):
    title: str
    content: str


class Note(msgspec.Struct):
    id: int
    title: str
    content: str


pool: asyncpg.Pool | None = None
migrated = False


async def open_pool(app: Litestar | None = None) -> None:
    global pool
    if pool is not None:
        return
    pool = await asyncpg.create_pool(
        host=os.getenv("DATABASE_HOST", "db"),
        port=int(os.getenv("DATABASE_PORT", "5432")),
        database=os.getenv("DATABASE_NAME", "postgres"),
        user=os.getenv("DATABASE_USER", "postgres"),
        password=os.getenv("DATABASE_PASSWORD", "postgres"),
        min_size=POOL_SIZE,
        max_size=POOL_SIZE,
    )


async def open_pool_if_reachable(app: Litestar) -> None:
    # Start serving even if Postgres is not up yet; /health retries the pool.
    try:
        await open_pool()
    except (OSError, asyncpg.PostgresError):
        pass


async def close_pool(app: Litestar) -> None:
    if pool is not None:
        await pool.close()


@get("/health")
async def health() -> Response[str]:
    global migrated
    if not migrated:
        try:
            await open_pool()  # no-op once the startup hook has opened it
            async with pool.acquire() as conn, conn.transaction():
                await conn.execute("SELECT pg_advisory_xact_lock($1)", MIGRATION_LOCK)
                await conn.execute(MIGRATION)
        except Exception as e:  # noqa: BLE001 - report any DB error as not ready
            return Response(f"not ready: {e}", status_code=503)
        migrated = True
    return Response("ok")


@get("/no_db_endpoint/")
async def no_db_endpoint() -> dict[str, str]:
    return {"message": "No db endpoint"}


@get("/notes/")
async def list_notes(limit: int = 20, offset: int = 0) -> list[Note]:
    rows = await pool.fetch(
        "SELECT id, title, content FROM note ORDER BY id LIMIT $1 OFFSET $2",
        max(limit, 0),
        max(offset, 0),
    )
    return [Note(r[0], r[1], r[2]) for r in rows]


@get("/notes/{note_id:int}")
async def get_note(note_id: int) -> Note:
    row = await pool.fetchrow("SELECT id, title, content FROM note WHERE id = $1", note_id)
    if row is None:
        raise NotFoundException("not found")
    return Note(row[0], row[1], row[2])


@post("/notes/")
async def create_note(data: NoteIn) -> Note:
    note_id = await pool.fetchval(
        "INSERT INTO note (title, content) VALUES ($1, $2) RETURNING id", data.title, data.content
    )
    return Note(note_id, data.title, data.content)


# ---- app_mix: a logged-in user's feed, posts and new posts. The tables and
# data come from the benchmark's own init script (app_user, post). The login
# check is Litestar's JWT security backend (JWTAuth: HS256, signature and exp on
# every request); its middleware sits on these three handlers only, so the
# notes routes never run it. The user id is read from the token's sub, without
# a database lookup.


def token_user(token: Token, connection: ASGIConnection) -> int | None:
    try:
        return int(token.sub)
    except ValueError:
        return None


jwt_auth = JWTAuth[int](
    retrieve_user_handler=token_user,
    token_secret=os.getenv("JWT_SECRET", ""),
    algorithm="HS256",
    require_claims=["exp"],
)
APP_AUTH = [jwt_auth.middleware]


class AppUser(msgspec.Struct):
    id: int
    name: str
    bio: str


class FeedPost(msgspec.Struct):
    id: int
    title: str
    body: str
    created_at: datetime


class Feed(msgspec.Struct):
    user: AppUser
    posts: list[FeedPost]
    count: int


class PostIn(msgspec.Struct):
    title: Annotated[str, msgspec.Meta(min_length=1, max_length=200)]
    body: Annotated[str, msgspec.Meta(min_length=1, max_length=5000)]


class PostOut(msgspec.Struct):
    id: int
    user_id: int
    title: str
    body: str
    created_at: datetime


@get("/feed/", middleware=APP_AUTH)
async def feed(request: Request[int, Token, Any], limit: Annotated[int, Parameter(ge=1, le=50)] = 20) -> Feed:
    user = await pool.fetchrow("SELECT id, name, bio FROM app_user WHERE id = $1", request.user)
    if user is None:
        raise NotFoundException("user not found")
    rows = await pool.fetch(
        "SELECT id, title, body, created_at FROM post WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2",
        user[0],
        limit,
    )
    posts = [FeedPost(r[0], r[1], r[2], r[3]) for r in rows]
    return Feed(AppUser(user[0], user[1], user[2]), posts, len(posts))


@get("/posts/{post_id:int}", middleware=APP_AUTH)
async def get_post(post_id: int) -> PostOut:
    row = await pool.fetchrow("SELECT id, user_id, title, body, created_at FROM post WHERE id = $1", post_id)
    if row is None:
        raise NotFoundException("not found")
    return PostOut(row[0], row[1], row[2], row[3], row[4])


@post("/posts/", middleware=APP_AUTH)
async def create_post(request: Request[int, Token, Any], data: PostIn) -> PostOut:
    row = await pool.fetchrow(
        "INSERT INTO post (user_id, title, body) VALUES ($1, $2, $3) RETURNING id, created_at",
        request.user,
        data.title,
        data.body,
    )
    return PostOut(row[0], request.user, data.title, data.body, row[1])


app = Litestar(
    route_handlers=[health, no_db_endpoint, list_notes, get_note, create_note, feed, get_post, create_post],
    on_startup=[open_pool_if_reachable],
    on_shutdown=[close_pool],
    debug=False,
)
