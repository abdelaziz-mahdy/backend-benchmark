# Contributing

## Repository layout

```
backends/<language>/<framework>/
  backend.yaml      # manifest: display name, versions, variants
  app/              # source + Dockerfile (Docker build context)
bench/              # shared runner, k6 scenarios, report generator
results/
  index.json        # every run, consumed by the dashboard
  runs/<run_id>/    # one folder per run, never overwritten
  legacy/           # v1 (Locust) results, kept for history
site/               # the dashboard, a static HTML site (Astro)
```

## Adding a backend

1. Create `backends/<language>/<framework>/app/` with the source and a `Dockerfile`.
   The app listens on port 8000.
2. Add `backends/<language>/<framework>/backend.yaml`:

   ```yaml
   name: go mux             # display name
   language: go
   framework: gorilla/mux
   homepage: https://github.com/gorilla/mux   # the framework's site or repo (https)
   kind: web_server         # framework: the project ships its own data
                            # layer, an ORM/model layer AND schema
                            # migrations, as part of the framework or as
                            # its own integration package and CLI.
                            # web_server: routing and middleware; you pick
                            # the database layer yourself.
   version: "1.8.1"         # framework version
   runtime: go 1.26
   variants:
     - id: postgres
       db: postgres          # or: none (backend stores data itself)
       pgbouncer: false      # optional, route DB traffic through pgbouncer
   # optional:
   # api_style: rest         # or serverpod_rpc, foam_rpc (see bench/README.md)
   # health_path: /health
   # notes: one line shown in the dashboard
   # What the framework gives you; shown next to its numbers. Every name
   # below must be present. used: built in and on the measured request
   # path; built_in: available but not used here; none: needs your own code
   # or another library. A mapping adds a note and a docs link. Add
   # `scope: [app_mix]` to a used feature that only the Everyday use routes run
   # (their login check), so other tests don't list it.
   features:
     routing: used
     validation: none
     serialization: none
     orm: { status: none, note: "hand-written SQL through database/sql" }
     migrations: none
     dependency_injection: none
     authentication: none
     permissions: none
     sessions: none
     admin_ui: none
     api_docs: none
     generated_client: none
     background_jobs: none
     caching: none
     realtime: none
   # How the app is run; shown on the dashboard so readers can judge fairness.
   implementation:
     server: net/http with gorilla/mux          # what answers HTTP, in which mode
     concurrency: goroutine per request          # how the 2 cores are used
     db_access: database/sql with lib/pq         # driver / ORM
     pool: "20 (SetMaxOpenConns)"                # DB connections
   ```

   `features` says what the framework does for you, so a framework that
   checks permissions on every request is not read like a bare router. Mark
   a feature `used` only when it runs on the benchmark's request path.
   `serialization` means the framework maps JSON to and from your types
   (binding, schemas, Codable, serde, Pydantic); a thin helper over the
   language's JSON library is `none`. `bench/tests` fails when a name is
   missing.

   `implementation` is four short sentences; keep them accurate when you change
   the app (the report shows the block recorded with each run, and falls back to
   the current manifest for runs made before the block existed).

3. Implement the API contract below. Read DB settings from
   `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`, `DATABASE_USER`, `DATABASE_PASSWORD`
   (defaults `db`, `5432`, `postgres`, `postgres`, `postgres`).
4. Run it the way it runs in production: release build, production server,
   and use the CPUs given in `BENCH_CPUS` (2) — e.g. one worker per CPU for
   single-threaded runtimes. Keep the DB pool at about 20 connections in total.
5. Check it: `bench/run.sh --smoke --only <language>/<framework>`.

That is all: the runner discovers every `backend.yaml`.

## Removing a backend

Delete its folder. Its past results stay under `results/` and remain visible
in the dashboard's history.

## API contract

| Endpoint | Behaviour |
|---|---|
| `GET /health` | 200 once ready (DB reachable when the variant uses one) |
| `GET /no_db_endpoint/` | small static JSON |
| `POST /notes/` | insert `{title, content}`, return the created row |
| `GET /notes/?limit=20&offset=N` | rows ordered by id, at most `limit` |
| `GET /notes/{id}` | one row, 404 when missing |

Create the table however the framework normally does (migrations, ORM). The
runner seeds data through `POST /notes/`, so table and column names are up to you;
ids must start at 1 on a fresh database.

### The Everyday use test (`app_mix`, opt in)

A backend runs this test once its `backend.yaml` has
`extra_scenarios: [app_mix]` (Postgres variants only). The tables `app_user`
(1,000 users) and `post` (50,000 posts) are created and filled by the
benchmark's database on start (`bench/sql/app_schema.sql`); do not create them.

Every request carries `Authorization: Bearer <JWT>` (HS256, secret in the
`JWT_SECRET` env var, user id in `sub`). Check the signature and expiry on
every request with the framework's own auth support, or the language's
most-used JWT library; answer `401` when the token is missing or bad. Check
only these three routes; the routes above must not run the check. Do not
cache tokens, users or replies.

| Endpoint | Behaviour |
|---|---|
| `GET /feed/?limit=20` | `limit` 1-50 (default 20, else `400`); read the user from `sub`, then their `limit` newest posts; reply `{"user": {"id", "name", "bio"}, "posts": [{"id", "title", "body", "created_at"}], "count": n}`, `created_at` in ISO 8601 UTC |
| `GET /posts/{id}` | one post with `user_id`, `404` when missing |
| `POST /posts/` | `{"title": 1-200 chars, "body": 1-5000 chars}`; `400` or `422` when invalid; `201` with the created post, `user_id` from the token |

Set `features.authentication` to `used`, naming the library. The smoke check
(`bench/run.sh --smoke --only <backend>`) tests all of this. Gin, FastAPI and
Spring Boot are reference implementations.

## Running benchmarks

```bash
bench/run.sh --smoke     # every backend builds and answers correctly
bench/run.sh             # quick run, about 12 min per variant (--mode deep: hours)
```

See [bench/README.md](bench/README.md) for options and what a run measures.

## Submitting results

Results from your own machine are welcome as a pull request.

1. Run on a clean checkout of `main` (the run is marked `dirty` otherwise),
   with nothing else heavy running. Docker needs at least 6 CPUs.
2. `bench/run.sh --contributor <your-handle>` (all backends, or `--only` a few).
3. Commit only the new folder `results/runs/<run_id>/` and open a PR.
   Do not edit other runs or any generated file.
4. CI validates the folder (`bench/report/report.py --check`).

Runs are compared only with runs from the same machine and methodology; the
dashboard groups them by machine.

## Results history

Each run writes to a new `results/runs/<date>_<machine>_<sha>_<rand>/` folder.
Nothing under `results/` is edited after it is written. The dashboard data
(`site/public/data/`) is generated from these folders by CI.
