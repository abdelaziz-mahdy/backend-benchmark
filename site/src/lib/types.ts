// The shapes of the site data written by bench/report/report.py
// (write_site_data), after parsing. Plain objects, so the same values work
// at build time and in the browser. Ported from
// benchmark-app/lib/models/results.dart.

export interface Stat {
  median: number;
  min: number;
  max: number;
}

export interface Machine {
  slug: string;
  cpu: string;
  cores: number;
  ramGb: number;
}

export type RunKind = 'latest' | 'run' | 'legacy';

/** One entry of index.json: enough to list runs. */
export interface RunIndexEntry {
  id: string;
  kind: RunKind;
  date: string | null;
  machine: Machine;
  methodology: string;
  dirty: boolean;
  contributor: string | null;
  backends: string[];
  scenarios: string[];
  runs: string[];
  names: Record<string, string>;
  /** backend key -> the release it was measured on ("4.1.2"). */
  versions: Record<string, string>;
  file: string;
}

/** run id -> backend key -> test -> metric -> median (history.json). */
export type HistoryHeadlines = Record<string, Record<string, Record<string, Record<string, number>>>>;

/** What a quick run measured in one test. Null fields were not recorded. */
export interface QuickResult {
  peakRps: number | null;
  probeP99Ms: number | null;
  sustainedRps: number | null;
  sustainedShare: number | null;
  sustainedP99Ms: number | null;
  burstRps: number | null;
  burstAchievedRps: number | null;
  burstErrorRate: number | null;
  burstP99Ms: number | null;
  recoveryS: number | null;
  restarted: boolean;
  loadgenBound: boolean;
  confirmed: boolean | null;
  searchSteps: number | null;
  precisionShare: number | null;
  probeWorkers: number | null;
  loadgenCeilingRps: number | null;
}

/** One phase of a quick run, in time order. */
export interface Phase {
  /** v4: warmup, probe, sustained, fallback, burst. v5: warmup, probe-64,
   * probe-256, search (several), confirm, burst, maybe confirm again. */
  name: string;
  workers: number;
  targetRps: number;
  achievedRps: number;
  errorRate: number;
  p99Ms: number;
  startS: number;
  endS: number;
  pass: boolean;
  k6Bound: boolean;
  recoveryS: number;
}

/** One load step (deep runs; quick v4 holds). */
export interface LoadStep {
  targetRps: number;
  achievedRps: number;
  errorRate: number;
  p50: number;
  p90: number;
  p99: number;
  p999: number;
  appCpu: number | null;
  appMemMb: number | null;
  pass: boolean;
  k6Bound: boolean;
  refine: boolean;
}

/** Column-oriented time series: "t" plus one list per series. */
export interface TimeSeries {
  t: number[];
  series: Record<string, (number | null)[]>;
}

export interface ScenarioResult {
  reps: number;
  stats: Record<string, Stat>;
  spread: number;
  unstable: boolean;
  loadgenBound: boolean;
  restarts: number;
  fromRun: string | null;
  quick: QuickResult | null;
  /** Only after the backend's own file is merged in (withDetail). */
  steps: LoadStep[];
  timeseries: TimeSeries;
  phases: Phase[];
}

export type FeatureStatus = 'used' | 'built_in' | 'none';

export interface Feature {
  status: FeatureStatus;
  note: string | null;
  source: string | null;
  /** Tests whose requests run it (the Everyday use test's login check);
   * absent means every test. */
  scope?: string[];
}

export interface Implementation {
  server: string | null;
  concurrency: string | null;
  dbAccess: string | null;
  pool: string | null;
}

export interface OverallScore {
  score: number | null;
  capped: boolean;
  missing: string[];
}

export type BackendKind = 'web_server' | 'framework';

export interface BackendResult {
  key: string;
  /** The project's own name, without variant or database. */
  baseName: string;
  /** "FOAM3 · Embedded · gzip": the name with its tags, as plain text. */
  name: string;
  label: string | null;
  /** Database (when it sets it apart), then the variant label. */
  tags: string[];
  language: string;
  framework: string | null;
  version: string | null;
  runtime: string | null;
  variant: string | null;
  db: string | null;
  pgbouncer: boolean;
  /** "storage": measured for the Storage page (the same app on another
   * store), kept out of the ranking. */
  group: string | null;
  /** The app keeps its data in its own process and has the database's cores too. */
  embeddedStore: boolean;
  /** Cores the app had (2, or 5 with its store inside). */
  appCores: number | null;
  /** "synced": a save is on disk before the reply; "written": handed to the OS. */
  durability: string | null;
  notes: string | null;
  status: string;
  history: boolean;
  path: string | null;
  apiStyle: string;
  kind: BackendKind | null;
  implementation: Implementation | null;
  implementationFrom: string | null;
  /** The framework's official site or repository (https), from today's backend.yaml. */
  homepage: string | null;
  /** In the summary only the states; notes and docs come with the detail. */
  features: Record<string, Feature>;
  scenarios: Record<string, ScenarioResult>;
  overall: OverallScore | null;
}

export interface RunSummary {
  id: string;
  kind: RunKind;
  date: string | null;
  machine: Machine;
  methodology: string;
  dirty: boolean;
  gitSha: string | null;
  contributor: string | null;
  params: Record<string, unknown>;
  docker: Record<string, unknown>;
  /** The runs a combined ("latest") view was built from. */
  runs: string[];
  backends: BackendResult[];
  /** The Storage page's rows (group "storage"), not in the ranking. */
  storage: BackendResult[];
}

/** <run>/<backend>.json: what only the framework's own page draws. */
export interface BackendDetail {
  key: string;
  features: Record<string, Feature>;
  scenarios: Record<string, { steps: LoadStep[]; timeseries: TimeSeries; phases: Phase[] }>;
}
