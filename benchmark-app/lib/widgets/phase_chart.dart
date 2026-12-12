import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../models/plain.dart';
import '../models/results.dart';
import '../models/slo.dart';
import '../utils/theme_constants.dart';
import 'calm.dart';

/// What a phase is for, so the legend can name only the kinds shown.
enum PhaseKind {
  /// The most it answered with requests sent as fast as it replied.
  peak,

  /// v4: steady load at a share of the peak (80%, 65%, 50%).
  hold,

  /// v5: one fixed-rate step of the search for the limit.
  tryStep,

  /// v5: the best search rate held again; the result.
  confirm,

  /// Twice the peak for a few seconds.
  burst,
}

/// What happened in one phase of a quick run, ready to draw.
class PhaseBar {
  final PhaseKind kind;

  /// "Peak", "Hold 80%", "Try 3", "Confirm", "Burst 2×".
  final String label;
  final double achieved;

  /// What was asked for (fixed-rate phases); null for the peak, which
  /// sent as fast as replies came back.
  final double? asked;
  final double p99Ms;

  /// Phases with limits (holds, tries, confirm): true when it stayed
  /// within them. Null for the peak and the burst.
  final bool? pass;

  /// One or two words under the bar: "held 60 s", "too slow".
  final String outcome;

  /// Seconds into the test, for marking the time axis.
  final double? startS;

  const PhaseBar({
    required this.kind,
    required this.label,
    required this.achieved,
    required this.asked,
    required this.p99Ms,
    required this.pass,
    required this.outcome,
    this.startS,
  });
}

