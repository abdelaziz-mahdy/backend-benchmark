import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../app_router.dart';
import '../../models/metrics.dart';
import '../../models/plain.dart';
import '../../models/results.dart';
import '../../state/dashboard_state.dart';
import '../../utils/formatters.dart';
import '../../utils/theme_constants.dart';
import '../../widgets/calm.dart';
import '../../widgets/charts.dart';
import '../../widgets/implementation.dart';
import 'framework_charts.dart';
import 'home_nav.dart';
import '../../widgets/features_table.dart';
import '../../widgets/phase_chart.dart';
import 'ranking.dart';
import 'pickers.dart';

/// The highest requested rate every compared framework held (a passing
/// step at the same rate in each one's recorded steps), and each one's
/// step there. Numbers at this load compare like for like.
class SharedLoad {
  final double rps;
  final Map<String, LoadStep> steps;

  const SharedLoad(this.rps, this.steps);

  static SharedLoad? of(List<BackendResult> bs, String test) {
    Set<double>? common;
    for (final b in bs) {
      final steps = b.scenarios[test]?.steps ?? const [];
      if (steps.isEmpty) return null;
      final held = {
        for (final s in steps)
          if (s.pass) s.targetRps,
      };
      common = common == null ? held : common.intersection(held);
    }
    if (common == null || common.isEmpty) return null;
    final top = common.reduce((a, b) => a > b ? a : b);
    return SharedLoad(top, {
      for (final b in bs)
        b.key: b.scenarios[test]!.steps.firstWhere(
          (s) => s.pass && s.targetRps == top,
        ),
    });
  }
}

/// Compare: up to [DashboardState.maxCompare] frameworks, a plain verdict,
/// each test in words and bars, and the load replay, shared-load numbers
/// and charts folded underneath.
class CompareView extends StatelessWidget {
  const CompareView({super.key});

