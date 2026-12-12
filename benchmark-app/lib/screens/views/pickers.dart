import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../models/plain.dart';
import '../../models/results.dart';
import '../../state/dashboard_state.dart';
import '../../utils/theme_constants.dart';
import '../../widgets/calm.dart';

/// "What to show": the result, or another measure, for the bars and the
/// table of every number, with what it means behind an (i). Lists only
/// what the run measured.
class MeasurePicker extends StatelessWidget {
  final RunSummary run;

  const MeasurePicker({super.key, required this.run});

  @override
  Widget build(BuildContext context) {
    final state = context.watch<DashboardState>();
    final tests = testsOf(run);
    final options = [
      for (final x in Measure.values)
        if (x == state.measure ||
            tests.any((id) => measureResults(run, id, x).isNotEmpty))
          (x, x.title(run)),
    ];
    return Wrap(
      spacing: 6,
      crossAxisAlignment: WrapCrossAlignment.end,
      children: [
        CalmSelect<Measure>(
          label: 'What to show',
          value: state.measure,
          options: options,
          onChanged: state.setMeasure,
          maxWidth: 400,
        ),
        Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: InfoTip(measureMeaning(state.measure, run)),
        ),
      ],
    );
  }
}

/// "Show": all backends, only web servers or only frameworks, for the bars
/// and the table of every number. Hidden when the run has one kind.
class KindPicker extends StatelessWidget {
  const KindPicker({super.key});

  @override
  Widget build(BuildContext context) {
    final state = context.watch<DashboardState>();
    final kinds = state.runKinds;
    if (kinds.isEmpty) return const SizedBox.shrink();
    final t = Txt.of(context);
    return ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 420),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text('Show', style: t.small),
              const SizedBox(width: 2),
              const InfoTip(
                'Web servers route requests on an HTTP server and leave the '
                'rest to you (Relic, Express, FastAPI, actix-web). Frameworks '
                'bring the whole stack: database layer, RPC, dependency '
                'injection (Serverpod, Spring Boot, Django, FOAM3).',
              ),
            ],
          ),
          const SizedBox(height: 2),
          SegmentSwitch<BackendKind?>(
            label: 'Show',
            options: [(null, 'All'), for (final k in kinds) (k, k.plural)],
            selected: state.shownKind,
            onSelected: state.setShownKind,
          ),
        ],
      ),
    );
  }
}

/// A test's icon and name, with what it does behind an (i).
class TestHeading extends StatelessWidget {
  final String id;
  final TextStyle? style;

  /// [TestInfo.whatFor] for a framework without a database.
  final bool noDatabase;

  const TestHeading({
    super.key,
    required this.id,
    this.style,
    this.noDatabase = false,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    final info = testInfo(id);
    final st = style ?? t.h2;
    return Semantics(
      header: true,
      child: Row(
        children: [
          Icon(testIcon(id), size: (st.fontSize ?? 20) + 2, color: p.accent),
          const SizedBox(width: 8),
          Flexible(child: Text(info.title, style: st)),
          if (info.what.isNotEmpty)
            InfoTip(info.whatFor(noDatabase: noDatabase)),
        ],
      ),
    );
  }
}
