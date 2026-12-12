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

(see below)
