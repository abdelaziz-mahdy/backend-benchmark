import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../models/metrics.dart';
import '../../models/plain.dart';
import '../../models/results.dart';
import '../../state/dashboard_state.dart';
import '../../utils/colors.dart';
import '../../utils/theme_constants.dart';
import '../../widgets/calm.dart';
import 'home_nav.dart';
import 'pickers.dart' show KindPicker;

/// Below this width the ranking shows one stacked row per framework and a
/// "Rank by" select instead of sortable column heads.
const kRankingWide = 720.0;

/// One framework's numbers in one test, for the ranking.
class RankRow {
  final BackendResult backend;
  final ScenarioResult? result;

  /// The number it is ranked by; null when not measured.
  final double? value;

  /// The test it is ranked in.
  final String? test;

  const RankRow(this.backend, this.result, this.value, {this.test});

  /// What its requests do beyond routing and JSON in [test].
  List<String> get extras => backend.requestExtrasIn(test);

  QuickResult? get quick => result?.quick;
  double? get sustained => result == null ? null : headline(result!);
  double? get peak =>
      quick?.peakRps ?? (result == null ? null : Metrics.peak.value(result!));
  bool get capped => result?.loadgenBound ?? false;

  /// The run's main number: the sustained rate (quick and deep runs) or
  /// the average (v1).
  static double? headline(ScenarioResult r) =>
      Metrics.sustainable.value(r) ?? Metrics.avgRps.value(r);
}

/// Every backend of [run] in [test], best first by [by]; those not
/// measured in [test] are left out (see [notMeasuredIn]).
List<RankRow> rankRows(RunSummary run, String test, Measure by) {
  final metric = by.metric(headlineOf(run));
  final rows = [
    for (final b in run.backends)
      if (b.scenarios[test] case final r?)
        RankRow(b, r, metric.value(r), test: test),
  ];
  int cmp(RankRow a, RankRow b) {
    final x = a.value, y = b.value;
    if (x == null || y == null) {
      if (x != null) return -1;
      if (y != null) return 1;
      return a.backend.name.compareTo(b.backend.name);
    }
    final c = by.higherIsBetter ? y.compareTo(x) : x.compareTo(y);
    if (c != 0) return c;
    // Ties: the higher sustained rate first, then by name.
    final s = (b.sustained ?? 0).compareTo(a.sustained ?? 0);
    return s != 0 ? s : a.backend.name.compareTo(b.backend.name);
  }

  return rows..sort(cmp);
}

/// Names of [run]'s backends with no result in [test].
List<String> notMeasuredIn(RunSummary run, String test) => [
  for (final b in run.backends)
    if (!b.scenarios.containsKey(test)) b.name,
];

/// The column head's name for a ranking measure.
String rankLabel(Measure m, RunSummary run) => switch (m) {
  Measure.load => run.isLegacy ? 'Average' : 'Sustained',
  Measure.peak => 'Peak',
  Measure.burst => 'Burst',
  Measure.recovery => 'Recovery',
  _ => m.label,
};

/// What a ranking column means, for its (i).
String rankHelp(Measure m, RunSummary run) => switch (m) {
  Measure.load =>
    run.isLegacy
        ? 'Average requests a second during the old test.'
        : run.isQuick
        ? 'How much traffic it handles and stays fast. It held this many '
              'requests a second for ${_holdSeconds(run)} seconds: 99 of every '
              '100 replies came back ${sloPhrase(run)}, and '
              '${errorPhrase(run)}.'
        : 'How much traffic it handles and stays fast: the busiest rate where '
              '99 of every 100 replies came back ${sloPhrase(run)}, and '
              '${errorPhrase(run)}.',
  Measure.peak =>
    run.searchesLimit
        ? 'Its top speed, even if replies got slow: the most requests a '
              'second it answered with ${_probeWorkers(run)} requests sent at '
              'once.'
        : run.isQuick
        ? 'Its top speed, even if replies got slow: the most requests a '
              'second it answered with 256 requests sent at once.'
        : 'Its top speed, even if replies got slow: the most replies a '
              'second it gave at any step.',
  Measure.burst =>
    'How it copes with a sudden rush. We sent twice its peak for '
        '${_burstSeconds(run)} seconds; this many requests a second got '
        'through. Red: the share that failed.',
  Measure.recovery =>
    'How fast it bounced back: seconds after the rush until replies were '
        'normal again.',
  _ => measureMeaning(m, run),
};

