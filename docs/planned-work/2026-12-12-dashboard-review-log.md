# Dashboard redesign: review log

Each round renders every view headless (`test/tour`, 1440 and 390, light
and dark, plus a deep-mode run, the old-method run and a run grown to
100 frameworks) and checks it against the zezo-ux rules and the brief:
wording, one-glance answer, searchability, scale, accessibility, states
and older runs. The yardstick for every screen: how much a first-time
visitor reads or decides before the answer.

## Round 1

Found and fixed:

1. **Phone home: five controls before the first result** (kind of work,
   find, language, rank by, show). Find stays; language, rank by and
   web server/framework moved behind a labelled **Filters** button. When
   filters are on and the panel is shut, a line says what is shown
   ("Showing: Python") with Clear. The first result moved up about 200 px.
2. **Old-method run said "1 cores each".** The run line now counts in
   words that agree.
3. **All results had its own compare toggle** (a small circled plus)
   while the ranking used a 48 px button. Both use the same control now
   (rule 38, one component per job; rule 20, 48 dp targets).
4. **Recovery numbers touched the compare button** on desktop. The
   button sits right-aligned in its column with a gap.
5. **Phone time charts: the warm-up label sat on the peak label.** The
   warm-up starts the axis, so it no longer gets a line or label.
6. **Jargon on the Method page** (caught by the plain-words test):
   "p99" under each phase, "Probe" as a phase name, "45.3k" compact
   numbers. Now "99% in 11 ms", "Peak" and whole numbers. The burst
   numbers in All numbers got plain names too ("Burst: reply time 99 in
   100 beat").
7. **Framework notes showed twice** (under the name and in How it is
   built). Kept once, in How it is built.
8. **Compare repeated each framework's language and Does more line** in
   all four tables. Compare rows are one line now; what each one does
   has its own side-by-side table.
9. **Phone compare tray squeezed the names** ("Compare rust axum and go
   …"). Phones show the count ("2 picked").
10. **The back link showed a box** where the arrow character was missing
    from the font. It is an icon now.
11. **"All numbers" came before the charts** on the framework page. The
    phase chart now comes first and the number list last.
12. **The burst number sat on top of the dashed outline**, reading as the
    rate asked for. It sits on its own bar now.

Checked and fine: dark theme contrast, 100 frameworks (one long list,
search and language narrow it fast), a deep-mode run (Sustained and Peak
only, step charts kept), the old-method run (Average only).

## Round 2

Found and fixed:

1. **All results on a phone had four controls before the table** (find,
   language, show, what to show). It now uses the same Find + Filters
   pattern as the ranking; the shared piece is one widget
   (`PhoneFilters`), so both pages behave alike.
2. **The header overflowed at 390 px with very wide text** (seen in the
   widget-test font, the same as a large system text size). On phones
   the mark scales down instead of pushing the links off the edge.
3. **Rank by counted as a user action even when nothing changed**
   (`_act` ran before the guards). It only counts a real change now.
4. Added a phone test for the folded filters (shut, open, the "Showing:
   Go" line and Clear) and a tour shot of the Compare with… dialog.

Checked and fine: Compare with… dialog (search on top, grouped by
language, 48 px rows, Cancel bottom left), search clearing from either
Clear link updates the field, filters and search survive a view change,
a language the new run lacks is dropped on a run switch, quick-only
rankings fall back to Sustained on deep and old runs.

Nits left as they are: in the Compare with… list the language shows
both as the group title and in each row's second line.

## Round 3

Fresh pass over the folded parts (Compare charts, History, the Method
glossary) and the words each one uses for quick runs.

Found and fixed:

1. **Compare phase charts were mostly empty space.** The shared scale was
   set by the largest burst *asked for* (twice the fastest peak), so
   slower frameworks drew flat lines. The scale now follows what was
   answered; a burst asked for more runs to the top as a dashed line.
2. **The burst number crossed the dashed line** when the two were close.
   It moves above the line then.
3. **Deep-mode words on quick runs**: "the busiest step it passed", "at
   any step", "the middle of the three tries" in History, tooltips and
   the Method glossary; "kept up with more steps" under Compare's time
   chart. One helper now says "the highest hold it passed" or "the
   busiest step it passed" by run, and the try count only shows when
   there was more than one.
4. **History called the quick method "version 4-quick".** It now reads
   "Current method: quick mode (version 4)"; older groups "Older method:
   deep mode (version 3)".
5. Compare's test picker said "Which test" while every other page says
   "Kind of work". Same label now.

## Round 4

Rendered again after merging main (final quick-mode run with the Spring
Boot and Javalin reruns). Focus: older runs and phones.

Found and fixed:

1. **Phase bars sat on different baselines on phones** when one label
   wrapped ("the most it answered" on two lines). The bar areas are
   top-aligned now, so the bases line up.
2. **Old-method runs showed "Does more" and a features table** taken
   from today's manifests, which describe today's apps, not the ones
   tested then. Old-method runs drop the feature list when read, and the
   framework and compare pages leave the section out when there is none.
3. **Old-method rows on phones had an empty line** under the bar (no
   peak, burst or recovery to list). The line is left out when empty.
4. **The old run's first test wrapped onto two lines** ("Reading and
   saving") in the picker where every other run says "Read + save". Same
   short name now.

Checked and fine: deep-mode run (Sustained, Peak; Does more kept, as
those apps are current), the 100-framework run filtered to Rust on a
phone, framework details at 1440 with the merged data.

## Round 5

Fresh full pass at 1440 and 390, light and dark, plus a scan of the code
for text under 12 px.

Found and fixed:

1. **Two labels under 12 px** in the deep-mode step chart on the Method
   page (axis numbers 11.5, pass/fail reasons 11). Both are 12 now; the
   reason box grew 2 px so three lines still fit.
2. **"2 cores each" split across lines on phones** ("· 2" / "cores
   each"). No-break spaces keep it together.

Nits left as they are:
- the phone compare features table repeats "Used" in every cell (the
  tick alone would be shorter, but the word keeps it readable without
  colour);
- How we test is both in the header and in the run line;
- recovery reads "2 s" for almost every framework in this run, which is
  what was measured.

Nothing above a nit was left. Five rounds was the cap in the brief, so
the loop stops here.
