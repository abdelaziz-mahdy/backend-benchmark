# Design: `app_mix`, a scenario shaped like a real API

Status: proposed, awaiting approval. Date: 2026-12-12.

## Why

Today's four scenarios (`no_db`, `db_read`, `db_mixed`, `db_write`) measure a
bare request path: no login check, replies of a few hundred bytes, one query per
request, ids spread evenly. Real APIs differ in exactly those places, and those
places are what frameworks sell (auth middleware, validation, JSON speed). The
user wants a test whose numbers are closer to how people actually use these
systems, so a reader can see what a framework costs once it does real work.

## Goals

- One new scenario, `app_mix`, where every request carries a login token that
  the backend checks, replies are several KB, and the main read does two
  queries.
- Traffic shaped like a real app: mostly reads, a few hot users, some writes.
- Same quick (v5) and deep procedures as the other scenarios, so the numbers
  sit next to them on the dashboard.
- Implemented in every REST backend on Postgres, plus Serverpod.

## Non-goals

- Changing the four existing scenarios or their endpoints. Past runs stay
  comparable.
- Measuring JWT signing or login flows (tokens are issued by the bench, once).
- Sessions, cookies, OAuth, rate limiting, caching layers.

## Anti-goals (would make it a failure even if it runs)

- A backend caching verified tokens, the user row, or replies across requests.
  Every request must verify the signature and run both queries.
- Hand-rolled shortcuts that the framework's users would not write (e.g.
  skipping the JSON body check, string-concatenating the reply) unless that is
  the framework's documented way. The point is typical code, not the fastest
  possible code.
- Breaking or slowing the existing scenarios.

## Approaches considered

- **A. Realistic traffic on the existing endpoints** (hot items, varied pages).
  No backend changes, but the work per request stays the same, so it cannot
  show the cost of auth, payload size or extra queries.
- **B. One new "app request" scenario with its own endpoints.** Chosen by the
  user. Closest to real use; costs one implementation per backend.
- **C. Add the token and larger bodies to `/notes/`.** Same per-backend cost
  as B, but it changes what the old numbers mean. Rejected.

## Data

Owned by the bench, not by the backends, so every backend reads identical data
and nobody writes seed endpoints.

- `bench/sql/app_schema.sql`, mounted into the `db` service at
  `/docker-entrypoint-initdb.d/`. Postgres runs it on first start, so the
  tables exist before any backend boots (ORMs that check the schema at start,
  e.g. Spring JPA, Loco, Rails, see them).

```sql
CREATE TABLE app_user (
  id    integer PRIMARY KEY,
  name  text NOT NULL,
  email text NOT NULL,
  bio   text NOT NULL
);
CREATE TABLE post (
  id         bigserial PRIMARY KEY,
  user_id    integer NOT NULL REFERENCES app_user(id),
  title      text NOT NULL,
  body       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX post_user_newest ON post (user_id, created_at DESC, id DESC);
```

- Seed in the same file with `generate_series`: 1,000 users, 50 posts each
  (50,000 posts). Post bodies are fixed ~300-character strings, so a feed of 20
  posts is about 8 KB of JSON. `created_at` is spread over the past year so
  ordering is real. Then `ANALYZE`.
- The existing `VACUUM ANALYZE` after seeding already covers these tables.

## Auth

- HS256 JWT. The secret reaches every backend as `JWT_SECRET` (new env var in
  `compose.yaml`, fixed value, not a real secret).
- Claims: `sub` (user id as a string), `iat`, `exp` (fixed far-future time).
- The bench pre-builds one token per user in Python (`hmac` + `base64`, no new
  dependency) and puts it in each request's `Authorization: Bearer <token>`.
- Backends verify signature and `exp` on every request with the framework's
  usual JWT path: its built-in auth/JWT support if it has one, otherwise the
  most-used library for the language. Missing or bad token: `401`. Recorded in
  each manifest under `features.authentication` (status `used` plus the
  library), so readers can weigh it.

## Endpoints (all require the token)

