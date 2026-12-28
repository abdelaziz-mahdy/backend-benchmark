# AGENTS.md

Guidance for AI coding agents (and people) working in this repository.

## Project overview

A multi-language backend benchmarking suite. Each backend runs in Docker
against PostgreSQL (or its own store) on two CPU cores and is load-tested with
[loadpump](https://github.com/abdelaziz-mahdy/loadpump). Quick mode (default)
measures a peak, searches for the highest rate the backend holds while 99% of
replies come back within 100 ms, confirms it for 30 s, then sends a burst;
deep mode runs fixed-rate steps for hours. Results are append-only history,
shown by the dashboard (GitHub Pages).

## Layout

- `backends/<lang>/<framework>/backend.yaml`: manifest (name, kind, versions,
  variants, features, implementation)
- `backends/<lang>/<framework>/app/`: source + Dockerfile, serves on port 8000
- `bench/`: compose stack, request lists, runner, report generator, tests
- `results/runs/<date>_<machine>_<sha>_<rand>/`: one folder per run, never edited
- `results/legacy/`: v1 Locust results, kept for history
- `site/`: the dashboard, a static HTML site (Astro) published to GitHub Pages
  (comments there that cite `benchmark-app/...` mean the Flutter dashboard it
  replaced, removed on 2026-12-13; it is in git history)

## API contract (every backend)

`GET /health`, `GET /no_db_endpoint/`, `POST /notes/`,
`GET /notes/?limit=&offset=`, `GET /notes/{id}`. Backends that opt in to the
Everyday use test (`extra_scenarios: [app_mix]`) also serve `GET /feed/`,
`GET /posts/{id}` and `POST /posts/` behind a JWT check. Details in
[Contribution.md](Contribution.md). DB settings from
`DATABASE_HOST/PORT/NAME/USER/PASSWORD` (defaults db/5432/postgres/postgres/postgres).

## Commands

```bash
bench/run.sh --smoke --only go/mux   # build + check one backend, no load
bench/run.sh --only go/mux           # quick run of one backend (~12 min)
bench/run.sh                         # quick run of everything
bench/run.sh --mode deep             # step search, 3 reps, hours
python3 bench/report/report.py       # regenerate the dashboard data
cd bench && python3 -m pytest tests  # runner and report tests
cd site && npm run dev               # the dashboard, after report.py
```

## Rules

- **Never edit or delete anything under `results/runs/` or `results/legacy/`.**
  A new run writes a new folder; commit only that folder.
- **Do not commit generated files:** `site/public/data/`, build output.
- **Load tests need an idle machine.** Do not run builds, other benchmarks or
  heavy tools while `bench/run.sh` is measuring; results read 10-40% low.
- **Keep the API contract.** A backend that answers differently is not comparable.
- **Use each framework the way its docs recommend for production**
  (release build, production server, both CPUs, about 20 DB connections).
  Say in the PR how a change affects fairness.
- **`kind`:** `framework` when the project ships its own ORM and schema
  migrations (built in, or its own integration package and CLI); otherwise
  `web_server`.
- **`features`:** `used` only when it runs on the measured request path;
  `built_in` when the framework or its own first-party package provides it;
  `none` for your own code or third-party libraries. Give a docs link for
  anything that is not obvious. A used feature that only the Everyday use routes
  run (the JWT check) gets `scope: [app_mix]`. `bench/tests` checks every
  name is present.
- Before opening a PR: `bench/run.sh --smoke --only <backend>` for backend
  changes, and `cd bench && python3 -m pytest tests` for runner/report changes.