/// The phases of [r] in time order. v4: the peak, each hold, the burst.
/// v5: the peak (the better of its two tries), each search try, the
/// confirm, the burst (and a confirm after it when there is one). Built
/// from the recorded phases, or from the quick summary and holds when a
/// v4 run predates them. Empty for runs that are not quick.
List<PhaseBar> phaseBars(RunSummary run, ScenarioResult r) {
  final q = r.quick;
  if (q == null) return const [];
  final limits = Slo.of(run.params);
  final peak = q.peakRps ?? 0;
  final holdS = run.params['sustain_seconds'];
  final fallbackS = run.params['fallback_seconds'];
  final confirmS = run.params['confirm_seconds'];
  final burstFactor = run.params['burst_factor'] is num
      ? (run.params['burst_factor'] as num).toDouble()
      : 2.0;
  String share(double target) {
    if (peak <= 0) return 'Hold';
    final pct = (target / peak * 100 / 5).round() * 5;
    return 'Hold $pct%';
  }

  String outcome(Phase p, num? seconds) => p.pass
      ? (seconds == null ? 'held' : 'held ${whole(seconds)} s')
      : limits.shortReason(p.achievedRps, p.targetRps, p.p99Ms, p.errorRate);

  PhaseBar fixed(PhaseKind kind, String label, Phase p, num? seconds) =>
      PhaseBar(
        kind: kind,
        label: label,
        achieved: p.achievedRps,
        asked: p.targetRps,
        p99Ms: p.p99Ms,
        pass: p.pass,
        outcome: outcome(p, seconds),
        startS: p.startS,
      );

  final burstLabel =
      'Burst ${burstFactor == burstFactor.roundToDouble() ? burstFactor.round() : burstFactor}×';
  String burstOutcome(double errors) =>
      errors >= 0.005 ? '${(errors * 100).round()}% failed' : 'none failed';
  PhaseBar burst(Phase p) => PhaseBar(
    kind: PhaseKind.burst,
    label: burstLabel,
    achieved: p.achievedRps,
    asked: p.targetRps,
    p99Ms: p.p99Ms,
    pass: null,
    outcome: burstOutcome(p.errorRate),
    startS: p.startS,
  );
  PhaseBar peakBar(Phase p) => PhaseBar(
    kind: PhaseKind.peak,
    label: 'Peak',
    achieved: p.achievedRps,
    asked: null,
    p99Ms: p.p99Ms,
    pass: null,
    outcome: 'the most it answered',
    startS: p.startS,
  );

  if (r.phases.isNotEmpty) {
    // v5 tries the peak twice (64 and 256 in flight): one bar, the better.
    final probes = [
      for (final p in r.phases)
        if (p.isProbe) p,
    ];
    final best = probes.isEmpty
        ? null
        : probes.reduce((a, b) => b.achievedRps > a.achievedRps ? b : a);
    var tries = 0;
    var confirms = 0;
    return [
      for (final p in r.phases)
        if (p.isProbe)
          if (identical(p, best)) peakBar(p) else ...[]
        else if (p.isHold)
          fixed(
            PhaseKind.hold,
            share(p.targetRps),
            p,
            p.name == 'sustained' ? holdS as num? : fallbackS as num?,
          )
        else if (p.name == 'search')
          fixed(PhaseKind.tryStep, 'Try ${++tries}', p, null)
        else if (p.name == 'confirm')
          fixed(
            PhaseKind.confirm,
            ++confirms == 1 ? 'Confirm' : 'Confirm again',
            p,
            confirmS as num?,
          )
        else if (p.name == 'burst')
          burst(p),
    ];
  }
  // Older quick results: the holds are the recorded steps, busiest first.
  final holds = [...r.steps]
    ..sort((a, b) => b.targetRps.compareTo(a.targetRps));
  return [
    if (q.peakRps != null)
      PhaseBar(
        kind: PhaseKind.peak,
        label: 'Peak',
        achieved: q.peakRps!,
        asked: null,
        p99Ms: q.probeP99Ms ?? 0,
        pass: null,
        outcome: 'the most it answered',
      ),
    for (final s in holds)
      fixed(
        PhaseKind.hold,
        share(s.targetRps),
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
    if (q.burstRps != null && q.burstOkRps != null)
      PhaseBar(
        kind: PhaseKind.burst,
        label: burstLabel,
        achieved: q.burstOkRps!,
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

/// Keeps "9.7 ms" or "99% in" together on one line.
String _keep(String s) => s.replaceAll(' ', ' ');

/// The colour of a bar: green within the limits, red not, grey when no
/// limit applies (the peak, the burst).
Color phaseFill(Palette p, bool? pass) => switch (pass) {
  true => p.accent,
  false => p.danger,
  null => p.isDark ? const Color(0xFF6B7380) : const Color(0xFF8C95A3),
};

/// One column per phase: a bar for what it answered, a dashed outline for
/// what was asked, the 99-in-100 reply time and the outcome under it.
/// The scale follows what was answered, so the bars use the room; a burst
/// asked for more runs to the top as a dashed line. Where the columns get
/// narrow (phones), the search tries share one column of thin bars.
class PhaseChart extends StatelessWidget {
  final List<PhaseBar> bars;
  final double height;

  /// The top of the scale, so charts side by side share it.
  final double? top;

  const PhaseChart({
    super.key,
    required this.bars,
    this.height = 150,
    this.top,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    if (bars.isEmpty) {
      return Text('No phases were recorded for this test.', style: t.small);
    }
    final max = top ?? bars.fold<double>(1, (m, b) => math.max(m, b.achieved));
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
            final tries = bars.where((b) => b.kind == PhaseKind.tryStep);
            final collapse = tries.length > 1 && c.maxWidth / bars.length < 100;
            final columns = <Widget>[];
            var searchShown = false;
            final count = collapse
                ? bars.length - tries.length + 1
                : bars.length;
            final narrow = c.maxWidth / count < 110;
            for (final b in bars) {
              if (collapse && b.kind == PhaseKind.tryStep) {
                if (searchShown) continue;
                searchShown = true;
                columns.add(
                  _SearchColumn(
                    tries: tries.toList(),
                    height: height,
                    max: max,
                    narrow: narrow,
                  ),
                );
                continue;
              }
              columns.add(
                _Column(bar: b, height: height, max: max, narrow: narrow),
              );
            }
            // Top-aligned: the bar areas share one height, so the bases
            // line up even when a label below wraps to more lines.
            return Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                for (final (i, col) in columns.indexed) ...[
                  if (i > 0) SizedBox(width: narrow ? 6 : 14),
                  Expanded(child: col),
                ],
              ],
            );
          },
        ),
      ),
    );
  }
}