  @override
  Widget build(BuildContext context) {
    final state = context.watch<DashboardState>();
    final run = state.run!;
    final nav = HomeNav.of(context);
    final t = Txt.of(context);
    final picked = state.compared;
    final tests = testsOf(run);
    final unit = unitFor(state.headline, state.run!);
    final byTest = {
      for (final s in tests)
        s: resultsFor(
          run,
          s,
        ).where((r) => state.compareKeys.contains(r.key)).toList(),
    };
    final parked = state.parkedCompare;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Semantics(header: true, child: Text('Compare frameworks', style: t.h2)),
        const SizedBox(height: 4),
        Text(
          'Pick up to ${numberWord(DashboardState.maxCompare)} frameworks to '
          'see them side by side.',
          style: t.muted,
        ),
        const SizedBox(height: 14),
        _Picked(state: state, picked: picked),
        // Set-aside picks, said for what they are: missing from this run;
        // over the most Compare holds; or, once a place is free, ready to
        // come back with one tap.
        if ([
              for (final k in parked)
                if (run.backend(k) == null) k,
            ]
            case final gone when gone.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(
              '${capFirst(joinAnd([for (final k in gone) state.nameOf(k)]))} '
              '${gone.length == 1 ? 'is' : 'are'} not in this run, so '
              '${gone.length == 1 ? 'it is' : 'they are'} set aside. '
              '${gone.length == 1 ? 'It comes' : 'They come'} back when you '
              'change to a run that has ${gone.length == 1 ? 'it' : 'them'}.',
              style: t.small,
            ),
          ),
        if ([
              for (final k in parked)
                if (run.backend(k) != null) k,
            ]
            case final here when here.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Wrap(
              spacing: 10,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                Text(
                  picked.length >= DashboardState.maxCompare
                      ? '${capFirst(joinAnd([for (final k in here) state.nameOf(k)]))} '
                            '${here.length == 1 ? 'is' : 'are'} set aside: Compare '
                            'holds ${numberWord(DashboardState.maxCompare)}. Remove a '
                            'pick to bring ${here.length == 1 ? 'it' : 'one'} back.'
                      : '${capFirst(joinAnd([for (final k in here) state.nameOf(k)]))} '
                            '${here.length == 1 ? 'was' : 'were'} set aside when '
                            'Compare was full. There is room now'
                            '${here.length > DashboardState.maxCompare - picked.length ? ' for ${numberWord(DashboardState.maxCompare - picked.length)}' : ''}.',
                  style: t.small,
                ),
                if (picked.length < DashboardState.maxCompare)
                  TextLink(
                    // Promise only what the tap does: it fills the free places.
                    label: here.length == 1
                        ? 'Bring it back'
                        : here.length <=
                              DashboardState.maxCompare - picked.length
                        ? 'Bring them back'
                        : 'Bring back ${joinAnd([for (final k in here.take(DashboardState.maxCompare - picked.length)) state.nameOf(k)])}',
                    onTap: state.restoreParked,
                  ),
              ],
            ),
          ),
        if (picked.length < 2) ...[
          const SizedBox(height: 18),
          Text(
            picked.isEmpty
                ? 'Select at least two names.'
                : 'Select at least one more name.',
            style: t.body,
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final b in [
                ...run.backends,
              ]..sort((a, c) => a.name.compareTo(c.name)))
                NameChip(
                  label: b.name,
                  leading: LangBadge.of(b.key, b.language),
                  mine: state.compareKeys.contains(b.key),
                  semanticLabel: state.compareKeys.contains(b.key)
                      ? '${b.name}, picked'
                      : 'Pick ${b.name}',
                  onTap: () => state.toggleCompare(b.key),
                ),
            ],
          ),
        ] else ...[
          const SizedBox(height: 22),
          ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 580),
            child: Semantics(
              liveRegion: true,
              child: Text(
                compareVerdict(
                  byTest,
                  full: {for (final s in tests) s: resultsFor(run, s)},
                ),
                style: t.answer,
              ),
            ),
          ),
          const SizedBox(height: 18),
          for (final s in tests)
            _TestBlock(
              test: s,
              results: byTest[s]!,
              all: resultsFor(run, s),
              missing: [
                for (final b in picked)
                  if (!byTest[s]!.any((r) => r.key == b.key)) b.name,
              ],
              unit: unit,
              onOpen: nav.open,
            ),
          // Old-method runs carry no feature list.
          if (picked.any((x) => x.features.isNotEmpty))
            Container(
              padding: const EdgeInsets.only(top: 18, bottom: 8),
              decoration: BoxDecoration(
                border: Border(top: BorderSide(color: context.palette.line)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Semantics(
                    header: true,
                    child: Text('What each one does for you', style: t.h3),
                  ),
                  const SizedBox(height: 10),
                  FeaturesSideBySide(backends: picked),
                ],
              ),
            ),
          const SizedBox(height: 26),
          // The old method recorded no steps; quick runs hold each framework
          // at its own rates, so neither has a rate they all held.
          if (!run.isLegacy && !run.isQuick) ...[
            Fold(
              key: ValueKey('shared-${run.id}'),
              topLine: true,
              title: 'At a shared load',
              info:
                  'Reply times, processor and memory at a rate all of them '
                  'handled.',
              child: _WithTestPicker(
                child: _Shared(state: state, picked: picked),
              ),
            ),
          ],
          Fold(
            key: ValueKey('charts-${run.id}-${state.compareSet}'),
            title: 'Charts and all numbers',
            info: run.isLegacy
                ? 'Processor and memory over time, every measured number '
                      'side by side, and how each is built.'
                : 'The load steps, processor and memory over time, every '
                      'measured number side by side, and how each is built.',
            child: _WithTestPicker(
              child: _Charts(state: state, picked: picked),
            ),
          ),
        ],
        const SizedBox(height: 30),
        Wrap(
          spacing: 10,
          runSpacing: 10,
          children: [
            if (picked.isNotEmpty || parked.isNotEmpty)
              CalmButton(
                label: 'Clear all',
                onTap: () {
                  final was = [...state.compareKeys];
                  final aside = [...state.parkedCompare];
                  final away = state.awayForRun;
                  final n = was.length + aside.length;
                  state.clearCompare();
                  Messages.show(
                    context,
                    SnackBar(
                      // Set-aside picks count too, and Undo puts both back.
                      content: Text(
                        'Cleared ${numberWord(n)} '
                        '${n == 1 ? 'framework' : 'frameworks'}.',
                      ),
                      behavior: SnackBarBehavior.floating,
                      // Times out, so a stale Undo cannot replace newer
                      // picks.
                      persist: false,
                      action: SnackBarAction(
                        label: 'Undo',
                        onPressed: () => state.undoClear(was, aside, away),
                      ),
                    ),
                  );
                },
              ),
            if (picked.length >= 2)
              CopyLink(
                size: 15.5,
                link: () => '${Uri.base.removeFragment()}#${locationOf(state)}',
              ),
            CalmButton(
              label: 'See all results',
              onTap: () => nav.go(HomeView.all),
            ),
          ],
        ),
      ],
    );
  }
}

