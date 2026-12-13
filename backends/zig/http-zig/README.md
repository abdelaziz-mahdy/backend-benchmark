# zig http.zig

Plain Zig backend: [http.zig](https://github.com/karlseguin/http.zig) server,
[pg.zig](https://github.com/karlseguin/pg.zig) Postgres driver, hand-written
SQL. Same REST contract as `backends/go/mux`.

## Pins

| What | Version | Where |
|---|---|---|
| Zig | 0.17.1 (official tarball, sha256 checked per arch) | `app/Dockerfile` |
| http.zig | master @ `0e7d52126def9a59882f7d12d44b2d535ded2162` | `app/build.zig.zon` |
| pg.zig | master @ `59e71ce87238b29a67b897e553d2b97db2cea75c` | `app/build.zig.zon` |

Both libraries' `master` branches target the latest stable Zig (0.17.x).
To bump: `zig fetch --save=httpz "git+https://github.com/karlseguin/http.zig#<commit>"`
(same for `pg`), update `version:` in `backend.yaml`, and the Zig version and
checksums in the Dockerfile.

## Setup

- 2 http.zig workers (from `BENCH_CPUS`, default 2) accept, parse and write;
  20 thread-pool threads run the handlers, which block on Postgres.
- `pg.Pool` of 20 connections, opened on demand. `/health` runs
  `migration.sql` once and answers 503 until it succeeds, like the Go backend.
- `ReleaseFast`, baseline CPU, static binary on `alpine:3.25.0`.