class _Column extends StatelessWidget {
  final PhaseBar bar;
  final double height;
  final double max;
  final bool narrow;

  const _Column({
    required this.bar,
    required this.height,
    required this.max,
    required this.narrow,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    final b = bar;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SizedBox(
          height: height + 22,
          child: LayoutBuilder(
            builder: (context, cc) {
              final barH = math.min(height, height * b.achieved / max);
              // Past the top of the scale, the dashed outline stops at the
              // top.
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
                        color: phaseFill(p, b.pass),
                        borderRadius: const BorderRadius.vertical(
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
                      child: CustomPaint(painter: _Dashed(p.muted)),
                    ),
                  Positioned(
                    // Over its own bar; above the dashed line when that sits
                    // too close to fit under.
                    bottom: askH > barH && askH - barH < 20
                        ? askH + 3
                        : barH + 3,
                    child: Text(whole(b.achieved), style: t.num(13.5)),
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
          '${_keep('99% in')} ${_keep(msText(b.p99Ms))}',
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
            fontWeight: b.pass == null ? FontWeight.w400 : FontWeight.w700,
          ),
        ),
      ],
    );
  }
}

/// The search on a phone: one column, a thin bar per try in time order.
class _SearchColumn extends StatelessWidget {
  final List<PhaseBar> tries;
  final double height;
  final double max;
  final bool narrow;

