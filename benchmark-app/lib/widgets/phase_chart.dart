import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../models/plain.dart';
import '../models/results.dart';
import '../models/slo.dart';
import '../utils/theme_constants.dart';
import 'calm.dart';

/// What happened in one phase of a quick run, ready to draw.
class PhaseBar {
  /// "Peak", "Hold 80%", "Burst 2×".
  final String label;
  final double achieved;

  /// What was asked for (holds and the burst); null for the probe, which
  /// sent as fast as replies came back.
  final double? asked;
  final double p99Ms;

  /// Holds only: true when it stayed within the limits.
  final bool? pass;

  /// One or two words under the bar: "held 60 s", "too slow".
  final String outcome;

  /// Seconds into the test, for marking the time axis.
  final double? startS;

  const PhaseBar({
    required this.label,
    required this.achieved,
    required this.asked,
    required this.p99Ms,
    required this.pass,
    required this.outcome,
    this.startS,
  });
}

/// The phases of [r] in time order: the probe, each hold, the burst.
/// Built from the recorded phases, or from the quick summary and holds
/// when a run predates them. Empty for runs that are not quick.
List<PhaseBar> phaseBars(RunSummary run, ScenarioResult r) {
  final q = r.quick;
  if (q == null) return const [];
  final limits = Slo.of(run.params);
  final peak = q.peakRps ?? 0;
  final holdS = run.params['sustain_seconds'];
  final fallbackS = run.params['fallback_seconds'];
  final burstFactor = run.params['burst_factor'] is num
      ? (run.params['burst_factor'] as num).toDouble()
      : 2.0;
  String share(double target) {
    if (peak <= 0) return 'Hold';
    final pct = (target / peak * 100 / 5).round() * 5;
    return 'Hold $pct%';
  }

  PhaseBar hold(Phase p, num? seconds) => PhaseBar(
    label: share(p.targetRps),
    achieved: p.achievedRps,
    asked: p.targetRps,
    p99Ms: p.p99Ms,
    pass: p.pass,
    outcome: p.pass
        ? (seconds == null ? 'held' : 'held ${whole(seconds)} s')
        : limits.shortReason(p.achievedRps, p.targetRps, p.p99Ms, p.errorRate),
    startS: p.startS,
  );

  final burstLabel =
      'Burst ${burstFactor == burstFactor.roundToDouble() ? burstFactor.round() : burstFactor}×';
  String burstOutcome(double errors) =>
      errors >= 0.005 ? '${(errors * 100).round()}% failed' : 'none failed';

  if (r.phases.isNotEmpty) {
    return [
      for (final p in r.phases)
        if (p.name == 'probe')
          PhaseBar(
            label: 'Peak',
            achieved: p.achievedRps,
            asked: null,
            p99Ms: p.p99Ms,
            pass: null,
            outcome: 'the most it answered',
            startS: p.startS,
          )
        else if (p.isHold)
          hold(p, p.name == 'sustained' ? holdS as num? : fallbackS as num?)
        else if (p.name == 'burst')
          PhaseBar(
            label: burstLabel,
            achieved: p.achievedRps,
            asked: p.targetRps,
            p99Ms: p.p99Ms,
            pass: null,
            outcome: burstOutcome(p.errorRate),
            startS: p.startS,
          ),
    ];
  }
  // Older quick results: the holds are the recorded steps, busiest first.
  final holds = [...r.steps]
    ..sort((a, b) => b.targetRps.compareTo(a.targetRps));
  return [
    if (q.peakRps != null)
      PhaseBar(
        label: 'Peak',
        achieved: q.peakRps!,
        asked: null,
        p99Ms: q.probeP99Ms ?? 0,
        pass: null,
        outcome: 'the most it answered',
      ),
    for (final s in holds)
      hold(
        Phase(
          name: 'sustained',
          targetRps: s.targetRps,
          achievedRps: s.achievedRps,
          errorRate: s.errorRate,
          p99Ms: s.p99,
          startS: 0,
          endS: 0,
          pass: s.pass,
        ),
        null,
      ),
    if (q.burstRps != null && q.burstAchievedRps != null)
      PhaseBar(
        label: burstLabel,
        achieved: q.burstAchievedRps!,
        asked: q.burstRps,
        p99Ms: q.burstP99Ms ?? 0,
        pass: null,
        outcome: burstOutcome(q.burstErrorRate ?? 0),
      ),
  ];
}

/// "Answered normally again 2 s after the burst."
String recoverySentence(QuickResult q) {
  final s = q.recoveryS;
  if (q.restarted) {
    return 'It did not recover after the burst and had to be restarted.';
  }
  if (s == null) return '';
  return s <= 0
      ? 'It answered normally again right after the burst.'
      : 'It answered normally again ${secondsText(s)} after the burst.';
}

/// One column per phase: a bar for what it answered, a dashed outline for
/// what was asked, the 99-in-100 reply time and the outcome under it.
/// Holds are green when they stayed within the limits, red when not.
class PhaseChart extends StatelessWidget {
  final List<PhaseBar> bars;
  final double height;

