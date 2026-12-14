// Loading and parsing the site data (site/public/data, written by
// bench/report/report.py write_site_data). The same functions run at build
// time (fsSource, src/lib/data-fs.ts) and in the browser (fetchSource), so
// an older run opened with ?run= is drawn from the same types.

import { href } from './href';
import type {
  BackendDetail,
  BackendKind,
  BackendResult,
  Feature,
  FeatureStatus,
  HistoryHeadlines,
  Implementation,
  LoadStep,
  Machine,
  OverallScore,
  Phase,
  QuickResult,
  RunIndexEntry,
  RunKind,
  RunSummary,
  ScenarioResult,
  Stat,
  TimeSeries,
} from './types';

/** Reads one JSON file of the data folder, by its path inside it. */
export interface DataSource {
  read(path: string): Promise<unknown>;
}

/** The browser's source: the data folder next to the pages. Each file is
 * fetched once; a failed fetch is forgotten, so Try again fetches again. */
export function fetchSource(base = href('data/')): DataSource {
  const cache = new Map<string, Promise<unknown>>();
  return {
    read(path) {
      const hit = cache.get(path);
      if (hit) return hit;
      const p = fetch(base + path).then((r) => {
        if (!r.ok) throw new Error(`${path}: ${r.status}`);
        return r.json() as Promise<unknown>;
      });
      cache.set(path, p);
      p.catch(() => cache.delete(path));
      return p;
    },
  };
}

let browserSource: DataSource | null = null;

function defaultSource(): DataSource {
  browserSource ??= fetchSource();
  return browserSource;
}

// ------------------------------------------------------------- loaders

export async function loadIndex(source: DataSource = defaultSource()): Promise<RunIndexEntry[]> {
  return parseIndex(await source.read('index.json'));
}

export async function loadSummary(runId: string, source: DataSource = defaultSource()): Promise<RunSummary> {
  return parseSummary(await source.read(`${safeName(runId)}/summary.json`));
}

export async function loadBackend(
  runId: string,
  key: string,
  source: DataSource = defaultSource(),
): Promise<BackendDetail> {
  return parseDetail(await source.read(`${safeName(runId)}/${safeName(key)}.json`));
}

export async function loadHistory(source: DataSource = defaultSource()): Promise<HistoryHeadlines> {
  const raw = await source.read('history.json');
  return (isMap(raw) ? raw : {}) as HistoryHeadlines;
}

/** A run id or backend key as a file name: never a path. */
export function safeName(s: string): string {
  if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(s) || s.includes('..')) {
    throw new Error(`Not a run or framework name: ${s}`);
  }
  return s;
}

// ------------------------------------------------------------- parsing

type Json = Record<string, unknown>;