/// The picked frameworks, each removable, and the way to add another.
class _Picked extends StatelessWidget {
  final DashboardState state;
  final List<BackendResult> picked;

  const _Picked({required this.state, required this.picked});

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    final full = picked.length >= DashboardState.maxCompare;
    final others = [
      for (final b in state.run!.backends)
        if (!state.compareKeys.contains(b.key)) b,
    ]..sort((a, c) => a.name.compareTo(c.name));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          spacing: 8,
          runSpacing: 8,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            for (final b in picked)
              Pressable(
                key: ValueKey('picked-${b.key}'),
                onTap: () => state.toggleCompare(b.key, restore: true),
                radius: 999,
                semanticLabel: 'Remove ${b.name}',
                builder: (context, hovered) => Container(
                  constraints: const BoxConstraints(minHeight: 44),
                  padding: const EdgeInsets.fromLTRB(7, 0, 8, 0),
                  decoration: BoxDecoration(
                    color: p.accentSoft,
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(
                      color: hovered ? p.accent : p.accentSoft,
                    ),
                  ),
                  child: ExcludeSemantics(
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        LangBadge.of(b.key, b.language),
                        const SizedBox(width: 8),
                        NameTags(
                          backend: b,
                          style: t.body.copyWith(fontSize: 15.5, height: 1.2),
                          oneLine: true,
                        ),
                        const SizedBox(width: 6),
                        Icon(Icons.close, size: 18, color: p.text),
                      ],
                    ),
                  ),
                ),
              ),
            // Only when there is something left to add: an empty menu
            // would be a button that does nothing.
            if (!full && picked.isNotEmpty && others.isNotEmpty)
              PopupMenuButton<String>(
                tooltip: 'Add a framework',
                position: PopupMenuPosition.under,
                constraints: const BoxConstraints(
                  minWidth: 240,
                  maxHeight: 420,
                ),
                onSelected: state.toggleCompare,
                itemBuilder: (context) => [
                  for (final b in others)
                    PopupMenuItem(
                      value: b.key,
                      child: Row(
                        children: [
                          LangBadge.of(b.key, b.language),
                          const SizedBox(width: 10),
                          Flexible(
                            child: NameTags(
                              backend: b,
                              style: t.body,
                              oneLine: true,
                            ),
                          ),
                        ],
                      ),
                    ),
                ],
                child: ExcludeFocus(
                  child: ExcludeSemantics(
                    child: IgnorePointer(
                      child: CalmButton(
                        label: 'Add a framework',
                        icon: Icons.add,
                        onTap: () {},
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
        // The set-aside note says the same when it shows; one line, not two.
        if (full &&
            !state.parkedCompare.any((k) => state.run!.backend(k) != null))
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(
              'That is the most you can compare at once '
              '(${DashboardState.maxCompare}). Remove one to add another.',
              style: t.small,
            ),
          ),
      ],
    );
  }
}

