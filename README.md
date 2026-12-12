# Backend Benchmark

How much traffic can each backend framework handle while staying fast? Every
framework gets the same API, the same machine, the same two CPU cores and the
same database, and the same load tool pushes it until it slows down.
**[View the dashboard](https://abdelaziz-mahdy.github.io/backend-benchmark/)**

## How to read the numbers

- **Sustained** (the main result): the most requests a second a framework
  handles while staying fast, meaning 99 of every 100 replies come back within
  100 ms and fewer than 1 in 100 fail.
- **Peak**: its top speed, even if replies got slow.
- **Burst**: what gets through when we suddenly send twice its peak.
- **Recovery**: how long it takes to answer normally again after the burst.

Processor and memory use are recorded too, so you can see what each result
costs. Results are only compared within one machine and one method.

## Backends

| Language | Web servers | Frameworks |
|---|---|---|
| C++ | Drogon | |
| C# | | ASP.NET Core (minimal API), ASP.NET Core MVC |
| Dart | Relic (io, native), Dart Frog | Serverpod |
| Elixir | Plug on Bandit | Phoenix |
| Go | gorilla/mux, Gin | |
| Java | Javalin | Spring Boot, Quarkus, FOAM3 |
| JavaScript | Express (Node, Bun), Fastify, Hono on Bun | NestJS |
| Kotlin | Ktor | |
| PHP | Slim | Laravel (Octane) |
| Python | FastAPI | Django (sync, async), Litestar |
| Ruby | Roda | Rails |
| Rust | actix-web, axum | Loco |
| Swift | | Hummingbird, Vapor |
| Zig | http.zig | |

A **framework** ships its own data layer: an ORM and schema migrations, built
in or as its own package. A **web server** handles routing and middleware and
leaves the database layer to you. Each backend's page on the dashboard lists
what it gives you and what ran during the test, with links to its docs.

Each backend lives in `backends/<language>/<framework>/` as a `backend.yaml`
manifest plus an `app/` folder.

## Tests

| Test | What every request does |
|---|---|
| `no_db` | returns a small fixed JSON reply: the framework's own speed |
| `db_read` | reads a page of 20 rows or one row, from 10,000 seeded rows |
| `db_write` | saves a new row |
| `db_mixed` | 8 in 10 read, 2 in 10 save, like a typical app |
| `app_mix` | a logged-in user loads a feed, opens a post or writes one; every request checks a login token (being added to every backend) |

How a run finds each result (a short search for the limit, a 30 s confirm, a
burst) is explained on the dashboard's "How we test" page and in
[bench/README.md](bench/README.md).

## Contribute with an AI agent

The repo is set up so a coding agent (Claude Code, Codex, Cursor, or any agent
that reads [AGENTS.md](AGENTS.md)) can do the work end to end. You need Docker
with at least 6 CPUs, Python 3 and Git. Open the repo in your agent and paste
one of these.

**Add a framework**

```text
Add <framework> (<language>) to this benchmark. Follow Contribution.md:
create backends/<language>/<framework>/ with backend.yaml and app/, implement
the API contract the way the framework's own docs recommend, fill in every
feature with an honest status and a docs link, and run
bench/run.sh --smoke --only <language>/<framework> until it passes. Then open
a pull request. Do not commit anything under results/.
```

**Run the benchmark on your machine and share the results**

```text
Run this benchmark on my machine and prepare my results for a pull request.
Follow "Submitting results" in Contribution.md: start from a clean checkout of
main, make sure nothing heavy is running, run
bench/run.sh --contributor <my-handle> (or --only a few backends), check that
every scenario in the new results/runs/<run_id>/run.json is ok, then commit
only that folder and open a pull request.
```

**Check or correct what a framework offers**

```text
Check the features block in backends/<language>/<framework>/backend.yaml
against the framework's official docs for the pinned version, and the app
code for anything marked used. Fix wrong claims with a docs link for each,
run cd bench && python3 -m pytest tests, and open a pull request explaining
each change.
```

**Make a backend fairer or faster**

```text
Look at backends/<language>/<framework>/app/ and check it runs the way the
framework recommends for production (release build, production server, both
CPUs used, about 20 database connections). Fix what is not, keep the API
contract in Contribution.md, run the smoke check, and open a pull request
that says what changed and why it is fair.
```

Agents and people follow the same rules: never edit an existing results
folder, keep the API contract, and say how a change affects fairness.

## Running it yourself

```bash
bench/run.sh --smoke                 # every backend builds and answers correctly
bench/run.sh --only go/gin           # one backend, about 12 minutes
bench/run.sh                         # everything, several hours
```

See [Contribution.md](Contribution.md) for the details.

## History

Every run is kept in `results/runs/`. Results from the earlier Locust-based
method are in `results/legacy/` and are not comparable with current runs
(see [results/legacy/README.md](results/legacy/README.md)).