1. `GET /feed/?limit=20`
   - `limit`: integer 1-50, default 20; anything else is `400`.
   - Query 1: `SELECT id, name, bio FROM app_user WHERE id = $sub` (`404` if
     none).
   - Query 2: `SELECT id, title, body, created_at FROM post WHERE user_id = $1
     ORDER BY created_at DESC, id DESC LIMIT $2`.
   - `200` with
     `{"user":{"id","name","bio"},"posts":[{"id","title","body","created_at"}],"count":n}`,
     `created_at` as ISO 8601 in UTC.
2. `GET /posts/{id}`: `200` with one post (same fields plus `user_id`), `404`
   if missing.
3. `POST /posts/` with `{"title": string 1-200 chars, "body": string 1-5000
   chars}`; unknown fields ignored; `user_id` comes from the token. Invalid body:
   `400` or `422` (both accepted, frameworks differ). Valid: `201` with the
   created post.

Serverpod (`serverpod_rpc`) gets the same three operations as methods on an
`app` endpoint, token in the `Authorization` header, same JSON shapes inside its
envelope. FOAM is left out (work-laptop only, and its embedded variants have no
Postgres); its manifests simply do not list `app_mix`.

## Load

- Mix per request: 60% feed, 25% post by id, 15% create.
- Feed users drawn Zipf-like (s = 1.0 over the 1,000 users), so a few users are
  hot, as in real apps. Post ids uniform over the seeded 50,000. Writes use the
  drawn user's token.
- `targets.py` gains `app_mix` in `pick()`; `scenarios/app_mix.js` mirrors it
  for k6 (deep mode), as the other scenarios do.
- Order in a run: `no_db`, `db_read`, `db_mixed`, `app_mix`, `db_write`
  (`db_write` stays last for the `note` table; `app_mix` writes only touch
  `post`).
- Quick mode: the same v5 procedure. About 3 minutes more per variant, about
  1.7 hours more per full run.
- Calibration: replies are ~8 KB, so the load tool's ceiling is lower than with
  the tiny `no_db` reply. The calibration server gains an 8 KB reply route and
  one more measurement on the default layout (about 30 s, once per run), used
  for `app_mix`'s `loadgen_bound` flag.

## Manifests and rollout

- `manifest.ALL_SCENARIOS` and `DB_SCENARIOS` gain `app_mix`. A backend runs it
  only once it is implemented: until then its manifest's `scenarios` list leaves
  it out, so partial rollout never breaks a run.
- `bench/run.sh --smoke` checks the contract for any backend listing `app_mix`:
  good token `200` with 20 posts and > 6 KB, bad token `401`, `limit=0` `400`,
  invalid body `400/422`, valid create `201`.
- Order of work:
  1. Bench side (schema, tokens, targets, k6 script, calibration, smoke checks,
     tests) plus three reference backends (Gin, FastAPI, Spring Boot). Smoke +
     a short quick run of those three.
  2. Remaining backends in batches by language, one PR per batch, each green on
     smoke.
  3. Full run.

## Dashboard

- `models/tests.dart`: new `TestInfo('app_mix', ...)` titled "Real app",
  described in one line as "Logged-in users loading a feed, opening posts and
  writing new ones". Own icon.
- Backends without `app_mix` results show it as not tested, as today for
  missing scenarios.
- How we test page: one section on what `app_mix` does and why.

## Calls I made (correct any)

- Bench-owned schema and seed via the Postgres init script, instead of seeding
  through the API.
- 1,000 users x 50 posts, 20-post feeds of about 8 KB.
- HS256 with a fixed secret; the framework's usual JWT path, recorded in
  `features`.
- `400` or `422` both accepted for an invalid body.
- FOAM left out; Serverpod in RPC form.
- Zipf hot users for the feed only.
- Extra calibration measurement for the larger reply.

## Left to the builder

- Per-framework code style, within the anti-goals above.
- Exact seed text and the `created_at` spread.
- Exact Zipf sampling code, as long as Python and k6 draw the same mix.