/// One test: its name, what it does, a bar per framework and a sentence.
class _TestBlock extends StatelessWidget {
  final String test;
  final List<Result> results;

  /// Every framework's result in the test, for the boxes under the bars.
  final List<Result> all;
  final List<String> missing;
  final String unit;
  final void Function(String key) onOpen;

  const _TestBlock({
    required this.test,
    required this.results,
    required this.all,
    required this.missing,
    required this.unit,
    required this.onOpen,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 16),
      decoration: BoxDecoration(
        border: Border(top: BorderSide(color: p.line)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          TestHeading(id: test, style: t.h3),
          const SizedBox(height: 8),
          Builder(
            builder: (context) {
              final run = context.read<DashboardState>().run!;
              final keys = {for (final r in results) r.key};
              final rows = [
                for (final r in rankRows(run, test, Measure.load))
                  if (keys.contains(r.backend.key)) r,
              ];
              final best = rows.fold<double>(
                0,
                (m, r) => (r.sustained ?? 0) > m ? r.sustained! : m,
              );
              return RankList(
                run: run,
                rows: [for (final (i, r) in rows.indexed) (i + 1, r)],
                best: best,
                by: Measure.load,
                measures: rankMeasures(run),
                inCompare: true,
              );
            },
          ),
          if (missing.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                '${capFirst(joinAnd(missing))} '
                '${missing.length == 1 ? 'was' : 'were'} not measured here.',
                style: t.small,
              ),
            ),
        ],
      ),
    );
  }
}

/// Reply times, processor and memory of every picked framework at the
/// highest rate all of them held.
class _Shared extends StatelessWidget {
  final DashboardState state;
  final List<BackendResult> picked;

  const _Shared({required this.state, required this.picked});

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    final s = state.scenario;
    final shared = s == null ? null : SharedLoad.of(picked, s);
    if (shared == null) {
      return Text(
        'There is no rate that all of them handled in recorded steps in '
        'this test.',
        style: t.body,
      );
    }
    final cores = appCoreCount(state.run!);
    final rows = <(String, String Function(LoadStep))>[
      (Measure.typical.label, (x) => msText(x.p50)),
      (Measure.slow.label, (x) => msText(x.p99)),
      if (shared.steps.values.every((x) => x.appCpu != null))
        (Measure.processor.label, (x) => cpuText(x.appCpu!, cores)),
      if (shared.steps.values.every((x) => x.appMemMb != null))
        (Measure.memory.label, (x) => memText(x.appMemMb!)),
    ];
    final cell = t.body.copyWith(
      fontSize: 14.5,
      fontFeatures: const [FontFeature.tabularFigures()],
    );
    // Phones: a smaller header and a narrower first column, so a heading
    // like "Processor" never breaks mid-word.
    final narrow = MediaQuery.sizeOf(context).width < 480;
    Widget c(String text, {bool left = false, bool head = false}) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 4),
      child: Text(
        text,
        textAlign: left ? TextAlign.left : TextAlign.right,
        style: head
            ? cell.copyWith(
                color: p.muted,
                height: 1.2,
                fontSize: narrow ? 12.5 : null,
              )
            : cell,
      ),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          '${picked.length == 2 ? 'Both' : 'All ${numberWord(picked.length)}'} '
          'handled ${whole(shared.rps)} '
          'requests a second. At that same rate, from each one\'s recorded '
          'steps:',
          style: t.body,
        ),
        const SizedBox(height: 8),
        if (narrow)
          ByMeasure(
            blocks: [
              for (final r in rows)
                (
                  r.$1,
                  null,
                  [
                    for (final b in picked)
                      (b, Text(r.$2(shared.steps[b.key]!), style: cell)),
                  ],
                ),
            ],
          )
        else
          Table(
            columnWidths: {0: FlexColumnWidth(narrow ? 1.1 : 1.5)},
            defaultVerticalAlignment: TableCellVerticalAlignment.bottom,
            children: [
              TableRow(
                children: [
                  c('Framework', left: true, head: true),
                  for (final r in rows) c(r.$1, head: true),
                ],
              ),
              for (final b in picked)
                TableRow(
                  decoration: BoxDecoration(
                    border: Border(top: BorderSide(color: p.line)),
                  ),
                  children: [
                    Padding(
                      padding: const EdgeInsets.symmetric(
                        vertical: 8,
                        horizontal: 4,
                      ),
                      child: Row(
                        children: [
                          LangBadge.of(b.key, b.language, size: 20),
                          const SizedBox(width: 8),
                          Expanded(child: Text(b.name, style: cell)),
                        ],
                      ),
                    ),
                    for (final r in rows) c(r.$2(shared.steps[b.key]!)),
                  ],
                ),
            ],
          ),
        const SizedBox(height: 4),
        Bullets([
          'Unlike the main numbers, these are at the same rate for all of '
              'them, so they compare like for like. Lower is better.',
        ]),
      ],
    );
  }
}