/// How long the result was held: the confirm (v5) or the first hold (v4).
String _holdSeconds(RunSummary run) {
  final s =
      run.params[run.searchesLimit ? 'confirm_seconds' : 'sustain_seconds'];
  return s is num ? whole(s) : (run.searchesLimit ? '30' : '60');
}

/// "64 and 256": requests in flight in the v5 peak tries.
String _probeWorkers(RunSummary run) {
  final w = run.params['probe_workers'];
  if (w is List && w.isNotEmpty) {
    return joinAnd([for (final x in w) '$x']);
  }
  return '64 and 256';
}

String _burstSeconds(RunSummary run) => run.params['burst_seconds'] is num
    ? whole(run.params['burst_seconds'] as num)
    : '10';

/// The ranking measures [run] has numbers for.
List<Measure> rankMeasures(RunSummary run) => [
  for (final m in Measure.ranking)
    if (m == Measure.load ||
        run.backends.any(
          (b) => b.scenarios.values.any(
            (r) => m.metric(headlineOf(run)).value(r) != null,
          ),
        ))
      m,
];

/// Who's fastest: the kind of work, filters, then every framework ranked.
class RankingView extends StatelessWidget {
  const RankingView({super.key});

  @override
  Widget build(BuildContext context) {
    final state = context.watch<DashboardState>();
    final run = state.run!;
    final shown = state.shownRun!;
    final test = state.scenario;
    final t = Txt.of(context);
    if (test == null || run.backends.isEmpty) {
      return Text('This run has no results.', style: t.body);
    }
    final measures = rankMeasures(run);
    final by = measures.contains(state.rankBy) ? state.rankBy : Measure.load;
    final all = rankRows(shown, test, by);
    final q = state.query.trim();
    final rows = [
      for (final (i, r) in all.indexed)
        if (q.isEmpty || r.backend.matches(q)) (i + 1, r),
    ];
    final best = all
        .map((r) => r.sustained ?? 0)
        .fold<double>(0, (a, b) => a > b ? a : b);
    final missing = notMeasuredIn(shown, test);
    final capped = all.where((r) => r.capped).length;
    return LayoutBuilder(
      builder: (context, c) {
        final wide = c.maxWidth >= kRankingWide;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const _WorkPicker(),
            const SizedBox(height: 16),
            _Filters(wide: wide, measures: measures, by: by),
            const SizedBox(height: 18),
            if (capped > 0) ...[
              _CappedNote(count: capped, run: run),
              const SizedBox(height: 10),
            ],
            if (rows.isEmpty)
              _NoMatch(state: state)
            else
              RankList(
                run: run,
                rows: rows,
                best: best,
                by: by,
                measures: measures,
              ),
            if (missing.isNotEmpty) ...[
              const SizedBox(height: 12),
              Text(
                'Not measured in this test: ${joinAnd(missing)}.',
                style: t.small,
              ),
            ],
            const SizedBox(height: 20),
            Wrap(
              spacing: 10,
              runSpacing: 10,
              children: [
                CalmButton(
                  label: 'See all results',
                  icon: Icons.table_rows_outlined,
                  onTap: () => HomeNav.of(context).go(HomeView.all),
                ),
              ],
            ),
          ],
        );
      },
    );
  }
}

/// "Kind of work": the four tests, with what the chosen one does behind
/// an (i).
class _WorkPicker extends StatelessWidget {
  const _WorkPicker();

