import 'package:material_ui/material_ui.dart';

import '../models/plain.dart';
import '../models/results.dart';
import '../state/dashboard_state.dart';
import '../utils/theme_constants.dart';

/// Short name of a run for the run lists: "Latest results · Apple M2 Pro".
/// A combined view other than [newest] is an older method's, and says so.
String runLabel(RunIndexEntry e, {RunIndexEntry? newest}) {
  final date = longDate(e.date);
  return switch (e.kind) {
    RunKind.latest when newest == null || e == newest =>
      'Latest results, ${methodName(e.methodology).toLowerCase()} · '
          '${e.machine.cpu}',
    RunKind.latest =>
      '${methodName(e.methodology)} results (version ${methodNumber(e)}) · '
          '${e.machine.cpu}',
    RunKind.legacy => 'Old method (v1) · $date',
    RunKind.run => [
      date,
      methodName(e.methodology),
      if (e.contributor != null) 'by ${e.contributor}',
      e.machine.cpu,
      if (e.backends.length == 1)
        '1 framework'
      else
        '${e.backends.length} frameworks',
    ].join(' · '),
  };
}

/// How a run measured: quick mode (probe, holds, burst), deep mode (the
/// step search, three tries) or the old v1 method.
String methodName(String methodology) => methodology.endsWith('-quick')
    ? 'Quick mode'
    : methodology == 'v1'
    ? 'Old method'
    : 'Deep mode';

/// "2.1" from "v2.1".
String methodNumber(RunIndexEntry e) =>
    e.methodology.startsWith('v') ? e.methodology.substring(1) : e.methodology;

/// The tool that sent the load in a run of [methodology]: Locust for v1,
/// k6 for v2 and v2.1, vegeta from v3 on.
String loadTool(String methodology) => switch (methodology) {
  'v1' => 'Locust',
  'v2' || 'v2.1' => 'k6',
  _ => 'vegeta',
};

/// Second line of a run in the lists: method, load tool, date, size.
String runDetail(RunIndexEntry e) => [
  e.isLegacy
      ? 'cannot be compared with newer runs'
      : 'method version ${methodNumber(e)}',
  'load from ${loadTool(e.methodology)}',
  if (e.kind == RunKind.latest && e.date != null) 'up to ${longDate(e.date)}',
  if (e.kind == RunKind.latest && e.runs.length > 1)
    'combined from ${numberWord(e.runs.length)} runs',
  if (e.kind != RunKind.run) '${e.backends.length} frameworks',
].join(' · ');

/// "Change run": today's run switcher, every run including the old v1 one.
/// Picking one loads it in place; the last item opens the method page.
class ChangeRunButton extends StatelessWidget {
  final DashboardState state;

  const ChangeRunButton({super.key, required this.state});

  static const _method = '__method__';

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    // The run on screen is the one marked "shown now", not one loading.
    final entry = state.shownEntry ?? state.entry;
    return PopupMenuButton<String>(
      tooltip: 'Show the results of another run',
      position: PopupMenuPosition.under,
      constraints: const BoxConstraints(minWidth: 280, maxWidth: 400),
      onSelected: (id) {
        if (id == _method) {
          state.setPage(DashboardPage.method);
          return;
        }
        final e = state.index.where((x) => x.id == id).firstOrNull;
        if (e != null && e != state.entry) state.selectRun(e, inPlace: true);
      },
      itemBuilder: (context) => [
        PopupMenuItem<String>(
          enabled: false,
          height: 32,
          child: Text('Show the results of', style: body(13.5, color: p.muted)),
        ),
        for (final e in state.index)
          PopupMenuItem<String>(
            value: e.id,
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        runLabel(e, newest: state.index.firstOrNull),
                        style: body(
                          15,
                          color: p.text,
                          weight: e == entry
                              ? FontWeight.w700
                              : FontWeight.w400,
                        ),
                      ),
                      Text(runDetail(e), style: body(13, color: p.muted)),
                      if (e.dirty)
                        Text(
                          'Made from code with changes not yet saved',
                          style: body(13, color: p.muted),
                        ),
                    ],
                  ),
                ),
                if (e == entry)
                  Padding(
                    padding: const EdgeInsets.only(left: 8),
                    child: Icon(
                      Icons.check,
                      size: 18,
                      color: p.accent,
                      semanticLabel: 'shown now',
                    ),
                  ),
              ],
            ),
          ),
        const PopupMenuDivider(),
        PopupMenuItem<String>(
          value: _method,
          child: Text('How this run was made', style: body(15, color: p.text)),
        ),
      ],
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 44),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 4),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                'Change run',
                style: body(14.5, color: p.accent, weight: FontWeight.w700)
                    .copyWith(
                      decoration: TextDecoration.underline,
                      decorationColor: p.accent,
                    ),
              ),
              Icon(Icons.expand_more, size: 18, color: p.accent),
            ],
          ),
        ),
      ),
    );
  }
}

/// Said when a run could not be loaded: the run on screen stays, and Try
/// again asks for it again. It stays until the next run choice.
///
/// [inPlace]: shown only for a run picked from a run choice (true), only
/// for one Back or a link asked for (false), or for both (null).
class RunLoadFailedNote extends StatelessWidget {
  final DashboardState state;
  final bool? inPlace;

  const RunLoadFailedNote({super.key, required this.state, this.inPlace});

  @override
  Widget build(BuildContext context) {
    final failed = state.failedRun;
    if (failed == null || (inPlace != null && inPlace != state.failedInPlace)) {
      return const SizedBox.shrink();
    }
    final p = context.palette;
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Wrap(
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 10,
        runSpacing: 4,
        children: [
          Text.rich(
            TextSpan(
              children: [
                WidgetSpan(
                  alignment: PlaceholderAlignment.middle,
                  child: Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: Icon(Icons.error_outline, size: 16, color: p.danger),
                  ),
                ),
                TextSpan(
                  text:
                      'Could not load '
                      '${runLabel(failed, newest: state.index.firstOrNull)}.',
                ),
              ],
            ),
            style: body(13.5, color: p.text),
          ),
          TextButton(
            onPressed: state.retryFailed,
            style: TextButton.styleFrom(
              foregroundColor: p.accent,
              minimumSize: const Size(44, 36),
              padding: const EdgeInsets.symmetric(horizontal: 8),
            ),
            child: Text(
              'Try again',
              style: body(13.5, color: p.accent, weight: FontWeight.w700),
            ),
          ),
        ],
      ),
    );
  }
}
