"""Litestar with an asyncpg pool and hand-written SQL, served by uvicorn workers."""
import os

import asyncpg
import msgspec
from litestar import Litestar, Response, get, post
from litestar.exceptions import NotFoundException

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


app = Litestar(
    route_handlers=[health, no_db_endpoint, list_notes, get_note, create_note],
    on_startup=[open_pool_if_reachable],
    on_shutdown=[close_pool],
    debug=False,
)