  @override
  Widget build(BuildContext context) {
    final state = context.watch<DashboardState>();
    final tests = testsOf(state.run!);
    final t = Txt.of(context);
    final test = state.scenario!;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text('Kind of work', style: t.small),
            InfoTip(testInfo(test).what, size: 17),
          ],
        ),
        ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 640),
          child: SegmentSwitch<String>(
            label: 'Kind of work',
            options: [for (final s in tests) (s, testInfo(s).short)],
            icons: {for (final s in tests) s: testIcon(s)},
            selected: test,
            onSelected: state.setScenario,
          ),
        ),
      ],
    );
  }
}

/// Search, language and kind; on phones also "Rank by".
class _Filters extends StatelessWidget {
  final bool wide;
  final List<Measure> measures;
  final Measure by;

  const _Filters({
    required this.wide,
    required this.measures,
    required this.by,
  });

  @override
  Widget build(BuildContext context) {
    final state = context.watch<DashboardState>();
    final run = state.run!;
    final search = SearchBox(focusNode: HomeNav.of(context).picker);
    final language = LanguagePicker(state: state);
    if (wide) {
      return Wrap(
        spacing: 12,
        runSpacing: 12,
        crossAxisAlignment: WrapCrossAlignment.end,
        children: [
          SizedBox(width: 300, child: search),
          SizedBox(width: 220, child: language),
          const KindPicker(),
        ],
      );
    }
    // Phones: search beside a labelled Filters button, so the ranking
    // starts high; language, "Rank by" and kind open under it.
    return PhoneFilters(
      search: search,
      panel: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Expanded(child: language),
            if (measures.length > 1) ...[
              const SizedBox(width: 10),
              Expanded(
                child: CalmSelect<Measure>(
                  label: 'Rank by',
                  value: by,
                  options: [for (final m in measures) (m, rankLabel(m, run))],
                  onChanged: state.setRankBy,
                ),
              ),
            ],
          ],
        ),
        const KindPicker(),
      ],
      active: [
        if (state.shownLanguage != null) languageLabel(state.shownLanguage!),
        if (state.shownKind != null) state.shownKind!.plural,
        if (by != Measure.load) 'ranked by ${rankLabel(by, run).toLowerCase()}',
      ],
      onClear: () {
        state.setShownLanguage(null);
        state.setShownKind(null);
        state.setRankBy(Measure.load);
      },
    );
  }
}

/// Phones: Find beside a labelled Filters button, so results start high;
/// [panel] (pickers, one per line) opens under it. With the panel shut,
/// a line names the filters that are on, with Clear.
class PhoneFilters extends StatefulWidget {
  final Widget search;
  final List<Widget> panel;

  /// The filters that differ from the default, in words: "Python",
  /// "ranked by peak". Said under the closed button, with Clear.
  final List<String> active;
  final VoidCallback onClear;

  const PhoneFilters({
    super.key,
    required this.search,
    required this.panel,
    required this.active,
    required this.onClear,
  });

  @override
  State<PhoneFilters> createState() => _PhoneFiltersState();
}

class _PhoneFiltersState extends State<PhoneFilters> {
  bool _open = false;

  @override
  Widget build(BuildContext context) {
    final open = _open;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Expanded(child: widget.search),
            const SizedBox(width: 10),
            Semantics(
              expanded: open,
              child: CalmButton(
                label: widget.active.isEmpty
                    ? 'Filters'
                    : 'Filters (${widget.active.length})',
                icon: open ? Icons.expand_less : Icons.tune,
                onTap: () => setState(() => _open = !open),
              ),
            ),
          ],
        ),
        if (!open && widget.active.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Wrap(
              spacing: 12,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                Text(
                  'Showing: ${widget.active.join(', ')}',
                  style: Txt.of(context).small,
                ),
                TextLink(label: 'Clear', onTap: widget.onClear),
              ],
            ),
          ),
        if (open)
          for (final w in widget.panel) ...[const SizedBox(height: 12), w],
      ],
    );
  }
}

/// Finds frameworks by name, language or framework as you type. "/"
/// focuses it from anywhere on the page.
class SearchBox extends StatefulWidget {
  final FocusNode? focusNode;

  const SearchBox({super.key, this.focusNode});

  @override
  State<SearchBox> createState() => _SearchBoxState();
}

