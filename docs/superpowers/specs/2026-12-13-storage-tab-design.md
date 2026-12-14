# Storage tab: the same app on different stores

## Why

The main ranking measures frameworks, all on the same Postgres. People also
ask the other question: with a fast app in front, how much does the store
itself change? A Storage tab answers it by keeping the app fixed and swapping
the store, so the store is the bottleneck.

## What is measured

- **Axum** (the fastest app with a database in the v5 run: Everyday use
  32,750, read + save 44,800), four ways:
  - Postgres 19 (the main ranking's row, reused)
  - Postgres 19 behind PgBouncer (transaction pooling)
  - pgrust (Postgres rewritten in Rust, `malisper/pgrust:v0.4-beta`, a
    drop-in image: same protocol, settings, init scripts)
  - SQLite in the app's process (WAL, `synchronous=FULL`)
- **FOAM3**, three ways:
  - Postgres (the main ranking's row)
  - embedded as used today (box RPC, session, EasyDAO decorators, MDAO and journal)
  - direct: a plain REST handler that reads and writes the MDAO and journal
    without the session and RPC layers, the way FOAM code inside the server
    would
- Later: ready-made backends (PocketBase, phase 2).

## Fairness

- An app that keeps its store in its own process gets the database's cores
  and memory too (`embedded_store: true`): 5 cores and 4 GB, the same as the
  app (2 cores, 2 GB) and database (3 cores, 2 GB) together. Its row says so.
- Save safety is shown per store, because it changes write speed:
  Postgres and pgrust commit to disk before replying (`synchronous_commit=on`);
  SQLite with `synchronous=FULL` does too; FOAM's journal is written but not
  synced to disk.
- Storage variants carry `group: storage`: they appear on the Storage tab,
  not in the main ranking, where every app has 2 cores and the same Postgres.

## Bench changes

- `db: pgrust` runs a `pgrust` compose service (network alias `db`, same
  cpuset, memory, settings and init script as `db`); stats count it as the
  database.
- `embedded_store: true` widens the app's cpuset to the app and database
  cores, sets `BENCH_CPUS` and memory to match, and keeps the load tool off
  those cores in every test.
- `group: storage` passes through the report to the site.

## Site

A Storage tab: one table per app (rows = stores, columns = tests), each row
with its store, cores and save safety; a short plain-language reading of the
result first.
