# bench — benchmark runner

Requires Docker (at least 6 CPUs given to Docker) and Python 3.10+.
`run.sh` uses [uv](https://docs.astral.sh/uv/) for PyYAML when available,
otherwise `pip install pyyaml` first.

```bash
bench/run.sh --list                          # discovered backends
bench/run.sh --smoke                         # build + check every endpoint, no load
bench/run.sh                                 # quick run: every backend and scenario, ~8 min per variant
bench/run.sh --only go/mux,python            # substring of backend path or key
bench/run.sh --scenario db_read              # subset
bench/run.sh --mode deep                     # the step search: 3 reps, about 1.5 h per variant
bench/run.sh --run-id <id>                   # resume / append to an existing run
bench/run.sh --force                         # ignore results cached from earlier runs
bench/run.sh --contributor <handle>          # optional, stored in run.json
python3 bench/report/report.py               # rebuild dashboard data
python3 bench/report/report.py --check       # validate results/, exit 1 on problems
```

## What a run does

### Quick mode (default, methodology v5-quick)

One container per variant, seeded once (10,000 notes through the API, then
`VACUUM ANALYZE`). Scenarios run in the order `no_db`, `db_read`, `db_mixed`,
`db_write` (writes last, so the reads see the seeded table). Per scenario,
about three minutes:

| Phase | Load | Records |
|---|---|---|
| warm-up | closed loop, 256 workers, 20 s (10 s after the first scenario) | |
| probe-64, probe-256 | closed loops, 64 then 256 workers, 10 s each | peak: the most successful replies per second of the two (some backends slow down with many requests in flight) |
| search | fixed-rate steps of 15 s: first 80% of peak, then 15% higher after each pass until one fails, then halfway between the best rate that passed the SLO and the lowest that failed (60% of a miss if nothing passed yet), up to 7 steps, until the two are within 4% of peak. A passing step raises the peak. A step ends early once it cannot pass any more: over 1% of all the requests it would send were slow or failed. A miss under 90% of the peak runs once more, and so does one under the peak that ended in its first 2 s: the backend has just answered more than that, so a pause of the machine or its disk is the likelier cause | the limit, to within 4% of peak |
| confirm | 5 s idle (or the wait after a miss), then fixed rate for 30 s at the best search rate. A rate is out when it misses twice, since one short pause of the machine can end a hold (one miss per rate in the first 2 s is not counted); then 95%, 90%, 85% of it and so on until one holds | the headline: the highest confirmed rate |
| burst | fixed rate, 2× peak, 10 s | errors, p99, what got through (requests sent in those 10 s and answered, however late, divided by 10 s; reads high for a backend that needs long to work off the queue) |
| recovery | health path polled after the burst | seconds until it answers fast (under 100 ms) three times in a row |
| confirm (after burst) | only if the burst got its full rate through without errors (p99 not asked): 80% of what it got through, 30 s | the closed loops understated this backend, so this hold can raise the headline and the peak |

A failed step is followed by a wait for the backlog to drain before the next.
In a closed loop each worker sends its next request as soon as the reply
arrives, so the rate settles at what the app can answer without stepping.
The headline is the highest confirmed rate that met the SLO, the same meaning
the step search's result has (`confirmed: false` when only a 15 s search step
passed). Output per scenario in `rep-1/`: `phases.csv` (every phase),
`steps.csv` (search and confirm steps, for the step charts), `timeseries.csv`,
the load generator's summaries (`vg-<rate>-<phase>.json` for fixed rates,
`vg-<phase>.json` for the closed loops), and `meta.json` with a `quick` summary.

**Adapting to the machine.** Once per run, before the first backend, a
do-nothing server (`bench/calibrate/`) runs on the app's cores and the load
tool hits it from its own cores; the best rate is stored in `run.json` as
`params.loadgen` (total and per core). A probe within 90% of
that ceiling, scaled to the cores it ran on, or a load tool that used nearly
all of its cores, marks the scenario `loadgen_bound`: the number says how fast
the tool is, not the backend. `no_db` leaves Postgres idle, so its phases give
the load tool the database cores as well.

On a laptop the runner only measures on mains power: before each scenario
it waits for the charger, and a scenario during which the charger was pulled,
even for a moment, is thrown away and measured again (`power_retries` in its
`meta.json`). Deep mode does the same per rep.

All backends (38 variants) take about 5.5 h. Quick and deep results are never
compared: the report groups runs by machine and methodology.