class _SearchBoxState extends State<SearchBox> {
  late final _text = TextEditingController(
    text: context.read<DashboardState>().query,
  );

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<DashboardState>();
    // Cleared elsewhere (Clear filters): the field follows.
    if (state.query != _text.text) _text.text = state.query;
    final p = context.palette;
    final t = Txt(p);
    final border = OutlineInputBorder(
      borderRadius: BorderRadius.circular(10),
      borderSide: BorderSide(color: p.text),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text('Find', style: t.small),
        const SizedBox(height: 6),
        TextField(
          controller: _text,
          focusNode: widget.focusNode,
          onChanged: state.setQuery,
          style: t.body,
          decoration: InputDecoration(
            hintText: 'Name or language',
            hintStyle: t.muted,
            filled: true,
            fillColor: p.surface,
            isDense: true,
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 12,
              vertical: 12,
            ),
            prefixIcon: Icon(Icons.search, color: p.muted),
            suffixIcon: state.query.isEmpty
                ? null
                : IconButton(
                    tooltip: 'Clear the search',
                    icon: const Icon(Icons.close),
                    onPressed: () => state.setQuery(''),
                  ),
            border: border,
            enabledBorder: border,
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(10),
              borderSide: BorderSide(color: p.focus, width: 3),
            ),
          ),
        ),
      ],
    );
  }
}

/// "Language": all, or one, with how many backends each has.
class LanguagePicker extends StatelessWidget {
  final DashboardState state;

  const LanguagePicker({super.key, required this.state});

  @override
  Widget build(BuildContext context) {
    final langs = state.runLanguages;
    return CalmSelect<String?>(
      label: 'Language',
      value: state.shownLanguage,
      options: [
        (null, 'All languages'),
        for (final (l, n) in langs) (l, '${languageLabel(l)} ($n)'),
      ],
      onChanged: state.setShownLanguage,
      leading: (l) => l == null
          ? Icon(Icons.language, size: 22, color: context.palette.muted)
          : LanguageLogo.has(l)
          ? LanguageLogo(language: l)
          : null,
    );
  }
}

/// Said once above the list: some results reached the load generator's
/// limit, so they may be faster and their order may not hold.
class _CappedNote extends StatelessWidget {
  final int count;
  final RunSummary run;

  const _CappedNote({required this.count, required this.run});

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    final limit = toolLimit(run);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: p.line),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 2, right: 8),
            child: Icon(Icons.speed, size: 18, color: p.warn),
          ),
          Expanded(
            child: Text(
              '${count == 1 ? 'One result' : '${capFirst(numberWord(count))} results'} '
              'marked + reached the most our load generator could send'
              '${limit == null ? '' : ' (about ${whole((limit / 1000).round() * 1000)} a second)'}. '
              '${count == 1 ? 'It' : 'They'} may be faster, so '
              '${count == 1 ? 'its place' : 'their order'} may not hold.',
              style: t.smallText,
            ),
          ),
        ],
      ),
    );
  }
}

class _NoMatch extends StatelessWidget {
  final DashboardState state;

  const _NoMatch({required this.state});

  @override
  Widget build(BuildContext context) {
    final t = Txt.of(context);
    final q = state.query.trim();
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            q.isEmpty
                ? 'No framework here matches these filters.'
                : 'No framework here matches "$q".',
            style: t.body,
          ),
          const SizedBox(height: 10),
          CalmButton(
            label: 'Clear the filters',
            onTap: () {
              state.setQuery('');
              state.setShownLanguage(null);
              state.setShownKind(null);
            },
          ),
        ],
      ),
    );
  }
}

// ----------------------------------------------------------------- table

const _rankW = 40.0;
const _barW = 300.0;
const _numW = 112.0;
const _cmpW = 60.0;

/// Ranked rows: a sortable table on a wide screen, one block per row on a
/// phone. Compare shows the same rows without sorting or the compare
/// toggle ([inCompare]).
class RankList extends StatelessWidget {
  final RunSummary run;
  final List<(int, RankRow)> rows;
  final double best;
  final Measure by;
  final List<Measure> measures;
  final bool inCompare;