  const _SearchColumn({
    required this.tries,
    required this.height,
    required this.max,
    required this.narrow,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    final held = tries.where((b) => b.pass == true).length;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SizedBox(
          height: height + 22,
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              for (final (i, b) in tries.indexed) ...[
                if (i > 0) const SizedBox(width: 2),
                Expanded(
                  child: Container(
                    height: math.max(
                      2,
                      math.min(height, height * b.achieved / max),
                    ),
                    decoration: BoxDecoration(
                      color: phaseFill(p, b.pass),
                      borderRadius: const BorderRadius.vertical(
                        top: Radius.circular(3),
                      ),
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
        Container(height: 1, color: p.line),
        const SizedBox(height: 6),
        Text(
          'Search',
          textAlign: TextAlign.center,
          style: t.body.copyWith(
            fontSize: narrow ? 13 : 14.5,
            fontWeight: FontWeight.w700,
            height: 1.2,
          ),
        ),
        Text(
          _keep('${tries.length} tries'),
          textAlign: TextAlign.center,
          style: t.small.copyWith(fontSize: 13, height: 1.3),
        ),
        Text(
          '$held held',
          textAlign: TextAlign.center,
          style: t.small.copyWith(
            fontSize: 13,
            height: 1.3,
            fontWeight: FontWeight.w700,
          ),
        ),
      ],
    );
  }
}

/// The key to a phase chart, inline: one plain line for each kind of phase
/// shown, then what the colours and the dashed outline mean.
class PhaseLegend extends StatelessWidget {
  final List<PhaseBar> bars;
  final RunSummary run;

  const PhaseLegend({super.key, required this.bars, required this.run});

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    final kinds = {for (final b in bars) b.kind};
    String n(String key, String fallback) {
      final v = run.params[key];
      if (v is num) return whole(v);
      return fallback;
    }

    final workers = run.params['probe_workers'];
    final inFlight = workers is List && workers.isNotEmpty
        ? joinAnd([for (final w in workers) '$w'])
        : '256';
    final burst = run.params['burst_factor'] is num
        ? whole(run.params['burst_factor'] as num)
        : '2';
    final lines = <(String, String)>[
      if (kinds.contains(PhaseKind.peak))
        (
          'Peak',
          run.searchesLimit
              ? 'the most it answered with $inFlight requests at once, '
                    'the better of the two tries.'
              : 'the most it answered with $inFlight requests at once.',
        ),
      if (kinds.contains(PhaseKind.hold))
        (
          'Hold',
          'a steady rate, a share of the peak, for '
              '${n('sustain_seconds', '60')} s, then lower ones for '
              '${n('fallback_seconds', '30')} s; the highest that held is '
              'the result.',
        ),
      if (kinds.contains(PhaseKind.tryStep))
        (
          'Search',
          'steps of ${n('search_step_seconds', '15')} s at one rate each '
              '(Try 1, Try 2…), searching for the highest it can hold.',
        ),
      if (kinds.contains(PhaseKind.confirm))
        (
          'Confirm',
          'the best rate found, held for ${n('confirm_seconds', '30')} s; '
              'this is the result.',
        ),
      if (kinds.contains(PhaseKind.burst))
        (
          'Burst',
          '$burst× the peak for ${n('burst_seconds', '10')} s, to see what '
              'gets through.',
        ),
    ];
    final small = t.small.copyWith(fontSize: 13.5, height: 1.4);
    Widget swatch(Color c, String label, {bool dashed = false}) => Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        SizedBox(
          width: 14,
          height: 14,
          child: dashed
              ? CustomPaint(painter: _Dashed(p.muted, closed: true))
              : DecoratedBox(
                  decoration: BoxDecoration(
                    color: c,
                    borderRadius: BorderRadius.circular(3),
                  ),
                ),
        ),
        const SizedBox(width: 6),
        Text(label, style: small),
      ],
    );
    final hasLimits =
        kinds.contains(PhaseKind.hold) ||
        kinds.contains(PhaseKind.tryStep) ||
        kinds.contains(PhaseKind.confirm);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        for (final (name, what) in lines)
          Padding(
            padding: const EdgeInsets.only(bottom: 2),
            child: Text.rich(
              TextSpan(
                children: [
                  TextSpan(
                    text: '$name: ',
                    style: small.copyWith(
                      color: p.text,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  TextSpan(text: what),
                ],
              ),
              style: small,
            ),
          ),
        const SizedBox(height: 6),
        Wrap(
          spacing: 16,
          runSpacing: 6,
          children: [
            if (hasLimits) ...[
              swatch(phaseFill(p, true), 'within the limits'),
              swatch(phaseFill(p, false), 'not within them'),
            ],
            swatch(phaseFill(p, null), 'no limit applies'),
            swatch(p.muted, 'what we sent', dashed: true),
          ],
        ),
        const SizedBox(height: 4),
        Text(
          'Under each bar: 99 of every 100 replies came back within that '
          'time.',
          style: small,
        ),
      ],
    );
  }
}

/// Where each phase after the warm-up starts on the time axis, with a short
/// name: "Peak", "Hold", "Search", "Confirm", "Burst". The warm-up starts
/// the axis, so it needs no line (and its label would sit on the next one
/// on a phone). Back-to-back phases of one kind (v5's two peak tries, its
/// search steps) get one line.
List<(double, String)> phaseMarks(ScenarioResult r) {
  final out = <(double, String)>[];
  for (final p in r.phases) {
    if (p.name == 'warmup') continue;
    final name = p.isProbe
        ? 'Peak'
        : switch (p.name) {
            'search' => 'Search',
            'confirm' => 'Confirm',
            'burst' => 'Burst',
            _ => 'Hold',
          };
    // v4 holds each get a line; v5's tries and peak tries share one.
    if (out.isNotEmpty && out.last.$2 == name && name != 'Hold') continue;
    out.add((p.startS, name));
  }
  return out;
}

/// A dashed outline, open at the bottom unless [closed]: what was asked
/// for.
class _Dashed extends CustomPainter {
  final Color color;
  final bool closed;

  _Dashed(this.color, {this.closed = false});

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..strokeWidth = 1.5
      ..style = PaintingStyle.stroke;
    void dash(Offset a, Offset b) {
      final len = (b - a).distance;
      final dir = (b - a) / len;
      final step = closed ? 4.0 : 8.0;
      for (var d = 0.0; d < len; d += step) {
        canvas.drawLine(
          a + dir * d,
          a + dir * math.min(d + step / 2, len),
          paint,
        );
      }
    }

    dash(Offset(0, size.height), Offset.zero);
    dash(Offset.zero, Offset(size.width, 0));
    dash(Offset(size.width, 0), Offset(size.width, size.height));
    if (closed) dash(Offset(size.width, size.height), Offset(0, size.height));
  }

  @override
  bool shouldRepaint(_Dashed old) => old.color != color || old.closed != closed;
}