const isMap = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const strings = (v: unknown): string[] => list(v).filter((x): x is string => typeof x === 'string');
const stringMap = (v: unknown): Record<string, string> =>
  isMap(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string')) : {};

function kindOf(s: unknown): RunKind {
  return s === 'latest' ? 'latest' : s === 'legacy' ? 'legacy' : 'run';
}

function parseMachine(j: unknown): Machine {
  const m = isMap(j) ? j : {};
  return {
    slug: str(m.slug) ?? 'unknown',
    cpu: str(m.cpu) ?? 'unknown CPU',
    cores: Math.round(num(m.cores) ?? 0),
    ramGb: Math.round(num(m.ram_gb) ?? 0),
  };
}

export function parseIndex(j: unknown): RunIndexEntry[] {
  const runs = isMap(j) ? list(j.runs) : [];
  return runs.filter(isMap).map((e) => ({
    id: String(e.id),
    kind: kindOf(e.kind),
    date: str(e.date),
    machine: parseMachine(e.machine),
    methodology: str(e.methodology) ?? 'v2',
    dirty: e.dirty === true,
    contributor: str(e.contributor),
    backends: strings(e.backends),
    scenarios: strings(e.scenarios),
    runs: strings(e.runs),
    names: stringMap(e.names),
    versions: stringMap(e.versions),
    file: str(e.file) ?? `${e.id}/summary.json`,
  }));
}

function parseStat(j: unknown): Stat | null {
  if (!isMap(j)) return null;
  const median = num(j.median);
  if (median === null) return null;
  return { median, min: num(j.min) ?? median, max: num(j.max) ?? median };
}

export const STAT_KEYS = [
  'sustainable_rps',
  'peak_rps',
  'avg_rps',
  'p50_ms',
  'p90_ms',
  'p99_ms',
  'p999_ms',
  'error_rate',
  'app_cpu',
  'app_mem_mb',
  'db_cpu',
  'db_mem_mb',
  'bytes_in',
  'bytes_out',
] as const;

function parseQuick(j: unknown): QuickResult | null {
  if (!isMap(j)) return null;
  const n = (k: string) => num(j[k]);
  const round = (k: string) => {
    const v = n(k);
    return v === null ? null : Math.round(v);
  };
  return {
    peakRps: n('peak_rps'),
    probeP99Ms: n('probe_p99_ms'),
    sustainedRps: n('sustained_rps'),
    sustainedShare: n('sustained_share'),
    sustainedP99Ms: n('sustained_p99_ms'),
    burstRps: n('burst_rps'),
    burstAchievedRps: n('burst_achieved_rps'),
    burstErrorRate: n('burst_error_rate'),
    burstP99Ms: n('burst_p99_ms'),
    recoveryS: n('recovery_s'),
    restarted: j.restarted === true,
    loadgenBound: j.loadgen_bound === true,
    confirmed: typeof j.confirmed === 'boolean' ? j.confirmed : null,
    searchSteps: round('search_steps'),
    precisionShare: n('precision_share'),
    probeWorkers: round('probe_workers'),
    loadgenCeilingRps: n('loadgen_ceiling_rps'),
  };
}

function parsePhase(j: Json): Phase {
  return {
    name: str(j.phase) ?? '',
    workers: Math.round(num(j.workers) ?? 0),
    targetRps: num(j.target_rps) ?? 0,
    achievedRps: num(j.achieved_rps) ?? 0,
    errorRate: num(j.error_rate) ?? 0,
    p99Ms: num(j.p99_ms) ?? 0,
    startS: num(j.start_s) ?? 0,
    endS: num(j.end_s) ?? 0,
    pass: j.pass === true,
    k6Bound: j.k6_bound === true,
    recoveryS: num(j.recovery_s) ?? 0,
  };
}

function parseStep(j: Json): LoadStep {
  return {
    targetRps: num(j.target_rps) ?? 0,
    achievedRps: num(j.achieved_rps) ?? 0,
    errorRate: num(j.error_rate) ?? 0,
    p50: num(j.p50_ms) ?? 0,
    p90: num(j.p90_ms) ?? 0,
    p99: num(j.p99_ms) ?? 0,
    p999: num(j.p999_ms) ?? 0,
    appCpu: num(j.app_cpu),
    appMemMb: num(j.app_mem_mb),
    pass: j.pass === true,
    k6Bound: j.k6_bound === true,
    refine: j.refine === true,
  };
}

const EMPTY_SERIES: TimeSeries = { t: [], series: {} };

function parseTimeSeries(j: unknown): TimeSeries {
  if (!isMap(j)) return EMPTY_SERIES;
  const t = list(j.t).map((v) => num(v) ?? 0);
  const series: Record<string, (number | null)[]> = {};
  for (const [k, v] of Object.entries(j)) {
    if (k === 't' || !Array.isArray(v)) continue;
    series[k] = v.map(num);
  }
  return { t, series };
}

function parseScenario(j: Json): ScenarioResult {
  const stats: Record<string, Stat> = {};
  for (const k of STAT_KEYS) {
    const s = parseStat(j[k]);
    if (s) stats[k] = s;
  }
  return {
    reps: Math.round(num(j.reps) ?? 0),
    stats,
    spread: num(j.spread) ?? 0,
    unstable: j.unstable === true,
    loadgenBound: j.loadgen_bound === true,
    restarts: Math.round(num(j.restarts) ?? 0),
    fromRun: str(j.from_run),
    quick: parseQuick(j.quick),
    steps: list(j.steps).filter(isMap).map(parseStep),
    timeseries: parseTimeSeries(j.timeseries),
    phases: list(j.phases).filter(isMap).map(parsePhase),
  };
}

/** [v] when it is an https URL, else null: only safe links reach the page. */
export function httpsUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  try {
    return new URL(v).protocol === 'https:' ? v : null;
  } catch {
    return null;
  }
}

/** Display order of the features: what every request needs first. */
export const FEATURE_ORDER = [
  'routing',
  'serialization',
  'validation',
  'orm',
  'migrations',
  'dependency_injection',
  'authentication',
  'permissions',
  'sessions',
  'caching',
  'background_jobs',
  'realtime',
  'api_docs',
  'generated_client',
  'admin_ui',
] as const;

function featureStatus(s: unknown): FeatureStatus {
  return s === 'used' ? 'used' : s === 'built_in' ? 'built_in' : 'none';
}

function parseFeatures(j: unknown): Record<string, Feature> {
  if (!isMap(j)) return {};
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const out: Record<string, Feature> = {};
  for (const k of FEATURE_ORDER) {
    const f = j[k];
    if (!isMap(f)) continue;
    out[k] = { status: featureStatus(f.status), note: text(f.note), source: text(f.source) };
    const scope = Array.isArray(f.scope) ? f.scope.filter((x): x is string => typeof x === 'string') : [];
    if (scope.length) out[k].scope = scope;
  }
  return out;
}

function parseImplementation(j: unknown): Implementation | null {
  if (!isMap(j)) return null;
  const s = (k: string) => {
    const v = j[k];
    return typeof v === 'string' && v.trim() ? v.trim() : null;
  };
  const impl = { server: s('server'), concurrency: s('concurrency'), dbAccess: s('db_access'), pool: s('pool') };
  return Object.values(impl).every((v) => v === null) ? null : impl;
}

function parseOverall(j: unknown): OverallScore | null {
  if (!isMap(j)) return null;
  return { score: num(j.score), capped: j.capped === true, missing: strings(j.missing) };
}