  const RankList({
    super.key,
    required this.run,
    required this.rows,
    required this.best,
    required this.by,
    required this.measures,
    this.inCompare = false,
  });

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, c) => c.maxWidth >= kRankingWide
        ? _Table(
            run: run,
            rows: rows,
            best: best,
            by: by,
            measures: measures,
            inCompare: inCompare,
          )
        : Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              for (final (rank, r) in rows)
                _PhoneRow(
                  key: ValueKey('rank-${r.backend.key}'),
                  rank: rank,
                  row: r,
                  best: best,
                  run: run,
                  by: by,
                  inCompare: inCompare,
                ),
            ],
          ),
  );
}

class _Table extends StatelessWidget {
  final RunSummary run;
  final List<(int, RankRow)> rows;
  final double best;
  final Measure by;
  final List<Measure> measures;
  final bool inCompare;

  const _Table({
    required this.run,
    required this.rows,
    required this.best,
    required this.by,
    required this.measures,
    required this.inCompare,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Semantics(
      container: true,
      label: inCompare
          ? 'Best first by ${rankLabel(by, run)}'
          : 'Ranking, best first by ${rankLabel(by, run)}',
      explicitChildNodes: true,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            decoration: BoxDecoration(
              border: Border(bottom: BorderSide(color: p.line)),
            ),
            child: Row(
              children: [
                const SizedBox(width: _rankW),
                Expanded(child: _HeadText('Framework')),
                for (final m in measures)
                  SizedBox(
                    width: m == Measure.load ? _barW : _numW,
                    child: _SortHead(
                      measure: m,
                      run: run,
                      on: m == by,
                      sortable: !inCompare,
                    ),
                  ),
                if (!inCompare) const SizedBox(width: _cmpW),
              ],
            ),
          ),
          for (final (rank, r) in rows)
            _WideRow(
              key: ValueKey('rank-${r.backend.key}'),
              rank: rank,
              row: r,
              best: best,
              run: run,
              by: by,
              measures: measures,
              inCompare: inCompare,
            ),
        ],
      ),
    );
  }
}

class _HeadText extends StatelessWidget {
  final String text;

  const _HeadText(this.text);

  @override
  Widget build(BuildContext context) {
    final t = Txt.of(context);
    return Text(
      text,
      style: t.small.copyWith(fontSize: 13.5, fontWeight: FontWeight.w700),
    );
  }
}

/// A column head that sorts the ranking by its measure, with what it
/// means behind an (i).
class _SortHead extends StatelessWidget {
  final Measure measure;
  final RunSummary run;
  final bool on;
  final bool sortable;

  const _SortHead({
    required this.measure,
    required this.run,
    required this.on,
    this.sortable = true,
  });

  @override
  Widget build(BuildContext context) {
    final state = context.read<DashboardState>();
    final p = context.palette;
    final t = Txt(p);
    final label = rankLabel(measure, run);
    if (!sortable) {
      return Row(
        mainAxisAlignment: MainAxisAlignment.end,
        children: [
          Flexible(
            child: Text(
              label,
              textAlign: TextAlign.right,
              style: t.small.copyWith(
                fontSize: 13.5,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
          InfoTip(rankHelp(measure, run), size: 16),
        ],
      );
    }
    return Row(
      mainAxisAlignment: MainAxisAlignment.end,
      children: [
        Flexible(
          child: Pressable(
            onTap: () => state.setRankBy(measure),
            selected: on,
            semanticLabel: on ? 'Ranked by $label' : 'Rank by $label',
            radius: 6,
            builder: (context, hovered) => Padding(
              padding: const EdgeInsets.symmetric(horizontal: 4),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Flexible(
                    child: Text(
                      label,
                      style: t.small.copyWith(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w700,
                        color: on ? p.text : p.muted,
                        decoration: hovered ? TextDecoration.underline : null,
                      ),
                    ),
                  ),
                  if (on)
                    Icon(Icons.arrow_downward, size: 16, color: p.text)
                  else
                    Icon(Icons.unfold_more, size: 16, color: p.muted),
                ],
              ),
            ),
          ),
        ),
        InfoTip(rankHelp(measure, run), size: 16),
      ],
    );
  }
}

/// Features beyond routing and JSON that run on every request, as small
/// outlined chips: [Validation] [ORM]. What that means is behind a hover.
class FeatureChips extends StatelessWidget {
  final List<String> extras;

