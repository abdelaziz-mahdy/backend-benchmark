# Design: rebuild the dashboard as a static HTML site

Status: approved to build by the user on 2026-12-12 ("go on, build, review,
iterate, and at the end I will review"). Date: 2026-12-12.

## Why

- AI agents and search engines get an empty page: Flutter web draws on a
  canvas, so no number is in the HTML.
- Many readers arrive through AI tools and some are not technical: the numbers
  and their meaning must be plain text on the page.
- The cold first load stutters: a multi-MB engine, and every result file
  decoded on the one UI thread while the visitor scrolls.

## Goals

- Every page the dashboard has today, with the same actions
  (`docs/planned-work/2026-12-12-html-rebuild-inventory.md`, nothing dropped).
- The latest run fully readable with JS off: rankings, framework pages, charts
  (as SVG), method text, all as HTML.
- Compare done well: any mix of up to four frameworks, the same charts and
  tables as the framework page, side by side, link-shareable.
- Fast cold load: the start page under 100 KB of JS and data before first
  paint, no long tasks over 50 ms while scrolling.
- `llms.txt` and per-run JSON so agents can read everything.

## Non-goals

- New features beyond the inventory and the agent/SEO additions.
- Changing the benchmark data or the report's numbers.

## Anti-goals

- A JS app that renders on the client and leaves the HTML empty: that repeats
  the problem.
- Different wording or numbers from the Flutter app without a reason. Copy is
  ported from `lib/models/plain.dart` and friends, plain-first as the user asked.
- Removing the Flutter site before the user has reviewed the new one.

## Approaches considered

- **Astro (chosen).** A static site generator: pages from the JSON
  `report.py` already writes, components in TypeScript, plain HTML output,
  small scripts only where a page needs them (sort, filter, compare picker,
  chart hover). Node 26 is on the machine and is easy in CI.
- **Python templates in `report.py`.** No new toolchain, but hand-wired pages
  and vanilla JS with no component or test structure, for a site with seven
  page types and an interactive compare.
- **Keep Flutter and add a static mirror.** Cheapest, but two UIs to keep in
  step, and the cold load stays slow.

My call, since the user handed over the how.

## Shape

- `site/`: an Astro project. `site/src/lib/` holds data loading, copy (ported
  text), formatting and **chart renderers as pure functions that return SVG
  strings**, used both at build time and in the browser (Compare, other runs).
- Data: `report.py` gains an output for the site, `site/public/data/`:
  - `index.json` (the runs list only);
  - `<run>/summary.json` (what the ranking needs);
  - `<run>/<backend>.json` (that backend's details).
  The Flutter output is unchanged until cutover.
- Pages, latest run built ahead of time:

  | Path | Page |
  |---|---|
  | `/` | Ranking, default test |
  | `/test/<scenario>/` | Ranking for one test |
  | `/backend/<key>/` | One framework, all tests on the page |
  | `/all/` | All results |
  | `/compare/` | Compare: client-side, `?k=a,b` |
  | `/history/` | History |
  | `/method/` | How we test |
  | `/contributions/` | Contributions |
  | `/llms.txt` | For agents |

  Older runs use `?run=<id>`: the page script fetches that run's JSON and
  redraws with the same renderers.
- Look: the Flutter app's tokens (`lib/utils/theme_constants.dart`,
  `colors.dart`), logos from `assets/logos`, dark mode via
  `prefers-color-scheme`, zezo-ux rules (one primary per card, plain copy,
  48 px targets, 70-character reading width).
- Old hash links (`/#/one/gin`) are mapped to the new paths by a small script
  on `/`.
- Deploy: the Pages workflow builds both, and publishes Astro under `/next/`
  next to the Flutter app, so the user reviews it live. Cutover (Astro at the
  root, Flutter removed) happens only after the user's review.

## Checks

- Unit: Vitest for the data split, copy helpers and SVG renderers.
- Agent-readable: a script greps the built HTML (no JS) for every backend name
  and its Sustained number on `/` and on each `/backend/<key>/`.
- Visual: the built site in the browser pane, light and dark, phone and
  desktop, every page, compared against the Flutter app's screenshots.
- Cold load: a performance trace with the cache cleared; long tasks counted.
