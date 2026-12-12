# HTML Dashboard Rebuild Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Flutter web dashboard with an Astro static site whose numbers are in the HTML, with every current action kept and a strong Compare page.

**Architecture:** `report.py` writes split JSON into `site/public/data/`. Astro builds the latest run's pages at build time. Pure TypeScript renderers return SVG/HTML strings, used at build time and in the browser (Compare, `?run=`). Small page scripts handle sort, filter, search, the compare tray and chart hover.

**Tech Stack:** Astro (latest stable), TypeScript, Vitest, Node 26, Python 3 (`report.py`), GitHub Pages.

**Spec:** `docs/superpowers/specs/2026-12-12-html-dashboard-rebuild-design.md`; inventory `docs/planned-work/2026-12-12-html-rebuild-inventory.md`.

## Global Constraints

- Site lives in `site/`, base path `/backend-benchmark/next/` until cutover, then `/backend-benchmark/`. All links go through one `href()` helper so the switch is one line.
- Copy is ported from `benchmark-app/lib/models/plain.dart`, `tests.dart`, `screens/views/ranking.dart` (the reworded column tips), `method_screen.dart`. Plain meaning first, exact rule second. No new wording without a reason.
- Tokens from `benchmark-app/lib/utils/theme_constants.dart` and `colors.dart`. Logos from `benchmark-app/assets/logos/` on the fixed tiles (white light, `#161A21` dark).
- zezo-ux rules apply (one filled primary per card, Cancel/stop left, 48 px targets, no text under 12 px, 70-character reading width, `prefers-reduced-motion`, no hidden-only actions).
- With JS off, the latest run's ranking, framework pages, method and contributions show every number and sentence.
- Start page: at most 100 KB of JS and data (compressed) before first paint.
- Do not edit or remove `benchmark-app/` (cutover is after the user's review).
- No `npm`/`node`/Flutter builds while a benchmark run is going.
- Commits: plain messages, no AI attribution, never amend or force push.

## Review Focus

- A backend missing a test (e.g. no `app_mix` yet): its row says "not tested", not `0` or a crash. Task 2 test.
- v4 and deep runs opened with `?run=`: no v5-only field may be required. Tasks 2 and 4 test against a v4 fixture and a deep fixture.
- Compare with an unknown key in `?k=` or more than four keys: drop the bad or extra keys and say so, like the Flutter "set aside" note. Task 4 test.
- Dark mode contrast of the logos and the phase chart colours: Task 7 visual pass, plus the contrast script `benchmark-app/tool/logo_contrast.py`.
- Phone width (375 px): the ranking table becomes cards or scrolls inside its own box, never the page. Task 7 visual pass.

---

### Task 1: Scaffold, data split, frame, checks in CI

**Files:**
- Create: `site/` (Astro + TypeScript + Vitest); `site/src/lib/data.ts`, `site/src/lib/href.ts`, `site/src/styles/tokens.css`, `site/src/layouts/Frame.astro` (wordmark, How we test, More menu, footer, dark mode); `site/scripts/check-static.mjs`
- Modify: `bench/report/report.py` (new `write_site_data(out_dir)`: `index.json`, `<run>/summary.json`, `<run>/<backend>.json`), `.github/workflows/` dashboard checks (add a `site` job: `npm ci`, `npm test`, `npm run build`, `node scripts/check-static.mjs`)
- Test: `bench/tests/test_report.py`, `site/src/lib/data.test.ts`

**Interfaces:**
- Produces: `loadIndex(): RunIndexEntry[]`, `loadSummary(runId): RunSummary`, `loadBackend(runId, key): BackendDetail` (build-time `fs`, browser `fetch`, same types); `href(path: string): string`; `Frame` layout with `title`, `description` props.

- [ ] **Step 1:** Failing tests:
  - pytest: `summary.json` holds every backend's per-test headline numbers but no time series, and is under 1/5 of the full run file's size; `<backend>.json` holds the rest.
  - Vitest: `loadSummary` parses a v5 fixture, a v4 fixture and a deep fixture copied from `benchmark-app/test/fixtures`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. `check-static.mjs` reads `dist/**/*.html` and fails if any page lacks `<title>`, a description or a single `<h1>`.
- [ ] **Step 4:** `npm test && npm run build && node scripts/check-static.mjs`, plus `pytest`. Expected: PASS.
- [ ] **Step 5:** Commit `site: scaffold Astro dashboard with split data`.

### Task 2: Ranking (`/` and `/test/<scenario>/`)

**Files:** `site/src/pages/index.astro`, `site/src/pages/test/[scenario].astro`, `site/src/components/Ranking.astro`, `site/src/lib/copy.ts` (test names and descriptions, column tips, `sloPhrase`, `errorPhrase`), `site/src/scripts/ranking.ts` (sort by Sustained/Peak/Burst/Recovery, kind and language filters, search, "/" focus, compare toggles and tray), `site/src/lib/render/bars.ts`.

- [ ] **Step 1:** Failing tests:
  - Built `/` HTML (no JS) contains every backend's name and its Sustained value, formatted as in Flutter (`49,200`).
  - The capped note appears when any result is `loadgen_bound`.
  - A backend without the test shows "not tested".
  - Each column tip's text is also printed under the table.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. Rows are a real `<table>`, carrying `data-` attributes that sort and filter read.
- [ ] **Step 4:** Run tests, build and `check-static`. Also check the page in the browser pane at 1280 px and 375 px, light and dark.
- [ ] **Step 5:** Commit `site: ranking pages`.

### Task 3: Chart renderers and the framework page (`/backend/<key>/`)

**Files:** `site/src/lib/render/phase.ts` (port of `widgets/phase_chart.dart`: Peak / Try N / Confirm / Confirm again / Burst with legend; on phones the tries fold into "Search: N tries"), `render/timeseries.ts` (processor and memory over time, phases marked), `render/steps.ts` (deep runs), `render/history.ts`; `site/src/pages/backend/[key].astro`; `site/src/scripts/chart-hover.ts`.

**Interfaces:**
- Produces: `phaseChart(phases, opts): string`, `timeSeries(series, phases, opts): string`, `stepChart(steps, opts): string`, `historyChart(points, opts): string`. All return an SVG string with a `<title>` and `<desc>`, and an HTML table of the same numbers next to it.

- [ ] **Step 1:** Failing Vitest snapshot tests for each renderer on the v5, v4 and deep fixtures. Also a test that no renderer output contains `NaN` or `undefined`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement the renderers. Build the framework page with: picker, name and version, Copy a link, Compare with…, place-in-each-test table, phase chart per test, Test details `<details>` (first open), features, implementation card.
- [ ] **Step 4:** Run tests, build and `check-static`. Then in the browser pane, compare Gin's page with the Flutter page.
- [ ] **Step 5:** Commit `site: chart renderers and framework pages`.

### Task 4: Compare (`/compare/?k=a,b`)

**Files:** `site/src/pages/compare.astro`, `site/src/scripts/compare.ts`, `site/src/lib/compare.ts` (pure: parse keys, leader sentence, per-test rows).

**Interfaces:**
- Consumes: `loadSummary`, `loadBackend`, and every renderer from Task 3.
- Produces: `parseKeys(q: string, known: Set<string>): {keys: string[], setAside: string[], unknown: string[]}`; `leaderSentence(rows, test): string`.

- [ ] **Step 1:** Failing tests:
  - `parseKeys('gin,zzz,axum,a,b,c', known)` keeps the first four known keys and reports `zzz` as unknown and the rest as set aside.
  - `leaderSentence` names the leader and the gap in plain words.
  - Opening Compare with `?run=` of a v4 fixture renders with no error.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement the page:
  - picked chips with remove, Add (a searchable list), Bring back, Clear all + Undo, Copy a link;
  - leader sentence and bars per test;
  - phase charts side by side (stacked on phones);
  - over-time charts in a `<details>`;
  - all numbers and features side by side.
  - With JS off, the page lists links to each framework page and explains that Compare needs JS.
- [ ] **Step 4:** Run tests and build. In the browser pane, check two, three and four frameworks at 1280 px and 375 px.
- [ ] **Step 5:** Commit `site: compare page`.

### Task 5: All results and History

**Files:** `site/src/pages/all.astro`, `site/src/scripts/all.ts`, `site/src/pages/history.astro`, `site/src/scripts/history.ts`.

- [ ] **Step 1:** Failing tests:
  - Built `/all/` has a row for every backend × test, plus the Overall score column.
  - History's default chart SVG is in the built HTML.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement: measure picker, sort, filters, Compare toggle; History's test and number pickers, with runs grouped by machine and method.
- [ ] **Step 4:** Run tests and build, then do a browser-pane pass.
- [ ] **Step 5:** Commit `site: all results and history`.

### Task 6: How we test, Contributions, llms.txt, old links

**Files:** `site/src/pages/method.astro` (port of `method_screen.dart`: key facts, setup diagram as SVG, one real try, sections with the first open, run picker, exact-code link), `site/src/pages/contributions.astro`, `site/src/pages/llms.txt.ts`, `site/src/scripts/legacy-hash.ts`.

- [ ] **Step 1:** Failing tests:
  - `llms.txt` lists every page and data file, and has a "How to read the numbers" paragraph.
  - `legacyPath('#/one/gin?s=db_read')` gives `backend/gin/`.
  - `legacyPath('#/compare/gin,axum')` gives `compare/?k=gin,axum`.
  - Every v5 method section heading is in the built HTML.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run tests, build and `check-static`, then do a browser-pane pass.
- [ ] **Step 5:** Commit `site: method, contributions, llms.txt and old links`.

### Task 7: Publish under /next/, cold load, full visual review

**Files:** `.github/workflows/` Pages deploy (build `site/` and copy `dist/` to `next/` in the published folder, Flutter unchanged at the root).

- [ ] **Step 1:** Cold-load trace in the browser pane (cache and service workers cleared, scripted scroll). Record JS+data bytes before first paint and long tasks over 50 ms, for both Flutter and the new site.
  - Expected for the new site: at most 100 KB and no long task over 50 ms.
- [ ] **Step 2:** Full visual pass: every page at 1280 and 375 px, light and dark. Fix what is wrong, then repeat the pass.
- [ ] **Step 3:** Agent check: fetch built pages with no JS and confirm a reader can answer "which framework is fastest at Read + save, and by how much?" from the HTML alone.
- [ ] **Step 4:** Commit and open a PR. On green CI, merge it, which deploys to `/next/`. The cutover PR waits for the user's review.