  const FeatureChips({super.key, required this.extras});

  @override
  Widget build(BuildContext context) {
    final extra = extras;
    if (extra.isEmpty) return const SizedBox.shrink();
    final p = context.palette;
    final t = Txt(p);
    return Tooltip(
      message:
          'Every request here also runs ${joinAnd([for (final k in extra) featureWord(k)])}, '
          'on top of routing and JSON. That is real work a plainer web '
          'server skips.',
      child: Wrap(
        spacing: 6,
        runSpacing: 4,
        children: [
          for (final k in extra)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 1),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(6),
                border: Border.all(color: p.dot),
              ),
              child: Text(
                featureName(k),
                style: t.small.copyWith(fontSize: 12.5, height: 1.35),
              ),
            ),
        ],
      ),
    );
  }
}

/// A framework's name with what sets it apart beside it: its database
/// ("Embedded", with a database icon) and its variant ("gzip"), as small
/// filled labels, never inside the name.
class NameTags extends StatelessWidget {
  final BackendResult backend;
  final TextStyle style;

  /// Plain text inside a single-line field (pickers): no wrapping.
  final bool oneLine;

  const NameTags({
    super.key,
    required this.backend,
    required this.style,
    this.oneLine = false,
  });

  @override
  Widget build(BuildContext context) {
    final name = Text(
      backend.baseName,
      style: style,
      maxLines: oneLine ? 1 : null,
      overflow: oneLine ? TextOverflow.ellipsis : null,
    );
    if (backend.tags.isEmpty) return name;
    final tags = [for (final tag in backend.tags) _Tag(backend, tag)];
    if (oneLine) {
      return Row(
        children: [
          Flexible(child: name),
          for (final tag in tags) ...[const SizedBox(width: 6), tag],
        ],
      );
    }
    return Wrap(
      spacing: 6,
      runSpacing: 3,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [name, ...tags],
    );
  }
}

class _Tag extends StatelessWidget {
  final BackendResult backend;
  final String tag;

  const _Tag(this.backend, this.tag);

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    final db = tag == backend.database?.label;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
      decoration: BoxDecoration(
        color: p.line,
        borderRadius: BorderRadius.circular(6),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (db) ...[
            Icon(Icons.storage_outlined, size: 13, color: p.text),
            const SizedBox(width: 3),
          ],
          Text(
            tag,
            style: t.small.copyWith(
              fontSize: 12.5,
              height: 1.35,
              color: p.text,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      ),
    );
  }
}

/// "Rust · web server".
String aboutLine(BackendResult b) => [
  languageLabel(b.language),
  if (b.kind == BackendKind.webServer) 'web server',
  if (b.kind == BackendKind.framework) 'framework',
].join(' · ');

/// The sustained number as shown: "33,350", "84,750+" at the load
/// generator's limit, "None" when no hold passed.
String sustainedText(RankRow r) {
  final v = r.sustained;
  if (v == null) return '—';
  if (v <= 0) return 'None';
  return '${whole(v)}${r.capped ? '+' : ''}';
}

String _measureText(Measure m, RankRow r) {
  final res = r.result;
  if (res == null) return '—';
  if (m == Measure.load) return sustainedText(r);
  final v = m.metric(Metrics.sustainable).value(res);
  if (v == null) return '—';
  return m.format(v, 2);
}

/// Spoken summary of a row for screen readers.
String _rowLabel(int rank, RankRow r, RunSummary run, List<Measure> ms) => [
  '$rank. ${r.backend.name}, ${aboutLine(r.backend)}',
  for (final m in ms) '${rankLabel(m, run)} ${_measureText(m, r)}',
  if (r.extras.isNotEmpty)
    'on every request: ${r.extras.map(featureWord).join(', ')}',
].join(', ');

