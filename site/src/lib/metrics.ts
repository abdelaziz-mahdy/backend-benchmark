// What can be ranked, charted and compared, from the parsed data. Ported
// from benchmark-app/lib/models/metrics.dart and the non-text parts of
// plain.dart and ranking.dart. No wording here: see copy.ts.

import type { BackendResult, Feature, QuickResult, RunSummary, ScenarioResult } from './types';

// ------------------------------------------------------------------ runs

export const isLegacy = (run: RunSummary) => run.methodology === 'v1';

/** Quick mode (v4-quick and later): one probe, holds and a burst per test. */
export const isQuick = (run: RunSummary) => run.methodology.endsWith('-quick');

/** Quick mode v5 and later: two peak tries, a search and a confirm. */
export function searchesLimit(run: RunSummary): boolean {
  if (!isQuick(run)) return false;
  const v = Number(/^v(\d+)/.exec(run.methodology)?.[1]);
  return Number.isFinite(v) && v >= 5;
}

/** Display order: the closest to everyday use first. */
export const TEST_ORDER = ['db_mixed', 'app_mix', 'db_read', 'db_write', 'no_db', 'db_test', 'no_db_test'];

/** [ids] in display order; unknown ones after, by name. */
export function orderTests(ids: Iterable<string>): string[] {
  const all = new Set(ids);
  return [...TEST_ORDER.filter((t) => all.has(t)), ...[...all].filter((t) => !TEST_ORDER.includes(t)).sort()];
}

/** The tests of [run] in display order. */
export const testsOf = (run: RunSummary) => orderTests(run.backends.flatMap((b) => Object.keys(b.scenarios)));

/** [test] if [tests] has it, else its closest match across methods (v1's
 * db_test is today's db_mixed), else the first; null when [tests] is empty. */
export function closestTest(test: string | null, tests: string[]): string | null {
  if (test && tests.includes(test)) return test;
  const near: Record<string, string> = {
    db_test: 'db_mixed',
    no_db_test: 'no_db',
    db_mixed: 'db_test',
    db_read: 'db_test',
    db_write: 'db_test',
    no_db: 'no_db_test',
  };
  const n = test ? near[test] : undefined;
  if (n && tests.includes(n)) return n;
  return tests[0] ?? null;
}

/** Cores each app was given: from the cpuset ("0-1" is two), else the v1
 * "app_cpus", else 2. */
export function appCoreCount(run: RunSummary): number {
  const cpusets = run.params.cpusets;
  if (cpusets && typeof cpusets === 'object' && typeof (cpusets as Record<string, unknown>).app === 'string') {
    const m = /^(\d+)-(\d+)$/.exec((cpusets as Record<string, string>).app);
    return m ? Number(m[2]) - Number(m[1]) + 1 : 2;
  }
  const cpus = run.params.app_cpus;
  if (typeof cpus === 'number') return Math.max(1, Math.round(cpus));
  return 2;
}

