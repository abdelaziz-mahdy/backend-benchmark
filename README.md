# Backend Benchmark

Compares backend frameworks under the same load, on the same machine, with the
same API. **[View the dashboard](https://abdelaziz-mahdy.github.io/backend-benchmark/)**

## The question it answers

What is the highest load each framework sustains while **p99 latency stays
under 100 ms and errors under 1%**, and what CPU and memory does that cost?
Peak throughput is reported as a secondary number.

## Backends

| Language | Web servers | Frameworks |
|---|---|---|
| C++ | Drogon | |
| C# | ASP.NET Core (minimal API) | ASP.NET Core MVC + EF Core |
| Dart | Relic (io, native) | Serverpod, Dart Frog |
| Elixir | Plug on Bandit | Phoenix |
| Go | gorilla/mux, Gin | |
| Java | Javalin | Spring Boot, Quarkus, FOAM3 |
| JavaScript | Express (Node, Bun), Fastify, Hono on Bun | NestJS |
| Kotlin | Ktor | |
| PHP | Slim | Laravel (Octane) |
| Python | FastAPI, Litestar | Django (sync, async) |
| Ruby | Roda | Rails |
| Rust | actix-web, axum | Loco |
| Swift | Hummingbird | Vapor |
| Zig | http.zig | |

Web servers route requests on an HTTP server with hand-written SQL;
frameworks are used their own way (ORM, migrations, DI).

Each backend lives in `backends/<language>/<framework>/` as a `backend.yaml`
manifest plus an `app/` folder. See [Contribution.md](Contribution.md) to add one.

## Scenarios

- `no_db` — static JSON, framework overhead only
- `db_read` — paged list and read-by-id over 10,000 seeded rows
- `db_write` — inserts
- `db_mixed` — 80% reads, 20% writes

## History

Every run is kept in `results/runs/`. Results from the earlier Locust-based
method are in `results/legacy/` and are not comparable with current runs
(see [results/legacy/README.md](results/legacy/README.md)).