### Deep mode (`--mode deep`, methodology v3)

For each backend × variant × scenario × rep:

1. Start the shared stack (`compose.yaml`): `db` (Postgres 19), optional
   `pgbouncer`, and the backend, each pinned to its own CPU set.
2. Wait for the health path, then for DB scenarios insert 10,000 notes through
   the API (`scenarios/seed.js`), so every backend is seeded the same way.
3. Warm up for 30 s, then step the load with k6's open-model
   `constant-arrival-rate` executor: 250, 500, 1k … 64k requests/s, 30 s each.
   Reps 2 and 3 skip the steps below a quarter of rep 1's result (they always
   pass), so with rep 1 at 23k they start at 8k.
4. Stop at the first step that misses the SLO (p99 < 100 ms, errors < 1%,
   achieved ≥ 95% of target), then halve the gap between the last passing and
   first failing rate up to 4 times, stopping once it is under 6% (methodology
   v2.1; v2 tested a single midpoint). A failing step that missed only p99
   while its p90 stayed under 50 ms (half the limit) is run once more: the app
   kept up and a short pause, not the load, made its slowest 1%. The first
   try is kept in the rep's `meta.json` (`retried_steps`) and as
   `vg-<rate>-try1.json`. After every failing step the runner
   waits until the health path answers in < 100 ms three times in a row (max
   30 s, then 5 s more) so a backlog left by the overload does not poison the
   next probe; the wait is stored per step as `recovery_s`. If the app is still
   not answering after 30 s (e.g. it ran out of memory), the runner restarts
   its container (data kept), re-warms it for 15 s at the last passing rate and
   continues; the step is marked `restarted` and the dashboard shows ‡.
5. Sample CPU and memory of every container each second; tear down.

| Scenario | Requests |
|---|---|
| `no_db` | `GET /no_db_endpoint/` |
| `db_read` | 50% `GET /notes/?limit=20&offset=N` (N < 200), 50% `GET /notes/{id}` (any of 10k) |
| `db_write` | `POST /notes/` |
| `db_mixed` | 40% paged list, 40% by id, 20% create |

### CPU sets

Sized from the CPUs Docker reports: app `0-1`, Postgres `2-3` (`2-4` from 10
CPUs up), k6 the rest (keeping one spare from 10 CPUs up). The split is stored
in `run.json`. A step where k6 itself used over 75% of its cores is flagged
`k6_bound`: results there are limited by the load generator, not the app.

## Output

```
results/runs/<date>_<machine>_<sha>_<rand>/
  run.json                                   machine, Docker, params, per-backend status
  <backend>/<scenario>/rep-<n>/
    steps.csv        one row per load step
    timeseries.csv   per-second CPU/memory by container role
    k6-<rate>.json   raw k6 summary per step
    meta.json        status, image digest, versions
```

Nothing is overwritten. If a newer run on the same machine and methodology
finds results for the same image digest, it records `"status": "cached"` and
points at that run instead of measuring again.

`report/report.py` turns `results/` into `site/public/data/` (`index.json`,
`history.json`, and per run a `summary.json` plus one JSON per backend). Those
files are generated, not committed.

## Backend API styles

Backends implement the REST contract in `Contribution.md`. A framework whose
native API is RPC can set `api_style` in `backend.yaml`; `serverpod_rpc` maps
the same four operations to `POST /note/<method>` (see `scenarios/lib.js`).

`foam_rpc` sends what FOAM's own client sends for a service call: `POST
/service/noteService` with a `foam.box.Envelope` holding a
`foam.box.SessionedMessage` (one `sessionId` for the whole load generator,
i.e. one API client, as FOAM's `SessionClientBox` adds to every call; a
session per k6 VU ran FOAM out of heap under overload because k6 spawns
thousands of VUs then) around a `foam.box.RPCMessage`
(`name` = the `NoteService` method, `args` = `[null, ...]`, the null being
the Context argument). Without the session wrapper FOAM journals a new
anonymous session on every request and all calls queue on that one file
journal — methodology v2.1 runs before this fix measured that, not FOAM.
It reads back an Envelope with
an `RPCReturnMessage` (result in `data`). FOAM reports exceptions as an
`RPCErrorMessage` with HTTP 200, so for this style k6 reads the body and
counts such replies in the `rpc_failed` metric, which the runner adds to the
error rate (`benchlib/slo.py`). The smoke test unwraps replies with
`benchlib/foam_rpc.py`; a missing note returns `null` instead of 404.
