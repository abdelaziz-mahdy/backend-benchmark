# Dashboard redesign: inventory (2026-12-12)

Every screen, action and affordance the dashboard has today, marked
**keep**, **move**, **tuck away** (one labelled step away, behind a visible
control) or **drop**, following the approved decisions (1-8) and the
"fewer screens, less noise" brief. Replaces the 2026-12-11 draft.

Goal of the default view: in one glance, who is fastest for the kind of work
you care about, and what each framework does for you. Everything else is one
clear, labelled step away.

## Site frame (`lib/widgets/site_frame.dart`, `lib/screens/home_screen.dart`)

| Today | Mark | Where it goes |
|---|---|---|
| Wordmark / logo, goes to the start | keep | |
| Header tabs: Results, History, Method, Contributions | move / tuck away | header keeps the wordmark, **How we test** and a labelled **More** menu: All results, History, Contributions, GitHub, Add your framework |
| GitHub button in the header | move | More menu and footer |
| "/" shortcut focuses the framework picker | keep | now focuses the home search box |
| Footer: pages, GitHub, Add your framework, foot line | keep | footer lists every page too (visible, never hidden) |
| Failed-run snackbar with Try again | keep | |
| Loading spinner / error state for the index | keep | |

## Home (`/`, `lib/screens/home_page.dart`, `views/short_answer.dart`)

| Today | Mark | Where it goes |
|---|---|---|
| Title "How much traffic can each backend framework handle?" | keep | |
| Run line: date + **Change run** | keep | run switcher lists quick and deep runs as different methods |
| "You are looking at an older run" note + Back to the latest | keep | |
| View switch: Who's fastest / Find a framework / All results / Compare | drop | fewer screens: the ranking is the home; a framework opens from its row or the search; All results is "See all results"; Compare starts from a framework |
| "What to show" measure dropdown (8 measures) | move | ranking sorts by the four headline measures (Sustained, Peak, Burst, Recovery) from its column heads (a "Rank by" select on phones); latency, processor, memory and bytes live in All results |
| Show: All / Web servers / Frameworks | keep | in the filter row |
| (new) Language filter | add | dropdown "Language" with counts (one control, works on a phone, scales past 14) |
| (new) Search by name or language | add | search box at the top of the ranking |
| Overall score block (all four tests) | tuck away | All results, as a column of its own |
| Bars per test (four sections, one per test) | move | one ranking for the chosen kind of work, with a picker for the test ("Read + save", "Read only", "Save only", "No database") |
| Bar tap opens an inline reveal (number, runs, More about) | drop | a row opens the framework page directly |
| Striped bar end + "+" for results at the load tool's limit | keep | plus one line saying how many are capped and what that means |
| (new) "Does more" marker naming request-path features | add | under the name in each row |
| (new) Compare toggle per row | add | visible icon button on each row; picks gather in a tray at the bottom with **Compare** |
| Buttons: Find a framework, See all results, Compare frameworks | move | See all results stays under the ranking; the other two become the search box and the row/page compare entry |
| "How we tested" fold under every view | move | the Method page; home keeps a one-line "How we test" link |

## Framework page (`/one/KEY`, `views/one_framework.dart`, `views/framework_charts.dart`)

| Today | Mark | Where it goes |
|---|---|---|
| Framework picker (dropdown with search) | keep | top of the page, so switching frameworks stays one step |
| Name, language, version line, notes | keep | |
| Add to compare / Open compare (n) | move | **Compare with…** (primary): opens a picker, then Compare |
| Copy a link | keep | |
| Place in each test (bars vs the leader, rank "31st of 36") | keep | one compact table: test, rank, Sustained, Peak, Burst, Recovery |
| Reply times, processor and memory fold | tuck away | "Test details" fold |
| Charts from the test (step charts, p99 per step) | move | one **phase chart** per test (probe, holds pass/fail, burst, with p99 per phase); deep runs keep the step charts |
| Processor / memory over time | keep (tucked) | in "Test details", time axis marked by phase |
| All numbers from this test | keep (tucked) | in "Test details" |
| History chart per test | keep (tucked) | in "Test details" |
| Implementation card (server, concurrency, DB access, pool, code links) | keep | under the features |
| (new) Features table | add | "What it does for you": used on each request / built in, not used here / not included, with notes and docs links |
| See who's fastest, See all results | keep | as a back link to the ranking and a text link |

## Compare (`/compare/A,B`, `views/compare_view.dart`, `widgets/race_replay.dart`)

| Today | Mark | Where it goes |
|---|---|---|
| Top-level Compare destination (view switch tab) | drop | Compare starts from a framework (row toggle or "Compare with…"); the URL still opens it, and the bottom tray reaches it |
| Picked chips with remove, Add a framework, max four | keep | |
| Set-aside picks note + Bring back | keep | |
| Clear all + Undo, Copy a link, See all results | keep | |
| Sentence naming the leader | keep | |
| Bars per test | keep | one block per test |
| Watch the load climb (race replay) | drop | |
| At a shared load table | drop for quick runs | quick runs hold different rates per framework, so there is no shared step; kept for deep runs |
| Step charts side by side | move | phase charts side by side for quick runs; deep runs keep step charts |
| Over time (processor, memory, database, requests) | keep (tucked) | in "Charts" fold |
| All numbers side by side | keep | now Sustained, Peak, Burst, Recovery first |
| (new) Features side by side | add | one row per feature |

## All results (`/all`, `views/every_number.dart`)

| Today | Mark | Where it goes |
|---|---|---|
| Table of every backend x test, sortable | keep (tucked) | reached by "See all results" and the More menu |
| Measure picker | keep | adds Burst and Recovery for quick runs |
| Also show the lowest and highest try | keep for deep runs, drop for quick | quick runs have one try |
| Show (kind) filter | keep | plus the language filter and search, shared with home |
| Compare toggle per row | keep | |
| (new) Overall score | add | a column when the measure is the result |

## History (`/history`), Method (`/method`), Contributions (`/contributions`)

| Today | Mark | Where it goes |
|---|---|---|
| History: Test and Number to show pickers, runs grouped by machine and method | keep (tucked) | More menu, footer, framework "Test details" |
| Method: key facts, setup diagram, staircase of one real try, sections | keep (tucked) | **quick mode first** (probe, holds, burst, recovery); the step search moves below as "deep mode" |
| Method: run picker, "See the exact code used for this run" | keep | |
| Contributions list, Try again on error | keep (tucked) | More menu, footer |

## Not changed

Router model (Back/Forward, links, set-aside picks), run loading and its
failure handling, dark mode, reduced motion, the selection area for copying
numbers.
