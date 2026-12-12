import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../app_router.dart';
import '../../models/plain.dart';
import '../../models/results.dart';
import '../../state/dashboard_state.dart';
import '../../utils/colors.dart';
import '../../utils/theme_constants.dart';
import '../../widgets/calm.dart';
import 'framework_charts.dart';
import 'home_nav.dart';
import '../../widgets/features_table.dart';
import '../../widgets/implementation.dart';
import 'compare_picker.dart';
import 'ranking.dart';

/// One framework: a picker (type to find one), the names when nothing is
/// chosen, and the chosen framework's profile.
class OneFrameworkView extends StatelessWidget {
  const OneFrameworkView({super.key});

  @override
  Widget build(BuildContext context) {
    final state = context.watch<DashboardState>();
    final run = state.run!;
    final nav = HomeNav.of(context);
    final t = Txt.of(context);
    final b = state.selectedBackend;
    final alpha = [...run.backends]..sort((a, c) => a.name.compareTo(c.name));
    final missing = state.missingKey;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        FrameworkPicker(
          key: ValueKey('picker-${run.id}-${b?.key}'),
          backends: alpha,
          selected: b,
          focusNode: nav.picker,
          onSelected: (key) {
            // Focus moves to the profile's name, not back into the search
            // field, so a phone keyboard does not cover the profile.
            nav.open(key);
          },
        ),
        if (missing != null && b == null)
          Padding(
            padding: const EdgeInsets.only(top: 12),
            child: Text(
              '${capFirst(state.nameOf(missing))} was not part of this run. '
              'Pick another framework, or change the run.',
              style: t.body,
            ),
          ),
        if (b == null) ...[
          const SizedBox(height: 20),
          // Every framework, grouped under its language.
          for (final (lang, group) in byLanguage(run.backends)) ...[
            Padding(
              padding: const EdgeInsets.only(top: 10, bottom: 6),
              child: LanguageHeading(lang),
            ),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final x in group)
                  NameChip(
                    label: x.name,
                    leading: LangBadge.of(x.key, x.language),
                    onTap: () => nav.open(x.key),
                  ),
              ],
            ),
          ],
        ] else
          Padding(
            padding: const EdgeInsets.only(top: 24),
            child: _Profile(state: state, run: run, backend: b),
          ),
      ],
    );
  }
}

/// The design's select as a tree: each language a header with its badge,
/// its frameworks under it. Typing narrows the list (name, language or
/// runtime) and keeps the headers of what matches. Enter picks the first
/// match.
/// Header entries' values: never a framework key.
const _header = '__language__';

class FrameworkPicker extends StatelessWidget {
  final List<BackendResult> backends;
  final BackendResult? selected;
  final FocusNode focusNode;
  final ValueChanged<String> onSelected;

  const FrameworkPicker({
    super.key,
    required this.backends,
    required this.selected,
    required this.focusNode,
    required this.onSelected,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    final border = OutlineInputBorder(
      borderRadius: BorderRadius.circular(10),
      borderSide: BorderSide(color: p.text),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text('Framework', style: t.small),
        const SizedBox(height: 6),
        LayoutBuilder(
          builder: (context, c) => DropdownMenu<String>(
            width: c.maxWidth < 360 ? c.maxWidth : 360,
            menuHeight: 380,
            focusNode: focusNode,
            initialSelection: selected?.key,
            hintText: 'Choose a framework…',
            enableFilter: true,
            requestFocusOnTap: true,
            textStyle: t.body,
            filterCallback: (entries, filter) {
              final q = filter.trim();
              // The field shows the chosen name; that is not a search.
              if (q.isEmpty || q == selected?.name) return entries;
              final hit = {
                for (final b in backends)
                  if (b.matches(q)) b.key,
              };
              final langs = {
                for (final b in backends)
                  if (hit.contains(b.key)) b.language,
              };
              return [
                for (final e in entries)
                  if (hit.contains(e.value) ||
                      (e.value.startsWith(_header) &&
                          langs.contains(e.value.substring(_header.length))))
                    e,
              ];
            },
            // A search's first framework, never a header, is what Enter picks.
            searchCallback: (entries, query) {
              final q = query.trim();
              if (q.isEmpty || q == selected?.name) return null;
              final i = entries.indexWhere(
                (e) => e.enabled && !e.value.startsWith(_header),
              );
              return i < 0 ? null : i;
            },
            inputDecorationTheme: InputDecorationTheme(
              filled: true,
              fillColor: p.surface,
              isDense: false,
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 12,
                vertical: 12,
              ),
              border: border,
              enabledBorder: border,
              focusedBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(10),
                borderSide: BorderSide(color: p.focus, width: 3),
              ),
              hintStyle: t.muted,
            ),
            menuStyle: MenuStyle(
              backgroundColor: WidgetStatePropertyAll(p.surface),
            ),
            leadingIcon: selected == null
                ? const Icon(Icons.search)
                : Padding(
                    padding: const EdgeInsets.all(10),
                    child: LangBadge.of(selected!.key, selected!.language),
                  ),
            dropdownMenuEntries: [
              for (final (lang, group) in byLanguage(backends)) ...[
                DropdownMenuEntry(
                  value: '$_header$lang',
                  label: languageLabel(lang),
                  enabled: false,
                  leadingIcon: LangBadge.of(group.first.key, lang, size: 20),
                  style: MenuItemButton.styleFrom(
                    disabledForegroundColor: p.muted,
                    textStyle: t.small.copyWith(fontWeight: FontWeight.w700),
                    minimumSize: const Size(0, 36),
                  ),
                ),
                for (final b in group)
                  DropdownMenuEntry(
                    value: b.key,
                    label: b.name,
                    labelWidget: NameTags(
                      backend: b,
                      style: t.body,
                      oneLine: true,
                    ),
                    leadingIcon: Padding(
                      padding: const EdgeInsets.only(left: 22),
                      child: LangBadge.of(b.key, b.language, size: 20),
                    ),
                    style: MenuItemButton.styleFrom(
                      foregroundColor: p.text,
                      textStyle: t.body,
                      minimumSize: const Size(0, 44),
                    ),
                  ),
              ],
            ],
            onSelected: (key) {
              if (key == null || key.startsWith(_header)) return;
              if (key != selected?.key) onSelected(key);
            },
          ),
        ),
      ],
    );
  }
}

