"""FastAPI with async SQLAlchemy over asyncpg, served by uvicorn workers."""
import os
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Annotated

import jwt
from fastapi import Depends, FastAPI, HTTPException, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field
from sqlalchemy import BigInteger, DateTime, ForeignKey, func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

WORKERS = int(os.getenv("BENCH_CPUS", "1"))
DATABASE_URL = "postgresql+asyncpg://{u}:{p}@{h}:{port}/{db}".format(
    u=os.getenv("DATABASE_USER", "postgres"),
    p=os.getenv("DATABASE_PASSWORD", "postgres"),
    h=os.getenv("DATABASE_HOST", "db"),
    port=os.getenv("DATABASE_PORT", "5432"),
    db=os.getenv("DATABASE_NAME", "postgres"),
)

# 20 connections in total, split across workers (same budget as other backends).
engine = create_async_engine(DATABASE_URL, pool_size=max(1, 20 // WORKERS), max_overflow=0)
Session = async_sessionmaker(engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


class Note(Base):
    __tablename__ = "note"

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str]
    content: Mapped[str]


class NoteIn(BaseModel):
    title: str
    content: str


class NoteOut(NoteIn):
    id: int


async def get_session():
    async with Session() as session:
        yield session


@asynccontextmanager
async def lifespan(app: FastAPI):
    yield
    await engine.dispose()


app = FastAPI(lifespan=lifespan)


@app.get("/health")
async def health():
    try:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
    except Exception as e:  # noqa: BLE001 - report any DB error as not ready
        return Response(f"not ready: {e}", status_code=503)
    return Response("ok")


@app.get("/no_db_endpoint/")
async def no_db_endpoint():
    return {"message": "No db endpoint"}


@app.get("/notes/", response_model=list[NoteOut])
async def list_notes(limit: int = 20, offset: int = 0, session: AsyncSession = Depends(get_session)):
    rows = await session.scalars(select(Note).order_by(Note.id).limit(max(limit, 0)).offset(max(offset, 0)))
    return [NoteOut(id=n.id, title=n.title, content=n.content) for n in rows]


@app.get("/notes/{note_id}", response_model=NoteOut)
async def get_note(note_id: int, session: AsyncSession = Depends(get_session)):
    note = await session.get(Note, note_id)
    if note is None:
        raise HTTPException(status_code=404, detail="not found")
    return NoteOut(id=note.id, title=note.title, content=note.content)


@app.post("/notes/", response_model=NoteOut, status_code=201)
async def create_note(body: NoteIn, session: AsyncSession = Depends(get_session)):
    note = Note(title=body.title, content=body.content)
    session.add(note)
    await session.commit()
    return NoteOut(id=note.id, title=note.title, content=note.content)


# ---- app_mix: a logged-in user's feed, posts and new posts. The tables and
# data come from the benchmark's own init script (app_user, post). The login
# check follows FastAPI's security tutorial: an HTTPBearer dependency, with
# PyJWT decoding the HS256 token on every request. Only these routes use it.

JWT_SECRET = os.getenv("JWT_SECRET", "")


class AppUser(Base):
    __tablename__ = "app_user"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str]
    email: Mapped[str]
    bio: Mapped[str]


class Post(Base):
    __tablename__ = "post"
    __mapper_args__ = {"eager_defaults": True}  # created_at comes back from the INSERT

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("app_user.id"))
    title: Mapped[str]
    body: Mapped[str]
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class UserOut(BaseModel):
    id: int
    name: str
    bio: str


class FeedPostOut(BaseModel):
    id: int
    title: str
    body: str
    created_at: datetime


class FeedOut(BaseModel):
    user: UserOut
    posts: list[FeedPostOut]
    count: int


class PostIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    body: str = Field(min_length=1, max_length=5000)


class PostOut(FeedPostOut):
    user_id: int


bearer = HTTPBearer(auto_error=False)


async def current_user_id(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> int:
    unauthorized = HTTPException(status_code=401, detail="not authenticated", headers={"WWW-Authenticate": "Bearer"})
    if credentials is None:
        raise unauthorized
    try:
        claims = jwt.decode(credentials.credentials, JWT_SECRET, algorithms=["HS256"],
                            options={"require": ["exp", "sub"]})
        return int(claims["sub"])
    except (jwt.InvalidTokenError, ValueError):
        raise unauthorized from None


def feed_limit(limit: str = "20") -> int:
    """1-50; anything else is 400 (FastAPI's own query check would answer 422)."""
    if not (limit.isascii() and limit.isdigit()) or not 1 <= int(limit) <= 50:
        raise HTTPException(status_code=400, detail="limit must be an integer from 1 to 50")
    return int(limit)


UserId = Annotated[int, Depends(current_user_id)]
SessionDep = Annotated[AsyncSession, Depends(get_session)]


@app.get("/feed/", response_model=FeedOut)
async def feed(user_id: UserId, limit: Annotated[int, Depends(feed_limit)], session: SessionDep):
    user = await session.get(AppUser, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="user not found")
    posts = await session.scalars(
        select(Post).where(Post.user_id == user_id).order_by(Post.created_at.desc(), Post.id.desc()).limit(limit)
    )
    out = [FeedPostOut(id=p.id, title=p.title, body=p.body, created_at=p.created_at) for p in posts]
    return FeedOut(user=UserOut(id=user.id, name=user.name, bio=user.bio), posts=out, count=len(out))


@app.get("/posts/{post_id}", response_model=PostOut)
async def get_post(post_id: int, user_id: UserId, session: SessionDep):
    post = await session.get(Post, post_id)
    if post is None:
        raise HTTPException(status_code=404, detail="not found")
    return PostOut(id=post.id, user_id=post.user_id, title=post.title, body=post.body, created_at=post.created_at)


@app.post("/posts/", response_model=PostOut, status_code=201)
async def create_post(body: PostIn, user_id: UserId, session: SessionDep):
    post = Post(user_id=user_id, title=body.title, body=body.body)
    session.add(post)
    await session.commit()
    return PostOut(id=post.id, user_id=post.user_id, title=post.title, body=post.body, created_at=post.created_at)
