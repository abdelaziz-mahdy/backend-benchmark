# Quick mode and more backends

Date: 2026-12-11. Status: approved in conversation ("5 h for everything seems good,
build all the new ones").

## Why

The dashboard splits backends into web servers and frameworks, but only five
frameworks exist and Go, Rust, JavaScript, C# and Zig have none. A full run of
today's 17 variants takes about 33 h (3 reps of the step search), so adding
backends is impractical. A short run that still answers "how fast, does it hold
steady load, does it survive a burst" is good enough to publish.

## Goals

- Quick mode becomes the default run and the published result. One rep,
  about 2 minutes per scenario, about 8 minutes per variant, about 5 h for
  every backend (35 variants).
- The deep step search stays available (`--mode deep`) but is not run by default.
- 18 new backends, one web server and one framework per language where the
  ecosystem has both.

Non-goals: dashboard redesign (planned next, separately); changing the API
contract or scenarios.

Anti-goals: numbers that favour runtimes that warm up fast (an ultra-short
ramp would); mixing quick and deep results in one comparison.

## Quick mode (approach A of three)

Considered:

- A. Capacity probe, then hold and burst. Picked: fast, low noise (same
  trick as `hotpath ab`).
- B. One fast ramp, limit where p99 breaks. Rejected: per-second cuts are
  noisy and JIT runtimes are still cold when the ramp hits their limit.
- C. Today's ladder with 10 s steps, 1 rep. Rejected: 4 to 5 min per
  scenario and no burst test.

Per variant: one container, seeded once, scenarios in the order
no_db, db_read, db_mixed, db_write (writes last so reads see the seeded table).
Per scenario:

1. Warm-up: closed loop for 20 s (10 s for later scenarios, the runtime is
   already warm).
2. Capacity probe: closed loop, 256 workers, 20 s. Result: peak req/s.
3. Sustained: open loop at 80% of peak for 60 s. Pass = the existing SLO
   (p99 < 100 ms, errors < 1%, achieved >= 95%). If it fails, 30 s tries at
   65%, then 50% of peak. The highest passing sustained rate is the headline number,
   the same meaning as the old "sustainable req/s".
4. Burst: open loop at 2x peak for 10 s. Records errors, p99, achieved.
5. Recovery: seconds until the health path answers fast again (existing
   `recovery.wait_recovered`).

Methodology id `v4-quick`; deep stays `v3`. The report never compares across
methodologies (it already groups by machine and methodology).

Output per scenario `rep-1/`: `phases.csv` (one row per phase), `steps.csv`
(the open-loop phases as step rows, so today's report and dashboard keep
working until the redesign), `timeseries.csv`, `meta.json`, vegeta summaries.

## New backends

Each in `backends/<language>/<name>/`, same contract, 2 CPUs, about 20 DB
connections, production server. Frameworks use the framework's own way
(ORM, migrations, DI); web servers use a plain driver with hand-written SQL.

| Language | Web server | Framework |
|---|---|---|
| Go | Gin | (none mainstream) |
| Rust | axum | Loco |
| JavaScript | Fastify (Node), Hono (Bun) | NestJS |
| Python | Litestar | (Django exists) |
| Java | Javalin | Quarkus |
| C# | (minimal API exists) | ASP.NET Core MVC + EF Core |
| Dart | (Relic exists) | Dart Frog |
| PHP | Slim | Laravel (Octane) |
| Ruby | Roda | Rails |
| Elixir | Plug + Bandit | Phoenix |
| Kotlin | Ktor | (Spring Boot exists) |
| Swift | Hummingbird | Vapor |
| C++ | Drogon | |

18 backends. Builder's call: exact versions (latest stable), pool settings
inside the about-20 rule, workers per CPU for single-threaded runtimes.

## Refactor

Split `bench/bench.py`: the deep step search moves to `benchlib/deep.py`,
quick mode lives in `benchlib/quick.py`, shared stack/bookkeeping stays in
`bench.py`. Further de-duplication only where code repeats.

## Done when

- `bench/run.sh --smoke` passes for all backends.
- A quick run of a few backends finishes in about 8 min per variant and the
  report builds.
- Tests for the quick-mode logic pass; existing tests pass.