class _WideRow extends StatelessWidget {
  final int rank;
  final RankRow row;
  final double best;
  final RunSummary run;
  final Measure by;
  final List<Measure> measures;
  final bool inCompare;

  const _WideRow({
    super.key,
    required this.rank,
    required this.row,
    required this.best,
    required this.run,
    required this.by,
    required this.measures,
    required this.inCompare,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    final b = row.backend;
    final nav = HomeNav.of(context);
    final numStyle = t.num(15.5, weight: FontWeight.w500);
    return Container(
      decoration: BoxDecoration(
        border: Border(bottom: BorderSide(color: p.line)),
      ),
      child: Row(
        children: [
          Expanded(
            child: Pressable(
              onTap: () => nav.open(b.key),
              radius: 6,
              minHeight: 56,
              semanticLabel: _rowLabel(rank, row, run, measures),
              builder: (context, hovered) => Container(
                color: hovered ? p.surface : Colors.transparent,
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: ExcludeSemantics(
                  child: Row(
                    children: [
                      SizedBox(
                        width: _rankW,
                        child: Text(
                          '$rank',
                          textAlign: TextAlign.center,
                          style: t.small.copyWith(fontSize: 14),
                        ),
                      ),
                      LangBadge.of(b.key, b.language, size: 26),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            NameTags(
                              backend: b,
                              style: t.body.copyWith(
                                fontWeight: FontWeight.w500,
                                height: 1.25,
                                decoration: hovered
                                    ? TextDecoration.underline
                                    : null,
                              ),
                            ),
                            if (!inCompare) ...[
                              Text(
                                aboutLine(b),
                                style: t.small.copyWith(fontSize: 13.5),
                              ),
                              if (row.extras.isNotEmpty)
                                Padding(
                                  padding: const EdgeInsets.only(top: 4),
                                  child: FeatureChips(extras: row.extras),
                                ),
                            ],
                          ],
                        ),
                      ),
                      for (final m in measures)
                        if (m == Measure.load)
                          SizedBox(
                            width: _barW,
                            child: Row(
                              children: [
                                const SizedBox(width: 12),
                                Expanded(
                                  child: SpeedBar(
                                    share: best <= 0
                                        ? 0
                                        : (row.sustained ?? 0) / best,
                                    color: BackendColors.of(b.key),
                                    capped: row.capped,
                                    height: 12,
                                  ),
                                ),
                                SizedBox(
                                  width: 84,
                                  child: Text(
                                    sustainedText(row),
                                    textAlign: TextAlign.right,
                                    style: t.num(
                                      16,
                                      weight: by == m
                                          ? FontWeight.w700
                                          : FontWeight.w500,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          )
                        else
                          SizedBox(
                            width: _numW,
                            child: _Cell(
                              measure: m,
                              row: row,
                              style: by == m
                                  ? numStyle.copyWith(
                                      fontWeight: FontWeight.w700,
                                    )
                                  : numStyle,
                            ),
                          ),
                    ],
                  ),
                ),
              ),
            ),
          ),
          if (!inCompare)
            SizedBox(
              width: _cmpW,
              child: Align(
                alignment: Alignment.centerRight,
                child: CompareToggle(backend: b),
              ),
            ),
        ],
      ),
    );
  }
}

/// A number cell; the burst adds the share that failed in red when any
/// did.
class _Cell extends StatelessWidget {
  final Measure measure;
  final RankRow row;
  final TextStyle style;

  const _Cell({required this.measure, required this.row, required this.style});

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final failed = row.quick?.burstErrorRate ?? 0;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.end,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          _measureText(measure, row),
          textAlign: TextAlign.right,
          style: style,
        ),
        if (measure == Measure.burst && failed >= 0.005)
          Text(
            '${(failed * 100).round()}% failed',
            textAlign: TextAlign.right,
            style: Txt(
              p,
            ).small.copyWith(fontSize: 13, color: p.danger, height: 1.2),
          ),
      ],
    );
  }
}