function parseKind(s: unknown): BackendKind | null {
  return s === 'web_server' || s === 'framework' ? s : null;
}

function parseBackend(j: Json, withFeatures: boolean): BackendResult {
  const scenarios: Record<string, ScenarioResult> = {};
  if (isMap(j.scenarios)) {
    for (const [k, v] of Object.entries(j.scenarios)) if (isMap(v)) scenarios[k] = parseScenario(v);
  }
  const key = String(j.key);
  const baseName = str(j.name) ?? key;
  return {
    key,
    baseName,
    name: baseName,
    label: str(j.label),
    tags: [],
    language: str(j.language) ?? 'other',
    framework: str(j.framework),
    version: str(j.version),
    runtime: str(j.runtime),
    variant: str(j.variant),
    db: str(j.db),
    pgbouncer: j.pgbouncer === true,
    group: str(j.group),
    embeddedStore: j.embedded_store === true,
    appCores: typeof j.app_cores === 'number' ? j.app_cores : null,
    durability: str(j.durability),
    notes: str(j.notes),
    status: str(j.status) ?? 'unknown',
    history: j.history === true,
    path: str(j.path),
    apiStyle: str(j.api_style) ?? 'rest',
    kind: parseKind(j.kind),
    implementation: parseImplementation(j.implementation),
    implementationFrom: str(j.implementation_from),
    homepage: httpsUrl(j.homepage),
    // Old-method runs: the feature list comes from today's manifests and
    // says nothing about the apps tested then.
    features: withFeatures ? parseFeatures(j.features) : {},
    scenarios,
    overall: parseOverall(j.overall),
  };
}

/** "Postgres" / "Embedded": where a backend keeps its notes. */
export function databaseLabel(db: string | null): string | null {
  return db === 'postgres' ? 'Postgres' : db === 'pgrust' ? 'pgrust' : db === 'none' ? 'Embedded' : null;
}

/** Sets each backend's tags: its database when it is not Postgres or when
 * another of the same name uses a different one, then its variant label. */
export function tagged(backends: BackendResult[]): BackendResult[] {
  return backends.map((b) => {
    const db = databaseLabel(b.db);
    const tags: string[] = [];
    if (
      db !== null &&
      (db !== 'Postgres' ||
        backends.some((o) => o.key !== b.key && o.baseName === b.baseName && databaseLabel(o.db) !== db))
    ) {
      tags.push(db);
    }
    if (b.label) tags.push(b.label);
    return { ...b, tags, name: tags.length ? [b.baseName, ...tags].join(' · ') : b.baseName };
  });
}

export function parseSummary(j: unknown): RunSummary {
  if (!isMap(j)) throw new Error('This run file is not readable.');
  const methodology = str(j.methodology) ?? 'v2';
  return {
    id: String(j.id),
    kind: kindOf(j.kind),
    date: str(j.date),
    machine: parseMachine(j.machine),
    methodology,
    dirty: j.dirty === true,
    gitSha: str(j.git_sha),
    contributor: str(j.contributor),
    params: isMap(j.params) ? j.params : {},
    docker: isMap(j.docker) ? j.docker : {},
    runs: strings(j.runs),
    ...splitStorage(tagged(list(j.backends).filter(isMap).map((b) => parseBackend(b, methodology !== 'v1')))),
  };
}

/** The ranking's backends and the Storage page's (group "storage"). */
function splitStorage(all: BackendResult[]): { backends: BackendResult[]; storage: BackendResult[] } {
  return { backends: all.filter((b) => b.group !== 'storage'), storage: all.filter((b) => b.group === 'storage') };
}

/** A backend of [run] by key, in the ranking or on the Storage page. */
export function findBackend(run: RunSummary, key: string): BackendResult | undefined {
  return run.backends.find((b) => b.key === key) ?? run.storage.find((b) => b.key === key);
}

export function parseDetail(j: unknown): BackendDetail {
  if (!isMap(j)) throw new Error('This framework file is not readable.');
  const scenarios: BackendDetail['scenarios'] = {};
  if (isMap(j.scenarios)) {
    for (const [k, v] of Object.entries(j.scenarios)) {
      if (!isMap(v)) continue;
      scenarios[k] = {
        steps: list(v.steps).filter(isMap).map(parseStep),
        timeseries: parseTimeSeries(v.timeseries),
        phases: list(v.phases).filter(isMap).map(parsePhase),
      };
    }
  }
  return { key: String(j.key), features: parseFeatures(j.features), scenarios };
}

/** [b] with its own file merged in: steps, phases, time series and the
 * features' notes. A new object; [b] is left as it was. */
export function withDetail(b: BackendResult, d: BackendDetail, methodology: string): BackendResult {
  const scenarios: Record<string, ScenarioResult> = {};
  for (const [k, r] of Object.entries(b.scenarios)) {
    const extra = d.scenarios[k];
    scenarios[k] = extra ? { ...r, ...extra } : r;
  }
  return { ...b, features: methodology === 'v1' ? {} : d.features, scenarios };
}