/** A number from the run's settings, or null. */
export function param(run: RunSummary, key: string): number | null {
  const v = run.params[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** The limits a step or hold must meet (params.slo). */
export function sloOf(run: RunSummary): { p99Ms: number; errorRate: number; servedRatio: number } {
  const s = run.params.slo as Record<string, unknown> | undefined;
  const n = (k: string, d: number) => (s && typeof s[k] === 'number' ? (s[k] as number) : d);
  return { p99Ms: n('p99_ms', 100), errorRate: n('error_rate', 0.01), servedRatio: n('achieved_ratio', 0.95) };
}

// --------------------------------------------------------------- numbers

const stat = (r: ScenarioResult, k: string) => r.stats[k]?.median ?? null;

/** Successful replies a second during the burst: what got through, less
 * the share that failed. */
export function burstOkRps(q: QuickResult | null): number | null {
  if (!q || q.burstAchievedRps === null) return null;
  return q.burstAchievedRps * (1 - (q.burstErrorRate ?? 0));
}

/** The run's main number: the sustained rate, or the v1 average. */
export function headlineValue(r: ScenarioResult): number | null {
  return stat(r, 'sustainable_rps') ?? stat(r, 'avg_rps');
}

/** Whether [run] ranks by the sustained rate (else the v1 average). */
export function hasSustained(run: RunSummary): boolean {
  return run.backends.some((b) => Object.values(b.scenarios).some((r) => stat(r, 'sustainable_rps') !== null));
}

export type Unit = 'rps' | 'ms' | 'percent' | 'cpu' | 'mb' | 'ratio' | 'bytes' | 'seconds';

export interface Metric {
  id: string;
  unit: Unit;
  higherIsBetter: boolean;
  value: (r: ScenarioResult) => number | null;
}

const throughput = (r: ScenarioResult) => stat(r, 'sustainable_rps') ?? stat(r, 'avg_rps');

const m = (id: string, unit: Unit, higherIsBetter: boolean, value?: Metric['value']): Metric => ({
  id,
  unit,
  higherIsBetter,
  value: value ?? ((r) => stat(r, id)),
});

/** Every number the "All numbers" table can show, in its order. */
export const METRICS: Metric[] = [
  m('sustainable_rps', 'rps', true),
  m('peak_rps', 'rps', true),
  m('burst_achieved_rps', 'rps', true, (r) => burstOkRps(r.quick)),
  m('burst_error_rate', 'percent', false, (r) => r.quick?.burstErrorRate ?? null),
  m('burst_p99_ms', 'ms', false, (r) => r.quick?.burstP99Ms ?? null),
  m('recovery_s', 'seconds', false, (r) => r.quick?.recoveryS ?? null),
  m('avg_rps', 'rps', true),
  m('p50_ms', 'ms', false),
  m('p90_ms', 'ms', false),
  m('p99_ms', 'ms', false),
  m('p999_ms', 'ms', false),
  m('error_rate', 'percent', false),
  m('app_cpu', 'cpu', false),
  m('app_mem_mb', 'mb', false),
  m('db_cpu', 'cpu', false),
  m('rps_per_core', 'ratio', true, (r) => {
    const t = throughput(r);
    const c = stat(r, 'app_cpu');
    return t === null || c === null || c <= 0 ? null : t / (c / 100);
  }),
  m('rps_per_100mb', 'ratio', true, (r) => {
    const t = throughput(r);
    const mb = stat(r, 'app_mem_mb');
    return t === null || mb === null || mb <= 0 ? null : t / (mb / 100);
  }),
  m('bytes_in', 'bytes', false),
  m('bytes_out', 'bytes', false),
];

export const metricById = (id: string) => METRICS.find((x) => x.id === id)!;

// --------------------------------------------------------------- ranking

/** The measures the ranking sorts by. */
export type Measure = 'load' | 'peak' | 'burst' | 'recovery';
export const RANK_MEASURES: Measure[] = ['load', 'peak', 'burst', 'recovery'];

export const higherIsBetter = (m: Measure) => m !== 'recovery';

export function measureValue(m: Measure, r: ScenarioResult | undefined): number | null {
  if (!r) return null;
  switch (m) {
    case 'load':
      return headlineValue(r);
    case 'peak':
      return stat(r, 'peak_rps');
    case 'burst':
      return burstOkRps(r.quick);
    case 'recovery':
      return r.quick?.recoveryS ?? null;
  }
}

/** The ranking measures [run] has numbers for. */
export function rankMeasures(run: RunSummary): Measure[] {
  return RANK_MEASURES.filter(
    (m) => m === 'load' || run.backends.some((b) => Object.values(b.scenarios).some((r) => measureValue(m, r) !== null)),
  );
}

export interface RankRow {
  backend: BackendResult;
  /** Null when the backend was not tested in this test. */
  result: ScenarioResult | null;
  /** 1-based place among the tested; null when not tested. */
  rank: number | null;
}

/** Every backend of [run] in [test]: the tested best first by [by] (ties:
 * the higher sustained rate, then the name), then the untested by name. */
export function rankRows(run: RunSummary, test: string, by: Measure = 'load'): RankRow[] {
  const tested = run.backends.filter((b) => b.scenarios[test]);
  const untested = run.backends.filter((b) => !b.scenarios[test]).sort((a, b) => cmpName(a.name, b.name));
  const sorted = [...tested].sort((a, b) => {
    const x = measureValue(by, a.scenarios[test]);
    const y = measureValue(by, b.scenarios[test]);
    if (x === null || y === null) {
      if (x !== null) return -1;
      if (y !== null) return 1;
      return cmpName(a.name, b.name);
    }
    const c = higherIsBetter(by) ? y - x : x - y;
    if (c !== 0) return c;
    const s = (headlineValue(b.scenarios[test]) ?? 0) - (headlineValue(a.scenarios[test]) ?? 0);
    return s !== 0 ? s : cmpName(a.name, b.name);
  });
  return [
    ...sorted.map((b, i) => ({ backend: b, result: b.scenarios[test], rank: i + 1 })),
    ...untested.map((b) => ({ backend: b, result: null, rank: null })),
  ];
}

/** Name order as Dart's String.compareTo: by code unit, not locale. */
export function cmpName(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The most the load tool sent in [run], from the results it capped; null
 * when it never was the limit. */
export function toolLimit(run: RunSummary): number | null {
  let top: number | null = null;
  for (const b of run.backends) {
    for (const r of Object.values(b.scenarios)) {
      if (!r.loadgenBound) continue;
      const v = headlineValue(r);
      if (v !== null && (top === null || v > top)) top = v;
    }
  }
  return top;
}

/** Features that, when used, add work to every measured request beyond
 * routing and JSON. */
export const REQUEST_EXTRAS = [
  'validation',
  'orm',
  'dependency_injection',
  'authentication',
  'permissions',
  'sessions',
  'caching',
];

/** Whether feature [f] runs on the requests of [test] (undefined: of every
 * test). A scoped feature (the Everyday use test's login check) runs only in the
 * tests it names. */
export function runsIn(f: Feature | undefined, test?: string): boolean {
  if (f?.status !== 'used') return false;
  if (!f.scope?.length) return true;
  return test !== undefined && f.scope.includes(test);
}

export function requestExtras(b: BackendResult, test?: string): string[] {
  return REQUEST_EXTRAS.filter((k) => runsIn(b.features[k], test));
}

/** Languages of [run] with how many backends each, by label. */
export function languagesOf(run: RunSummary): [string, number][] {
  const counts = new Map<string, number>();
  for (const b of run.backends) counts.set(b.language, (counts.get(b.language) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => cmpName(a[0], b[0]));
}

/** [run]'s backends grouped under their language, each group by name. */
export function byLanguage(backends: BackendResult[]): [string, BackendResult[]][] {
  const groups = new Map<string, BackendResult[]>();
  for (const b of [...backends].sort((x, y) => cmpName(x.name, y.name))) {
    const g = groups.get(b.language) ?? [];
    g.push(b);
    groups.set(b.language, g);
  }
  return [...groups.entries()].sort((a, b) => cmpName(a[0], b[0]));
}

/** Text the finder searches: name, language, framework, runtime, key, variant. */
export function searchText(b: BackendResult): string {
  return [b.name, b.language, b.framework, b.runtime, b.key, b.variant].filter(Boolean).join(' ').toLowerCase();
}

/** Every word of [query] is in [hay]. */
export function matches(hay: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return q.split(/\s+/).every((w) => hay.includes(w));
}