enum _OverTime { cpu, memory, dbCpu, rps }

/// Step charts, resources over time, every number side by side, and how
/// each one is built.
class _Charts extends StatefulWidget {
  final DashboardState state;
  final List<BackendResult> picked;

  const _Charts({required this.state, required this.picked});

  @override
  State<_Charts> createState() => _ChartsState();
}

class _ChartsState extends State<_Charts> {
  _OverTime _mode = _OverTime.cpu;

  @override
  Widget build(BuildContext context) {
    final state = widget.state;
    final t = Txt.of(context);
    final s = state.scenario;
    if (s == null) return const SizedBox.shrink();
    final here = [
      for (final b in widget.picked)
        if (b.scenarios.containsKey(s)) b,
    ];
    if (here.length < 2) {
      return Text(
        'Fewer than two of them were measured in '
        '${testInfo(s).inSentence}.',
        style: t.body,
      );
    }
    final steps = [
      for (final b in here)
        if (b.scenarios[s]!.steps.isNotEmpty)
          StepSeries(
            b,
            b.scenarios[s]!.steps,
            capped: b.scenarios[s]!.loadgenBound,
          ),
    ];
    final run = state.run!;
    final phases = [
      for (final b in here)
        if (b.scenarios[s]!.quick != null) (b, phaseBars(run, b.scenarios[s]!)),
    ];
    final top = phases
        .expand((x) => x.$2)
        // The scale is set by what was answered, so the bars use the
        // room; a burst asked for more runs off the top as a dashed line.
        .fold<double>(1, (m, b) => b.achieved > m ? b.achieved : m);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (phases.isNotEmpty)
          ChartBlock(
            title: 'What happened in each phase',
            subtitle: 'Bars: requests a second answered, all on one scale.',
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (final (b, bars) in phases) ...[
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      LangBadge.of(b.key, b.language),
                      const SizedBox(width: 8),
                      Flexible(
                        child: NameTags(
                          backend: b,
                          style: t.body.copyWith(fontWeight: FontWeight.w700),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  PhaseChart(bars: bars, top: top, height: 110),
                ],
                const SizedBox(height: 16),
                PhaseLegend(
                  bars: [for (final (_, bars) in phases) ...bars],
                  run: run,
                ),
              ],
            ),
          )
        else if (steps.isNotEmpty) ...[
          ChartBlock(
            title: 'Requests handled at each step',
            subtitle:
                'Where a line leaves the dashed diagonal, that framework '
                'stopped keeping up, or our testing tool could send no more.'
                "${steps.any((x) => x.anyToolLimited) ? " Amber squares stopped at our testing tool's limit, not the framework's." : ''}",
            child: Column(
              children: [
                StepLoadChart(series: steps, mode: StepChartMode.throughput),
                const SizedBox(height: 8),
                ChartLegend(backends: [for (final x in steps) x.backend]),
              ],
            ),
          ),
          ChartBlock(
            title: 'Reply time 99 in 100 beat, at each step',
            subtitle:
                'Above the red line is too slow; hollow points missed '
                'a limit.'
                "${steps.any((x) => x.anyToolLimited) ? " Amber squares stopped at our testing tool's limit, not the framework's." : ''}",
            child: Column(
              children: [
                StepLoadChart(series: steps, mode: StepChartMode.p99),
                const SizedBox(height: 8),
                ChartLegend(backends: [for (final x in steps) x.backend]),
              ],
            ),
          ),
        ],
        _overTime(here, s),
        ChartBlock(
          title: 'All numbers side by side',
          subtitle:
              '${widget.state.run!.isLegacy ? 'The old test sent every framework the same traffic.' : 'Each one at its own result, so only the first rows are a race.'}'
              // Phones show each number's meaning under its name.
              '${MediaQuery.sizeOf(context).width < 480 ? '' : ' Hover over or press and hold a name for what it means.'}',
          child: _SideBySide(state: state, picked: here, test: s),
        ),
      ],
    );
  }

  Widget _overTime(List<BackendResult> here, String s) {
    final series = [
      for (final b in here)
        if (!b.scenarios[s]!.timeseries.isEmpty)
          (b, b.scenarios[s]!.timeseries),
    ];
    if (series.isEmpty) return const SizedBox.shrink();
    bool has(String f) => series.any((x) => x.$2.series.containsKey(f));
    final available = {
      _OverTime.cpu: has('app_cpu'),
      _OverTime.memory: has('app_mem_mb'),
      _OverTime.dbCpu: has('db_cpu'),
      _OverTime.rps: has('rps'),
    };
    final mode = available[_mode]! ? _mode : _OverTime.cpu;
    final field = switch (mode) {
      _OverTime.cpu => 'app_cpu',
      _OverTime.memory => 'app_mem_mb',
      _OverTime.dbCpu => 'db_cpu',
      _OverTime.rps => 'rps',
    };
    final chart = switch (mode) {
      _OverTime.memory => TimeSeriesChart(
        series: series,
        field: field,
        formatFor: memoryAxisFormatter,
      ),
      _OverTime.rps => TimeSeriesChart(
        series: series,
        field: field,
        format: whole,
      ),
      _OverTime.cpu => TimeSeriesChart(
        series: series,
        field: field,
        format: (v) => '${v.toStringAsFixed(0)}%',
        divideBy: appCoreCount(widget.state.run!).toDouble(),
        maxValue: 100,
        ceiling: 100,
        ceilingLabel: appCoreCount(widget.state.run!) == 1
            ? 'its core'
            : 'all its cores',
      ),
      _OverTime.dbCpu => TimeSeriesChart(
        series: series,
        field: field,
        format: (v) => '${v.toStringAsFixed(0)}%',
      ),
    };
    final cores = appCoreCount(widget.state.run!);
    return ChartBlock(
      title: 'Over time',
      subtitle:
          '${widget.state.run!.isLegacy
              ? 'The whole test; every framework ran for the same time.'
              : widget.state.run!.isQuick
              ? 'The whole test, warm-up included. Each framework went through the same phases at its own rates; a line runs longer when a hold failed and a lower one was tried.'
              : 'The whole test, warm-up included. A line runs longer when its framework kept up with more steps, or when its app had to be restarted during the test.'}'
          '${switch (mode) {
            _OverTime.cpu => ' Processor: how much of its ${numberWord(cores)} ${cores == 1 ? 'core' : 'cores'} each one used; 100% is ${cores == 1 ? 'that core' : 'all of them'}.',
            _OverTime.dbCpu => " Database: the database's processor use; 100% is one core.",
            _ => '',
          }}',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SegmentSwitch<_OverTime>(
            label: 'Show over time',
            options: [
              for (final e in available.entries)
                if (e.value)
                  (
                    e.key,
                    switch (e.key) {
                      _OverTime.cpu => 'Processor',
                      _OverTime.memory => 'Memory',
                      _OverTime.dbCpu => 'Database',
                      _OverTime.rps => 'Requests',
                    },
                  ),
            ],
            selected: mode,
            onSelected: (m) => setState(() => _mode = m),
          ),
          const SizedBox(height: 12),
          chart,
          const SizedBox(height: 8),
          ChartLegend(backends: [for (final x in series) x.$1]),
        ],
      ),
    );
  }
}