class _Profile extends StatelessWidget {
  final DashboardState state;
  final RunSummary run;
  final BackendResult backend;

  const _Profile({
    required this.state,
    required this.run,
    required this.backend,
  });

  @override
  Widget build(BuildContext context) {
    final nav = HomeNav.of(context);
    final p = context.palette;
    final t = Txt(p);
    final b = backend;
    final about = [
      aboutLine(b),
      ?b.versionLine,
      if (b.formerName != null) 'named "${b.formerName}" in this run',
    ].join(' · ');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Focus(
          focusNode: nav.profileHeading,
          child: Semantics(
            header: true,
            child: Row(
              children: [
                LangBadge.of(b.key, b.language, size: 36),
                const SizedBox(width: 12),
                Flexible(
                  child: NameTags(backend: b, style: t.h1),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 6),
        Text(about, style: t.muted.copyWith(fontSize: 15.5)),
        const SizedBox(height: 14),
        Wrap(
          spacing: 14,
          runSpacing: 10,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            CopyLink(
              link: () => '${Uri.base.removeFragment()}#${locationOf(state)}',
            ),
            CalmButton(
              label: 'Compare with…',
              icon: Icons.compare_arrows,
              filled: true,
              onTap: () => showComparePicker(context, state, b),
            ),
          ],
        ),
        const SizedBox(height: 26),
        const _Heading('How it ranks'),
        const SizedBox(height: 8),
        _RankTable(run: run, backend: b),
        const SizedBox(height: 30),
        // Old-method runs carry no feature list.
        if (b.features.isNotEmpty) ...[
          const _Heading('What it does for you'),
          FeaturesTable(backend: b),
          const SizedBox(height: 30),
        ],
        const _Heading('How it is built'),
        const SizedBox(height: 10),
        ImplementationCard(
          backend: b,
          flags: const [],
          runSha: run.gitSha,
          runDirty: run.dirty,
        ),
        const SizedBox(height: 26),
        Fold(
          key: ValueKey('charts-${run.id}-${b.key}'),
          title: 'Test details',
          topLine: true,
          subtitle: run.isQuick
              ? 'Each phase of the test, processor and memory over time, '
                    'reply times, every number and its history.'
              : run.isLegacy
              ? 'Reply times, processor and memory over time, every number '
                    'and its history.'
              : 'Every step of the load, reply times, processor and memory '
                    'over time, every number and its history.',
          child: FrameworkCharts(backend: b),
        ),
      ],
    );
  }
}

class _Heading extends StatelessWidget {
  final String text;

  const _Heading(this.text);

  @override
  Widget build(BuildContext context) =>
      Semantics(header: true, child: Text(text, style: Txt.of(context).h2));
}

/// Where it ranks in each test, with its numbers: one row per test on a
/// wide screen, one block per test on a phone.
class _RankTable extends StatelessWidget {
  final RunSummary run;
  final BackendResult backend;

