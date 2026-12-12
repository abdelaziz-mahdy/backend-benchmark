# HTML rebuild: inventory (2026-12-12)

Every screen, action and affordance of the Flutter dashboard today (the
state after `2026-12-12-dashboard-redesign-inventory.md` shipped), marked for
the static HTML rebuild. **keep** = same place and behaviour; **change** =
same purpose, different mechanism because the page is now real HTML;
**drop** = gone. Nothing is dropped.

Why the rebuild: AI agents and search engines see an empty canvas today, and
the cold first load stutters. The audience includes non-technical readers who
arrive through AI tools, so every number has to be readable as text.

## Site frame

| Today | Mark | Note |
|---|---|---|
| Wordmark, goes to the start | keep | |
| How we test link, More menu (All results, History, Contributions, GitHub, Add your framework) | keep | real links, work without JS |
| "/" focuses the search box | keep | |
| Footer listing every page | keep | |
| Dark mode | keep | follows the system; the switch stays if the app has one |
| Reduced motion | keep | CSS `prefers-reduced-motion` |
| Selecting text to copy numbers | keep | native in HTML |
| Loading spinner / error with Try again | change | the latest run's pages arrive already rendered, so there is no spinner; older runs and Compare still load data, with the same error and Try again |
| Hash links (`/#/one/gin?s=db_read`) | change | real paths (`/backend/gin/`, `/compare/?k=gin,axum`); old hash links are redirected by a few lines of JS on the start page |

## Home (ranking)

| Today | Mark | Note |
|---|---|---|
| Title, run line with date and Change run | keep | |
| Older-run note and Back to the latest | keep | |
| Test picker (Real app, Read + save, Read only, Save only, No database) | keep | each test also gets its own URL, so it can be linked and crawled |
| Sort by Sustained / Peak / Burst / Recovery from column heads ("Rank by" on phones) | keep | the rows are in the HTML; sorting is JS |
| Show: All / Web servers / Frameworks, Language filter, search box | keep | JS filters the rendered rows; add one plain line saying what a web server and a framework are (rule in Contribution.md), since readers are not all technical |
| Logos, clean names, database label, feature chips | keep | |
| Striped "at the limit" bar end and its one-line note | keep | |
| Column (i) tips | keep | the reworded, plain-first text; also printed as text under the table for readers without hover (phones, agents) |
| Compare toggle per row and bottom tray | keep | JS |
| See all results | keep | |

## Framework page (`/backend/<key>/`)

| Today | Mark | Note |
|---|---|---|
| Framework picker | keep | a list of links, with JS search on top |
| Name, version, notes, Copy a link | keep | |
| Compare with… | keep | |
| Place in each test table | keep | |
| Phase chart per test, with legend | change | drawn as SVG when the site is built, so it shows with no JS; the numbers sit in a table beside it |
| Test details fold: reply times, processor and memory over time, all numbers, history | keep | native `<details>`, first one open |
| Features ("What it does for you") and implementation card | keep | |
| Back to the ranking, See all results | keep | |

## Compare (`/compare/?k=a,b`)

| Today | Mark | Note |
|---|---|---|
| Picked chips, Add, at most four, Bring back, Clear all + Undo, Copy a link | keep | JS page; any mix can't be built ahead, so it loads each framework's data file |
| Leader sentence, bars per test, phase charts side by side, over-time charts, all numbers, features side by side | keep | |

## All results, History, How we test, Contributions

| Today | Mark | Note |
|---|---|---|
| All results table, sortable, measure picker, filters, Compare toggle, Overall score column | keep | rendered table + JS sort |
| History: test and number pickers, runs grouped by machine and method | keep | chart as SVG for the default pick; other picks drawn by JS |
| How we test: key facts, setup diagram, one real try, sections (first open), run picker, exact-code link | keep | almost all static text, the biggest SEO win |
| Contributions list | keep | static |

## New, because of the reason for the rebuild

- `llms.txt` at the root: what the site is, how to read the numbers, links to every page and data file.
- Data split: `data/<run>/summary.json` (ranking only) and `data/<run>/<backend>.json` (details), fetched only when a page needs them.
- Every page has a real `<title>`, a description and one `<h1>`, and its numbers are in HTML tables.
