import 'plain.dart';
import 'results.dart';

/// The limits a load step or a hold must meet (run params "slo").
class Slo {
  final double p99Ms;
  final double errorRate;
  final double servedRatio;

  const Slo({this.p99Ms = 100, this.errorRate = 0.01, this.servedRatio = 0.95});

  factory Slo.of(Map<String, dynamic> params) {
    final m = params['slo'];
    double? n(Object? v) => v is num ? v.toDouble() : null;
    if (m is! Map) return const Slo();
    return Slo(
      p99Ms: n(m['p99_ms']) ?? 100,
      errorRate: n(m['error_rate']) ?? 0.01,
      servedRatio: n(m['achieved_ratio']) ?? 0.95,
    );
  }

  /// Why [s] failed, from its recorded numbers, in plain words: "slow
  /// reply 412 ms", "3.1% errors", "answered 88%", "our testing tool's
  /// limit"; "" when it passed.
  String reason(LoadStep s, {bool resultCapped = false}) {
    if (s.pass) return '';
    final parts = [
      if (s.p99 >= p99Ms) '99 in 100 within ${msText(s.p99)}',
      if (s.errorRate >= errorRate)
        '${(s.errorRate * 100).toStringAsFixed(1)}% errors',
      // Rounded down, so 94.7% never reads as the 95% that passes.
      if (s.targetRps > 0 && s.achievedRps / s.targetRps < servedRatio)
        'answered ${(s.achievedRps / s.targetRps * 100).floor()}%',
    ];
    if (toolLimited(s, resultCapped: resultCapped)) {
      return "our testing tool's limit";
    }
    return parts.isEmpty ? 'failed a limit' : parts.join(', ');
  }

  /// Why a quick-mode hold failed, in two words: "too slow", "too many
  /// failed", "fell behind".
  String shortReason(double achieved, double asked, double p99, double errors) {
    if (p99 >= p99Ms) return 'too slow';
    if (errors >= errorRate) return 'too many failed';
    if (asked > 0 && achieved < asked * servedRatio) return 'fell behind';
    return 'missed a limit';
  }

  /// The testing tool, not the app, was the limit: flagged so, or the
  /// step only fell short of answering enough while the framework's result
  /// hit the tool's limit (fast replies, few errors: the tool could not
  /// send the rate steadily).
  bool toolLimited(LoadStep s, {bool resultCapped = false}) =>
      s.k6Bound ||
      (resultCapped && !s.pass && s.p99 < p99Ms && s.errorRate < errorRate);
}
