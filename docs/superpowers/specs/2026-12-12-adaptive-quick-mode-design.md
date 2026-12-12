# Adaptive quick mode (v5-quick)

Date: 2026-12-12. Approach picked by the user: search + calibrate.

## Why

The first full quick run (v4-quick) read about 12% below the deep step search
for the same backends, and some numbers were wrong for reasons the method
caused rather than the backends:

- The hold tried only 80%, 65% or 50% of the peak, so a backend that could
  hold 78% was reported at 65%. 78 of 152 scenarios fell to 65% or 50%.
- The peak came from one closed loop of 256 workers. Spring Boot slows down
  with 256 requests in flight but keeps up with a fixed rate twice as high,
  so its db_read read 9.6k against 19k in deep mode.
- About 18 backends tied at 118-132k on no_db because the load tool, on 4
  cores, could not send more. Nothing measured that ceiling.

The goal is accurate numbers in about the same time per scenario, and a
method that adapts to the machine it runs on.

## Non-goals

- No change to the SLO (p99 < 100 ms, errors < 1%, achieved >= 95%).
- No change to the burst and recovery phases.
- Deep mode stays as it is.

## Design

Per scenario, after the warm-up:

1. **Peak at two concurrencies.** Two closed loops of 10 s each, 64 and 256
   workers. The peak is the better of the two (and later, of any passing
   fixed-rate phase). Same 20 s as before.
2. **Binary search for the sustained rate.** Fixed-rate steps of 15 s. The
   first step is 80% of the peak. A pass raises the lower bound, a fail
   lowers the upper bound; the next step is halfway between. Before any pass,
   a fail drops to 60% of the failed rate. The upper bound starts at 120% of
   the peak, untested, since a fixed rate can beat a closed loop. It stops
   when the bounds are within 4% of the peak, after 6 steps, or when the next
   step would repeat a rate already tested. A failed step is followed by the
   usual settle (recovery) before the next.
3. **Confirm.** After 5 s idle, one 30 s hold at the best rate that passed.
   On a miss, again at 95%, 90% and 85% of it until one holds. The headline
   is the highest confirmed hold. Write scenarios need this: the table grows
   during the test, so a rate that held for 15 s early can miss for 30 s
   later. If nothing confirms, the headline is the best search step, marked
   unconfirmed.
4. **Burst and recovery** as before (2x peak, 10 s). If the burst gets its
   full rate through without errors, the probe was low, so one more confirm
   hold runs at 80% of what the burst got through.

Time: 20 s probe + up to 90 s search + 30-60 s confirm + 10 s burst, about
the same 2.5-3 min as v4 per scenario, with the sustained rate within about
4% of the real limit instead of up to 19%.

## Adapting to the machine

- **The fastest possible result, measured once per run.** Before the first
  backend, a tiny Go server built from the local golang image (no download)
  runs on the app's own two cores, and the load tool hits it from its usual
  cores and from the no_db layout. That is the most any backend can score on
  this machine: past it, the load tool and Docker's network set the number.
  (Scaling one measurement by cores was tried and dropped: at 100k a second
  the tool used under five of seven cores.) Stored in run.json.
- **More cores for the load tool when the database is idle.** no_db does not
  use Postgres, so its phases run the load tool on the database cores as
  well as its own. This raises the ceiling for the scenario where it bites.
- **Results near the ceiling are flagged.** Any probe or hold within 90% of
  the ceiling for the cores it ran on is marked `loadgen_bound`, so the
  dashboard can show "at the tool's limit" instead of ranking a tie.

## Data

Methodology `v5-quick`. Phase rows keep their columns; new phase names are
`probe-64`, `probe-256`, `search` and `confirm`. The quick summary keeps the
v4 keys and adds `confirmed`, `search_steps`, `precision_share` and
`loadgen_ceiling_rps`. steps.csv holds the search and confirm rows. The report
and the dashboard read the new phase names.

## Left to the builder

Exact constants may move after the first smoke runs; the run's params record
them.

## Findings from the smoke runs (2026-12-12)

- A smoke run that overlapped other heavy work on the Mac read 10-40% low
  with 1 s p99 spikes; on an idle machine the same backend gave Gin no_db
  99k (v4: 77k) and db_read 27.8k confirmed (v4: 24.7k). Load runs need the
  machine to themselves.
- Spring Boot's JVM was still warming up during the probes (peak 14k), and
  every search step passed up to the old 120%-of-peak cap (16.6k at p99
  2.5 ms). The search now grows 15% per pass until something fails, and a
  passing step raises the peak.
- The load tool now reports p99 for every second of a step, which tells a
  stall at a step's start (backlog from the step before) from a rate the
  app can't keep up with (p99 climbing the whole step). That led to the
  idle pause before a confirm and the confirm back-off ladder.