  /// The top of the scale, so charts side by side share it.
  final double? top;

  const PhaseChart({
    super.key,
    required this.bars,
    this.height = 170,
    this.top,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    if (bars.isEmpty) {
      return Text('No phases were recorded for this test.', style: t.small);
    }
    final max =
        top ??
        bars.fold<double>(
          1,
          (m, b) => math.max(m, math.max(b.achieved, b.asked ?? 0)),
        );
    Color fill(PhaseBar b) => switch (b.pass) {
      true => p.accent,
      false => p.danger,
      null => p.isDark ? const Color(0xFF6B7380) : const Color(0xFF8C95A3),
    };
    return Semantics(
      container: true,
      label: [
        for (final b in bars)
          '${b.label}: ${whole(b.achieved)} a second'
              '${b.asked == null ? '' : ' of ${whole(b.asked!)} asked'}, '
              '99 in 100 within ${msText(b.p99Ms)}, ${b.outcome}',
      ].join('. '),
      child: ExcludeSemantics(
        child: LayoutBuilder(
          builder: (context, c) {
            final narrow = c.maxWidth / bars.length < 110;
            // Top-aligned: the bar areas share one height, so the bases
            // line up even when a label below wraps to more lines.
            return Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                for (final (i, b) in bars.indexed) ...[
                  if (i > 0) SizedBox(width: narrow ? 6 : 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        SizedBox(
                          height: height + 22,
                          child: LayoutBuilder(
                            builder: (context, cc) {
                              final barH = height * b.achieved / max;
                              // Past the top of a shared scale, the
                              // dashed outline stops at the top.
                              final askH = b.asked == null
                                  ? 0.0
                                  : math.min(height, height * b.asked! / max);
                              final w = cc.maxWidth * (narrow ? 0.9 : 0.7);
                              return Stack(
                                alignment: Alignment.bottomCenter,
                                children: [
                                  Positioned(
                                    bottom: 0,
                                    width: w,
                                    height: math.max(2, barH),
                                    child: DecoratedBox(
                                      decoration: BoxDecoration(
                                        color: fill(b),
                                        borderRadius:
                                            const BorderRadius.vertical(
                                              top: Radius.circular(5),
                                            ),
                                      ),
                                    ),
                                  ),
                                  if (b.asked != null && askH > barH + 1)
                                    Positioned(
                                      bottom: 0,
                                      width: w,
                                      height: askH,
                                      child: CustomPaint(
                                        painter: _Dashed(p.muted),
                                      ),
                                    ),
                                  Positioned(
                                    // Over its own bar; above the dashed line
                                    // when that sits too close to fit under.
                                    bottom: askH > barH && askH - barH < 20
                                        ? askH + 3
                                        : barH + 3,
                                    child: Text(
                                      whole(b.achieved),
                                      style: t.num(13.5),
                                    ),
                                  ),
                                ],
                              );
                            },
                          ),
                        ),
                        Container(height: 1, color: p.line),
                        const SizedBox(height: 6),
                        Text(
                          b.label,
                          textAlign: TextAlign.center,
                          style: t.body.copyWith(
                            fontSize: narrow ? 13 : 14.5,
                            fontWeight: FontWeight.w700,
                            height: 1.2,
                          ),
                        ),
                        Text(
                          '99% in ${msText(b.p99Ms)}',
                          textAlign: TextAlign.center,
                          style: t.small.copyWith(fontSize: 13, height: 1.3),
                        ),
                        Text(
                          b.outcome,
                          textAlign: TextAlign.center,
                          style: t.small.copyWith(
                            fontSize: 13,
                            height: 1.3,
                            color: b.pass == false ? p.danger : p.muted,
                            fontWeight: b.pass == null
                                ? FontWeight.w400
                                : FontWeight.w700,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ],
            );
          },
        ),
      ),
    );
  }
}

/// Where each phase after the warm-up starts on the time axis, with a short
/// name: "Peak", "Hold", "Burst". The warm-up starts the axis, so it needs
/// no line (and its label would sit on the next one on a phone).
List<(double, String)> phaseMarks(ScenarioResult r) => [
  for (final p in r.phases)
    if (p.name != 'warmup')
      (
        p.startS,
        switch (p.name) {
          'probe' => 'Peak',
          'burst' => 'Burst',
          _ => 'Hold',
        },
      ),
];

/// A dashed outline, open at the bottom: what was asked for.
class _Dashed extends CustomPainter {
  final Color color;

  _Dashed(this.color);

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..strokeWidth = 1.5
      ..style = PaintingStyle.stroke;
    void dash(Offset a, Offset b) {
      final len = (b - a).distance;
      final dir = (b - a) / len;
      for (var d = 0.0; d < len; d += 8) {
        canvas.drawLine(a + dir * d, a + dir * math.min(d + 4, len), paint);
      }
    }

    dash(Offset(0, size.height), Offset.zero);
    dash(Offset.zero, Offset(size.width, 0));
    dash(Offset(size.width, 0), Offset(size.width, size.height));
  }

  @override
  bool shouldRepaint(_Dashed old) => old.color != color;
}