/// Every measured number of the picked frameworks in one test, plus how
/// each one is built and where its source is. Scrolls sideways on a phone.
class _SideBySide extends StatelessWidget {
  final DashboardState state;
  final List<BackendResult> picked;
  final String test;

  const _SideBySide({
    required this.state,
    required this.picked,
    required this.test,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    final rs = [for (final b in picked) b.scenarios[test]!];
    final metrics = Metrics.available(rs, Metrics.all);
    final sha = state.run!.dirty ? null : state.run!.gitSha;
    final cell = t.body.copyWith(
      fontSize: 14,
      height: 1.3,
      fontFeatures: const [FontFeature.tabularFigures()],
    );
    String fmt(Metric m, double? v, {bool capped = false}) {
      if (v == null) return '—';
      return switch (m.unit) {
        // "40,000+": the result hit our testing tool's limit.
        Unit.rps when m.id == 'sustainable_rps' && capped => '${whole(v)}+',
        Unit.rps || Unit.ratio => whole(v),
        Unit.ms => msText(v),
        // The app's share of its own cores, as in every other table.
        Unit.cpu when m.id == 'app_cpu' => cpuText(v, appCoreCount(state.run!)),
        Unit.cpu => '${whole(v)}%',
        Unit.mb => memText(v),
        Unit.bytes => bytesText(v),
        Unit.seconds => secondsText(v),
        Unit.percent => formatMetricShort(m, v),
      };
    }

    Widget c(Widget child) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 7, horizontal: 6),
      child: child,
    );
    // The same labels as the profile's "How it is built" card.
    final impl = <(String, String? Function(BackendResult))>[
      for (final (i, (label, _)) in picked.first.builtFacts.indexed)
        (label, (b) => b.builtFacts[i].$2),
    ];
    // Build details a run did not record come from today's code; say so,
    // as the profile's card does.
    final today = [
      for (final b in picked)
        if (b.implementationFrom == 'manifest') b.name,
    ];
    final Widget? fromToday = today.isEmpty
        ? null
        : Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(
              'How ${joinAnd(today)} ${today.length == 1 ? 'is' : 'are'} '
              "built comes from today's code: this run did not record it.",
              style: t.small,
            ),
          );
    // A phone gets one block per number, one row per framework, instead
    // of a table wider than the screen.
    if (MediaQuery.sizeOf(context).width < 480) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          ByMeasure(
            blocks: [
              for (final m in metrics)
                (
                  plainMetricLabel(m, state.run),
                  metricMeaning(m, state.run!),
                  [
                    for (final b in picked)
                      (
                        b,
                        Text(
                          fmt(
                            m,
                            m.value(b.scenarios[test]!),
                            capped: b.scenarios[test]!.loadgenBound,
                          ),
                          style: cell,
                        ),
                      ),
                  ],
                ),
              for (final (label, value) in impl)
                if (picked.any((b) => value(b) != null))
                  (
                    label,
                    null,
                    [
                      for (final b in picked)
                        (
                          b,
                          Text(
                            value(b) ?? '—',
                            style: cell.copyWith(fontSize: 13),
                          ),
                        ),
                    ],
                  ),
              (
                'Code',
                null,
                [
                  for (final b in picked)
                    (
                      b,
                      b.sourceUrl == null
                          ? Text('—', style: cell)
                          : SourceLink(
                              url: b.sourceUrlAt(sha) ?? b.sourceUrl!,
                              label: 'Code on GitHub',
                              fontSize: 13,
                            ),
                    ),
                ],
              ),
            ],
          ),
          ?fromToday,
        ],
      );
    }
    final table = Table(
      columnWidths: {
        0: const FixedColumnWidth(170),
        for (var i = 1; i <= picked.length; i++) i: const FixedColumnWidth(150),
      },
      defaultVerticalAlignment: TableCellVerticalAlignment.top,
      children: [
        TableRow(
          children: [
            const SizedBox.shrink(),
            for (final b in picked)
              c(
                Row(
                  mainAxisAlignment: MainAxisAlignment.end,
                  children: [
                    LangBadge.of(b.key, b.language, size: 20),
                    const SizedBox(width: 6),
                    Flexible(
                      child: Text(
                        b.name,
                        textAlign: TextAlign.right,
                        // A wrapped name stays as wide as its longest line,
                        // so the badge stays next to it.
                        textWidthBasis: TextWidthBasis.longestLine,
                        style: cell.copyWith(fontWeight: FontWeight.w700),
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
        for (final m in metrics)
          TableRow(
            decoration: BoxDecoration(
              border: Border(top: BorderSide(color: p.line)),
            ),
            children: [
              c(
                Tooltip(
                  message: metricMeaning(m, state.run!),
                  child: Text(plainMetricLabel(m, state.run), style: cell),
                ),
              ),
              for (final b in picked)
                c(
                  Text(
                    fmt(
                      m,
                      m.value(b.scenarios[test]!),
                      capped: b.scenarios[test]!.loadgenBound,
                    ),
                    textAlign: TextAlign.right,
                    style: cell,
                  ),
                ),
            ],
          ),
        for (final (label, value) in impl)
          if (picked.any((b) => value(b) != null))
            TableRow(
              decoration: BoxDecoration(
                border: Border(top: BorderSide(color: p.line)),
              ),
              children: [
                c(Text(label, style: cell.copyWith(color: p.muted))),
                for (final b in picked)
                  c(Text(value(b) ?? '—', style: cell.copyWith(fontSize: 13))),
              ],
            ),
        TableRow(
          decoration: BoxDecoration(
            border: Border(top: BorderSide(color: p.line)),
          ),
          children: [
            c(Text('Code', style: cell.copyWith(color: p.muted))),
            for (final b in picked)
              c(
                b.sourceUrl == null
                    ? Text('—', style: cell)
                    : Align(
                        alignment: Alignment.centerLeft,
                        child: SourceLink(
                          url: b.sourceUrlAt(sha) ?? b.sourceUrl!,
                          label: 'Code on GitHub',
                          fontSize: 13,
                        ),
                      ),
              ),
          ],
        ),
      ],
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SingleChildScrollView(scrollDirection: Axis.horizontal, child: table),
        ?fromToday,
      ],
    );
  }
}

/// A fold's content with the test picker on top, right next to what it
/// changes.
class _WithTestPicker extends StatelessWidget {
  final Widget child;

  const _WithTestPicker({required this.child});

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      const TestPicker(label: 'Kind of work'),
      const SizedBox(height: 14),
      child,
    ],
  );
}

/// Numbers for a phone: one block per number (its name, and a line per
/// framework with its badge, name and value), where a side-by-side table
/// would run off the screen or break names mid-word.
class ByMeasure extends StatelessWidget {
  final List<(String, String?, List<(BackendResult, Widget)>)> blocks;

  const ByMeasure({super.key, required this.blocks});

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final (label, help, rows) in blocks)
          Container(
            padding: const EdgeInsets.symmetric(vertical: 10),
            decoration: BoxDecoration(
              border: Border(top: BorderSide(color: p.line)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  label,
                  style: t.small.copyWith(fontWeight: FontWeight.w700),
                ),
                if (help != null)
                  Text(help, style: t.small.copyWith(fontSize: 13)),
                const SizedBox(height: 6),
                for (final (b, value) in rows)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 3),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        LangBadge.of(b.key, b.language, size: 18),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            b.name,
                            style: t.body.copyWith(fontSize: 14.5),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Flexible(
                          child: Align(
                            alignment: Alignment.centerRight,
                            child: value,
                          ),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
      ],
    );
  }
}