  const _RankTable({required this.run, required this.backend});

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    final tests = testsOf(run);
    final measures = rankMeasures(run);
    final rows = [
      for (final test in tests)
        if (backend.scenarios.containsKey(test))
          (test, rankRows(run, test, Measure.load)),
    ];
    if (rows.isEmpty) {
      return Text(
        '${capFirst(backend.name)} has no results in this run.',
        style: t.body,
      );
    }
    final missing = [
      for (final test in tests)
        if (!backend.scenarios.containsKey(test)) testInfo(test).short,
    ];
    String place(List<RankRow> all) {
      final i = all.indexWhere((r) => r.backend.key == backend.key);
      return '${ordinal(i + 1)} of ${all.length}';
    }

    String value(Measure m, RankRow r) {
      if (m == Measure.load) return sustainedText(r);
      final v = r.result == null
          ? null
          : m.metric(headlineOf(run)).value(r.result!);
      return v == null ? '—' : m.format(v, appCoreCount(run));
    }

    final numStyle = t.num(15.5, weight: FontWeight.w500);
    return LayoutBuilder(
      builder: (context, c) {
        final wide = c.maxWidth >= 640;
        final body = <Widget>[];
        for (final (test, all) in rows) {
          final r = all.firstWhere((x) => x.backend.key == backend.key);
          final failed = r.quick?.burstErrorRate ?? 0;
          if (wide) {
            body.add(
              Container(
                decoration: BoxDecoration(
                  border: Border(bottom: BorderSide(color: p.line)),
                ),
                padding: const EdgeInsets.symmetric(vertical: 10),
                child: Row(
                  children: [
                    Expanded(
                      child: Row(
                        children: [
                          Icon(testIcon(test), size: 18, color: p.muted),
                          const SizedBox(width: 8),
                          Flexible(
                            child: Text(testInfo(test).short, style: t.body),
                          ),
                          InfoTip(testInfo(test).what, size: 16),
                        ],
                      ),
                    ),
                    SizedBox(
                      width: 110,
                      child: Text(
                        place(all),
                        textAlign: TextAlign.right,
                        style: t.small.copyWith(color: p.text),
                      ),
                    ),
                    for (final m in measures)
                      SizedBox(
                        width: 110,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            Text(
                              value(m, r),
                              style: m == Measure.load ? t.num(16.5) : numStyle,
                            ),
                            if (m == Measure.burst && failed >= 0.005)
                              Text(
                                '${(failed * 100).round()}% failed',
                                style: t.small.copyWith(
                                  fontSize: 13,
                                  color: p.danger,
                                  height: 1.2,
                                ),
                              ),
                          ],
                        ),
                      ),
                  ],
                ),
              ),
            );
          } else {
            body.add(
              Container(
                decoration: BoxDecoration(
                  border: Border(bottom: BorderSide(color: p.line)),
                ),
                padding: const EdgeInsets.symmetric(vertical: 10),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Icon(testIcon(test), size: 18, color: p.muted),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            '${testInfo(test).short} · ${place(all)}',
                            style: t.body.copyWith(fontSize: 16),
                          ),
                        ),
                        Text(sustainedText(r), style: t.num(16.5)),
                      ],
                    ),
                    Padding(
                      padding: const EdgeInsets.only(left: 26, top: 2),
                      child: Text(
                        [
                          for (final m in measures)
                            if (m != Measure.load)
                              '${rankLabel(m, run)} ${value(m, r)}',
                          if (failed >= 0.005)
                            'burst ${(failed * 100).round()}% failed',
                        ].join(' · '),
                        style: t.small.copyWith(fontSize: 13.5),
                      ),
                    ),
                  ],
                ),
              ),
            );
          }
        }
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (wide)
              Container(
                decoration: BoxDecoration(
                  border: Border(bottom: BorderSide(color: p.line)),
                ),
                padding: const EdgeInsets.only(bottom: 6),
                child: Row(
                  children: [
                    Expanded(child: Text('Kind of work', style: _head(t))),
                    SizedBox(
                      width: 110,
                      child: Text(
                        'Place',
                        textAlign: TextAlign.right,
                        style: _head(t),
                      ),
                    ),
                    for (final m in measures)
                      SizedBox(
                        width: 110,
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.end,
                          children: [
                            Flexible(
                              child: Text(
                                rankLabel(m, run),
                                textAlign: TextAlign.right,
                                style: _head(t),
                              ),
                            ),
                            InfoTip(rankHelp(m, run), size: 15),
                          ],
                        ),
                      ),
                  ],
                ),
              ),
            ...body,
            if (missing.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(
                  'Not measured: ${joinAnd(missing)}.',
                  style: t.small,
                ),
              ),
          ],
        );
      },
    );
  }

  static TextStyle _head(Txt t) =>
      t.small.copyWith(fontSize: 13.5, fontWeight: FontWeight.w700);
}