class _PhoneRow extends StatelessWidget {
  final int rank;
  final RankRow row;
  final double best;
  final RunSummary run;
  final Measure by;
  final bool inCompare;

  const _PhoneRow({
    super.key,
    required this.rank,
    required this.row,
    required this.best,
    required this.run,
    required this.by,
    required this.inCompare,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    final b = row.backend;
    final nav = HomeNav.of(context);
    final ms = rankMeasures(run);
    // The measure ranked by leads; the others follow in one muted line.
    final others = [
      for (final m in ms)
        if (m != by) '${rankLabel(m, run)} ${_measureText(m, row)}',
    ];
    final failed = row.quick?.burstErrorRate ?? 0;
    return Container(
      decoration: BoxDecoration(
        border: Border(bottom: BorderSide(color: p.line)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Pressable(
              onTap: () => nav.open(b.key),
              radius: 6,
              semanticLabel: _rowLabel(rank, row, run, ms),
              builder: (context, hovered) => Padding(
                padding: const EdgeInsets.symmetric(vertical: 10),
                child: ExcludeSemantics(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        children: [
                          SizedBox(
                            width: 26,
                            child: Text(
                              '$rank',
                              style: t.small.copyWith(fontSize: 13.5),
                            ),
                          ),
                          LangBadge.of(b.key, b.language, size: 26),
                          const SizedBox(width: 8),
                          Expanded(
                            child: NameTags(
                              backend: b,
                              style: t.body.copyWith(
                                fontWeight: FontWeight.w500,
                                height: 1.25,
                              ),
                            ),
                          ),
                          Text(_measureText(by, row), style: t.num(16)),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Padding(
                        padding: const EdgeInsets.only(left: 26),
                        child: SpeedBar(
                          share: best <= 0 ? 0 : (row.sustained ?? 0) / best,
                          color: BackendColors.of(b.key),
                          capped: row.capped,
                          height: 10,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Padding(
                        padding: const EdgeInsets.only(left: 26),
                        child: Wrap(
                          spacing: 8,
                          children: [
                            if (others.isNotEmpty)
                              Text(
                                others.join(' · '),
                                style: t.small.copyWith(fontSize: 13.5),
                              ),
                            if (failed >= 0.005)
                              Text(
                                'Burst: ${(failed * 100).round()}% failed',
                                style: t.small.copyWith(
                                  fontSize: 13.5,
                                  color: p.danger,
                                ),
                              ),
                          ],
                        ),
                      ),
                      if (!inCompare && row.extras.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(left: 26, top: 5),
                          child: FeatureChips(extras: row.extras),
                        ),
                    ],
                  ),
                ),
              ),
            ),
          ),
          if (!inCompare)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: CompareToggle(backend: b),
            ),
        ],
      ),
    );
  }
}

/// Adds a framework to Compare, or takes it out; when Compare is full, it
/// says so instead.
class CompareToggle extends StatelessWidget {
  final BackendResult backend;

  const CompareToggle({super.key, required this.backend});

  @override
  Widget build(BuildContext context) {
    final state = context.watch<DashboardState>();
    final p = context.palette;
    final picked = state.compareKeys.contains(backend.key);
    final full = !state.canAddCompare(backend.key);
    return IconButton(
      tooltip: picked
          ? 'Remove ${backend.name} from compare'
          : full
          ? 'Compare holds ${numberWord(DashboardState.maxCompare)}. Remove one to add ${backend.name}.'
          : 'Compare ${backend.name} with others',
      isSelected: picked,
      onPressed: full ? null : () => state.toggleCompare(backend.key),
      style: IconButton.styleFrom(
        minimumSize: const Size(48, 48),
        side: BorderSide(color: picked ? p.accent : p.line),
        backgroundColor: picked ? p.accentSoft : null,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
      ),
      icon: Icon(Icons.compare_arrows, color: p.muted, size: 20),
      selectedIcon: Icon(Icons.check, color: p.accent, size: 20),
    );
  }
}
