# Dashboard after quick mode: what stays, moves, goes

Draft for review, 2026-12-11. Nothing is built yet. Each line is a proposal:
**keep**, **change**, **move** or **drop**. Confirm or correct each one
before any code changes.

Why change anything: the site was built for 13 backends and the step search.
It now has 38 variants, and quick runs record a capacity peak, a sustained
rate, a burst and a recovery time instead of a ladder of steps.

## Site frame (top bar, footer)

| Today | Proposal |
|---|---|
| Results, History, Method, Contributions tabs | keep |
| GitHub, Code on GitHub, Add your framework links | keep |
| Change run button ("Show the results of another run") | keep; a quick run and a deep run are listed as different methods |

## Who's fastest (home, `/`)

| Today | Proposal |
|---|---|
| Ranked list for one test | keep; 38 rows, so it needs the filters below |
| Show: All / Web servers / Frameworks | keep |
| What to show (Measure picker: replies a second, most at any speed, median, p99, processor, memory, bytes) | change: "Replies a second" becomes the sustained rate; "Most at any speed" becomes the probe peak; add **Burst** (what got through and p99) and **Recovery** (seconds) |
| (new) Language filter | add: chips per language, so "all Rust" or "web servers in Python" is one tap |
| More about <name>, Find a framework, Compare frameworks, See all results | keep |
| (new) "Does more per request" marker | add: rows whose request path runs features beyond routing and JSON (ORM, validation, auth, permissions, sessions) get a short marker naming them |

## Find a framework (`/one/<key>`)

| Today | Proposal |
|---|---|
| Framework picker | keep; group by language, mark web server / framework |
| Implementation card (server, concurrency, DB access, pool; code links) | keep |
| (new) Features table | add: the 15 features from `backend.yaml` `features:`, each marked used here / built in / not included, with its note and docs link |
| Step charts (load vs replies, load vs p99) | change: for quick runs, one chart of the phases: probe peak, sustained (pass/fail), fallback, burst, with p99 per phase |
| CPU / memory over time charts | keep (time axis marked by phase) |
| History chart per test | keep (per method) |
| Open compare (n), See all results | keep |

## All results (`/all`)

| Today | Proposal |
|---|---|
| Table of every backend x test, sortable | keep; columns become peak, sustained, p99 at sustained, burst p99 and errors, recovery, CPU, memory |
| Also show the lowest and highest try | drop for quick runs (one rep); keep for deep runs |
| Show filter (kind) | keep, plus the language filter |

## Compare (`/compare`, up to 4)

| Today | Proposal |
|---|---|
| Add a framework, Clear all, Undo | keep |
| Which test picker | keep |
| Race replay animation | change: replay the phases (probe, hold, burst) instead of the ladder; or drop if it no longer reads well. Your call. |
| Step charts side by side | change: phase charts side by side |
| Show over time (CPU, memory) | keep |
| (new) Features side by side | add: one row per feature, so the trade-off sits next to the numbers |

## History (`/history`)

| Today | Proposal |
|---|---|
| Number to show, Test pickers | keep |
| Runs grouped by machine and method | keep; v4-quick starts a new line, earlier v3 numbers stay under "deep" |

## Method (`/method`)

| Today | Proposal |
|---|---|
| Run picker, "See the exact code used for this run" | keep |
| "The traffic", "To pass a step", setup diagram | change: describe quick mode (probe, hold at 80/65/50%, burst, recovery); keep the step search as "deep mode" further down |

## Contributions (`/contributions`)

| Today | Proposal |
|---|---|
| Contributors list, Try again on error | keep |

## Open questions for you

1. Headline number on the home list: the sustained rate (what it holds within the
   100 ms p99 limit, today's meaning) or the probe peak (the most it answers)?
   Proposal: sustained stays the headline, peak next to it.
2. Race replay: rework for phases, or drop?
3. Language filter as chips, or a dropdown? With 14 languages, chips wrap to
   two lines on a phone.
