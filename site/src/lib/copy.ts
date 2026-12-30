// Every sentence and label the site shows about the results, ported from
// benchmark-app/lib/models/plain.dart, tests.dart, features.dart,
// metrics.dart, slo.dart, results.dart, utils/colors.dart and
// screens/views/ranking.dart (the reworded column tips). Plain meaning
// first, the exact rule second. Keep the wording in step with the Flutter
// app until cutover.

import {
  appCoreCount,
  isLegacy,
  isQuick,
  param,
  searchesLimit,
  sloOf,
  type Measure,
  type Metric,
} from './metrics';
import type { BackendResult, QuickResult, RunIndexEntry, RunSummary } from './types';

export const REPO_URL = 'https://github.com/abdelaziz-mahdy/backend-benchmark';
export const ADD_FRAMEWORK_URL = `${REPO_URL}/blob/main/Contribution.md`;

export const FOOT_LINE =
  'Small test apps are not real products. Use these results as a rough guide, not a verdict.';

export const LIMIT_SENTENCE = "It hit our testing tool's limit, so it may be faster than this.";

/** The site's one-line question, the ranking's heading. */
export const QUESTION = 'How much traffic can each backend handle?';

// ----------------------------------------------------------------- tests

export interface TestInfo {
  id: string;
  /** "Reading and saving to the database". */
  title: string;
  /** "Read + save": tabs and table headings. */
  short: string;
  /** One line on what the requests do. */
  what: string;
}

const TESTS: Record<string, Omit<TestInfo, 'id'>> = {
  db_mixed: {
    title: 'Reading and saving to the database',
    short: 'Read + save',
    what: '8 in 10 requests read from the database and 2 in 10 save new data to it, like a typical app.',
  },
  app_mix: {
    title: 'Everyday use: signed-in people using an app',
    short: 'Everyday use',
    what: 'Signed-in people scroll a feed, open posts and sometimes write one. Every request checks a login token, and a feed reads the database twice and sends back about 8 KB.',
  },
  db_read: {
    title: 'Only reading from the database',
    short: 'Read only',
    what: 'Every request reads data from the database.',
  },
  db_write: {
    title: 'Only saving to the database',
    short: 'Save only',
    what: 'Every request saves new data to the database.',
  },
  no_db: {
    title: 'No database',
    short: 'No database',
    what: "Every request gets a tiny fixed reply, with no database. This shows the framework's own speed.",
  },
  db_test: {
    title: 'Reading and saving',
    short: 'Read + save',
    what: 'The old test: requests listed every row or saved a new one.',
  },
  no_db_test: {
    title: 'No database',
    short: 'No database',
    what: 'The old test: the server sent back a small fixed reply.',
  },
};

export function testInfo(id: string): TestInfo {
  const t = TESTS[id];
  return t ? { id, ...t } : { id, title: id, short: id, what: '' };
}

/** "only reading from the database". */
export const inSentence = (t: TestInfo) => t.title[0].toLowerCase() + t.title.slice(1);

// --------------------------------------------------------------- numbers

/** 40000 -> "40,000". */
export function whole(v: number): string {
  const n = Math.round(v);
  const s = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return n < 0 ? `-${s}` : s;
}

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

/** 3 -> "three"; digits from 13 up. */
export const numberWord = (n: number) => (n >= 0 && n < WORDS.length ? WORDS[n] : String(n));

export const capFirst = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** "a", "a and b", "a, b and c". */
export function joinAnd(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** 1 -> "1st", 12 -> "12th". */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${suffix}`;
}

/** Replies: 0.4 -> "0.4 ms", 70.7 -> "71 ms". */
export const msText = (v: number) => `${v < 10 ? v.toFixed(1) : whole(v)} ms`;

/** Processor use as a share of the cores the app was given (the raw value
 * is a percentage of one core). */
export const cpuText = (v: number, cores: number) => `${Math.min(100, Math.round(v / Math.max(1, cores)))}%`;

/** "2 s", "1.5 s". */
export const secondsText = (v: number) => `${v < 10 && v !== Math.round(v) ? v.toFixed(1) : whole(v)} s`;

export const bytesText = (v: number) => `${whole(v)} bytes`;

/** Memory: "512 MB", "1.8 GB". */
export const memText = (mb: number) => (mb >= 1000 ? `${(mb / 1024).toFixed(1)} GB` : `${whole(mb)} MB`);

/** A share of requests (0..1): "0%", "<0.01%", "0.25%", "3.1%". */
export function shareText(share: number): string {
  const p = share * 100;
  if (p === 0) return '0%';
  if (p < 0.01) return '<0.01%';
  return `${p.toFixed(p < 1 ? 2 : 1)}%`;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "2026-10-05" -> "5 October 2026"; anything else unchanged. */
export function longDate(iso: string | null | undefined): string {
  if (!iso) return 'an unknown date';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return iso;
  return `${Number(m[3])} ${MONTHS[month - 1]} ${m[1]}`;
}

// ------------------------------------------------------------- languages

export function languageLabel(l: string): string {
  switch (l) {
    case 'c_sharp':
      return 'C#';
    case 'javascript':
      return 'JavaScript';
    case 'cpp':
      return 'C++';
    case 'php':
      return 'PHP';
    default:
      return l ? l[0].toUpperCase() + l.slice(1) : l;
  }
}

/** Two-letter language tag for a monogram: "Rs", "Go", "C#". */
export function monogramOf(language: string): string {
  const known: Record<string, string> = {
    rust: 'Rs',
    go: 'Go',
    javascript: 'Js',
    typescript: 'Ts',
    c_sharp: 'C#',
    java: 'Jv',
    kotlin: 'Kt',
    python: 'Py',
    dart: 'Dt',
    zig: 'Zg',
    ruby: 'Rb',
    php: 'Php',
    elixir: 'Ex',
  };
  if (known[language]) return known[language];
  return language ? language[0].toUpperCase() + (language[1] ?? '').toLowerCase() : '?';
}

// -------------------------------------------------------------- features

const FEATURE_NAMES: Record<string, string> = {
  routing: 'Routing',
  serialization: 'JSON serialization',
  validation: 'Validation',
  orm: 'ORM',
  migrations: 'Migrations',
  dependency_injection: 'Dependency injection',
  authentication: 'Authentication',
  permissions: 'Permissions',
  sessions: 'Sessions',
  caching: 'Caching',
  background_jobs: 'Background jobs',
  realtime: 'Realtime (WebSockets)',
  api_docs: 'API docs',
  generated_client: 'Generated client',
  admin_ui: 'Admin UI',
};

/** "Dependency injection". */
export const featureName = (k: string) => FEATURE_NAMES[k] ?? k;

/** The name inside a sentence: "ORM", "validation". */
export function featureWord(k: string): string {
  const n = featureName(k);
  if (n.length > 1 && n[1] === n[1].toUpperCase()) return n;
  return n[0].toLowerCase() + n.slice(1);
}

/** The chips' meaning, for their hover and the text beside them. */
export const extrasSentence = (extras: string[]) =>
  `Every request here also runs ${joinAnd(extras.map(featureWord))}, on top of routing and JSON. That is real work a plainer web server skips.`;

export const KIND_PLURAL = { web_server: 'Web servers', framework: 'Frameworks' } as const;

/** What a web server and a framework are (rule in Contribution.md). */
export const KIND_MEANING =
  'Web servers handle routing and leave the database layer to you (Express, FastAPI, Gin, actix-web). ' +
  'Frameworks ship their own database layer, an ORM and migrations (Spring Boot, Django, Rails, Serverpod).';

// ------------------------------------------------------------------ runs

/** "Quick mode", "Deep mode", "Old method". */
export function methodName(methodology: string): string {
  if (methodology.endsWith('-quick')) return 'Quick mode';
  return methodology === 'v1' ? 'Old method' : 'Deep mode';
}

/** The tool that sent the load. */
export function loadTool(methodology: string): string {
  if (methodology === 'v1') return 'Locust';
  if (methodology === 'v2' || methodology === 'v2.1') return 'k6';
  return Number.parseInt(methodNumber(methodology), 10) >= 7 ? 'loadpump' : 'vegeta';
}

/** "2.1" from "v2.1". */
export const methodNumber = (methodology: string) =>
  methodology.startsWith('v') ? methodology.slice(1) : methodology;

/** Short name of a run for the run lists: "Latest results, quick mode ·
 * Apple M2 Pro". A combined view other than [newest] is an older
 * method's, and says so. */
export function runLabel(e: RunIndexEntry, newest?: RunIndexEntry): string {
  const date = longDate(e.date);
  switch (e.kind) {
    case 'latest':
      return !newest || e.id === newest.id
        ? `Latest results, ${methodName(e.methodology).toLowerCase()} · ${e.machine.cpu}`
        : `${methodName(e.methodology)} results (version ${methodNumber(e.methodology)}) · ${e.machine.cpu}`;
    case 'legacy':
      return `Old method (v1) · ${date}`;
    case 'run':
      return [
        date,
        methodName(e.methodology),
        e.contributor && `by ${e.contributor}`,
        e.machine.cpu,
        e.backends.length === 1 ? '1 framework' : `${e.backends.length} frameworks`,
      ]
        .filter(Boolean)
        .join(' · ');
  }
}

/** Second line of a run in the lists: method, load tool, date, size. */
export function runDetail(e: RunIndexEntry): string {
  return [
    e.methodology === 'v1' ? 'cannot be compared with newer runs' : `method version ${methodNumber(e.methodology)}`,
    `load from ${loadTool(e.methodology)}`,
    e.kind === 'latest' && e.date && `up to ${longDate(e.date)}`,
    e.kind === 'latest' && e.runs.length > 1 && `combined from ${numberWord(e.runs.length)} runs`,
    e.kind !== 'run' && `${e.backends.length} frameworks`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** What the page says when it shows something other than the newest results. */
export function olderRunNote(e: RunIndexEntry): string {
  switch (e.kind) {
    case 'legacy':
      return 'You are looking at a run from the old method.';
    case 'latest':
      return "You are looking at an older method's results.";
    case 'run':
      return 'You are looking at one run, not the latest combined results.';
  }
}

/** "Quick mode · latest, up to 12 December 2026 · 2 cores each". */
export function runLine(run: RunSummary, e: RunIndexEntry | undefined, newest: RunIndexEntry | undefined): string {
  const cores = appCoreCount(run);
  const which = e?.kind !== 'latest' ? '' : e.id === newest?.id ? 'latest, up to ' : 'combined, up to ';
  // No-break spaces: "2 cores each" never splits.
  return `${methodName(run.methodology)} · ${which}${longDate(e?.date ?? run.date)} · ${cores} ${cores === 1 ? 'core' : 'cores'} each`;
}

/** The limit a reply had to meet: "within 100 ms". */
export const sloPhrase = (run: RunSummary) => `within ${msText(sloOf(run).p99Ms)}`;

/** "95%": the share of the requests sent that a step must answer. */
export const keptUp = (run: RunSummary) => `${Math.round(sloOf(run).servedRatio * 100)}%`;

/** "fewer than 1 in 100 failed": the error limit, said one way everywhere. */
export function errorPhrase(run: RunSummary): string {
  const rate = sloOf(run).errorRate;
  return rate <= 0 ? 'none failed' : `fewer than 1 in ${Math.round(1 / rate)} failed`;
}

/** "replies a second, 99% within 100 ms", or the v1 average. */
export function unitFor(run: RunSummary, sustained: boolean): string {
  return sustained ? `replies a second, 99% ${sloPhrase(run)}` : 'requests a second, on average';
}

// --------------------------------------------------------------- ranking

/** The column head's name for a ranking measure. */
export function rankLabel(m: Measure, run: RunSummary): string {
  switch (m) {
    case 'load':
      return isLegacy(run) ? 'Average' : 'Sustained';
    case 'peak':
      return 'Peak';
    case 'burst':
      return 'Burst';
    case 'recovery':
      return 'Recovery';
  }
}

const holdSeconds = (run: RunSummary) => {
  const s = param(run, searchesLimit(run) ? 'confirm_seconds' : 'sustain_seconds');
  return s !== null ? whole(s) : searchesLimit(run) ? '30' : '60';
};

function probeWorkers(run: RunSummary): string {
  const w = run.params.probe_workers;
  return Array.isArray(w) && w.length ? joinAnd(w.map(String)) : '64 and 256';
}

const burstSeconds = (run: RunSummary) => {
  const s = param(run, 'burst_seconds');
  return s !== null ? whole(s) : '10';
};

/** What a ranking column means: its (i), and the text under the table. */
export function rankHelp(m: Measure, run: RunSummary): string {
  switch (m) {
    case 'load':
      if (isLegacy(run)) return 'Average requests a second during the old test.';
      return isQuick(run)
        ? `How much traffic it handles and stays fast. It held this many requests a second for ${holdSeconds(run)} seconds: 99 of every 100 replies came back ${sloPhrase(run)}, and ${errorPhrase(run)}.`
        : `How much traffic it handles and stays fast: the busiest rate where 99 of every 100 replies came back ${sloPhrase(run)}, and ${errorPhrase(run)}.`;
    case 'peak':
      if (searchesLimit(run)) {
        return `Its top speed, even if replies got slow: the most requests a second it answered with ${probeWorkers(run)} requests sent at once.`;
      }
      return isQuick(run)
        ? 'Its top speed, even if replies got slow: the most requests a second it answered with 256 requests sent at once.'
        : 'Its top speed, even if replies got slow: the most replies a second it gave at any step.';
    case 'burst':
      return `How it copes with a sudden rush. We sent twice its peak for ${burstSeconds(run)} seconds; this many requests a second got an answer, late ones included. Red: the share that failed.`;
    case 'recovery':
      return 'How fast it bounced back: seconds after the rush until replies were normal again.';
  }
}

/** A ranking measure's number as shown: "49,200", "2 s". */
export function measureText(m: Measure, v: number): string {
  return m === 'recovery' ? secondsText(v) : whole(v);
}

/** The sustained number as shown: "33,350", "84,750+" at the load
 * generator's limit, "None" when no hold passed. */
export function sustainedText(v: number | null, capped: boolean): string {
  if (v === null) return '—';
  if (v <= 0) return 'None';
  return `${whole(v)}${capped ? '+' : ''}`;
}

/** A ranking page's meta description: what is ranked, then the leader. */
export function rankingDescription(run: RunSummary, test: string, leader: { name: string; value: number; capped: boolean } | null, count: number): string {
  const t = testInfo(test);
  const what = isLegacy(run)
    ? `${count} backend frameworks ranked by the average requests a second they handled in the old test.`
    : `${count} backend frameworks, the same small app in each, ranked by the requests a second each held while 99 of every 100 replies came back ${sloPhrase(run)}.`;
  const lead = leader ? ` Fastest: ${leader.name}, ${sustainedText(leader.value, leader.capped)} a second.` : '';
  return `${t.short}: ${t.what} ${what}${lead}`;
}

/** The note above the ranking when some results reached the tool's limit. */
export function cappedNote(count: number, limit: number | null): string {
  const one = count === 1;
  return (
    `${one ? 'One result' : `${capFirst(numberWord(count))} results`} marked + reached the most our load generator could send` +
    `${limit === null ? '' : ` (about ${whole(Math.round(limit / 1000) * 1000)} a second)`}. ` +
    `${one ? 'It' : 'They'} may be faster, so ${one ? 'its place' : 'their order'} may not hold.`
  );
}

/** The share of the burst that failed, when it is worth saying. */
export function burstFailed(q: QuickResult | null): string | null {
  const f = q?.burstErrorRate ?? 0;
  return f >= 0.005 ? `${Math.round(f * 100)}% failed` : null;
}

// -------------------------------------------------------------- backends

/** "Rust · web server". */
export function aboutLine(b: BackendResult): string {
  return [languageLabel(b.language), b.kind === 'web_server' && 'web server', b.kind === 'framework' && 'framework']
    .filter(Boolean)
    .join(' · ');
}

/** "github.com/tokio-rs/axum", "rubyonrails.org": where a homepage link
 * goes, written so the reader sees it before clicking. */
export function linkHost(url: string): string {
  const u = new URL(url);
  const path = u.pathname.replace(/\/+$/, '');
  return `${u.hostname.replace(/^www\./, '')}${path}`;
}

/** "serverpod 4.0.3 on dart 3.13": the one way versions are written. */
export function versionLine(b: BackendResult): string | null {
  if (b.version === null && b.runtime === null) return null;
  return [
    b.version !== null && `${b.framework ?? b.name} ${b.version}`,
    b.runtime !== null && (b.version === null ? b.runtime : `on ${b.runtime}`),
  ]
    .filter(Boolean)
    .join(' ');
}

/** How the test calls it, in plain words. */
export function apiLabel(apiStyle: string): string {
  switch (apiStyle) {
    case 'serverpod_rpc':
      return "serverpod's own calls (RPC)";
    case 'foam_rpc':
      return "foam3's own calls (RPC)";
    case 'rest':
      return 'Plain web requests (JSON)';
    default:
      return apiStyle;
  }
}

/** Where it keeps its data, in plain words. */
export function storageLabel(b: BackendResult): string {
  if (b.db === 'none') return 'Its own storage, no database';
  if (b.db === 'postgres') return b.pgbouncer ? 'PostgreSQL, through a connection sharer (PgBouncer)' : 'PostgreSQL';
  return b.db ?? 'Not recorded';
}

/** Drops setting names a reader cannot use ("(database.maxConnectionCount)",
 * "(NODE_ENV=production)"); with [allBrackets] every bracket. */
export function plainFact(v: string | null, allBrackets = false): string | null {
  if (v === null) return null;
  const setting = /[=.]|\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b|\b[A-Z][a-z]+[A-Z]\w*\b/;
  return v
    .replace(/\s*\(([^()]*)\)/g, (all, inside: string) => (allBrackets || setting.test(inside) ? '' : all))
    .replace(/\s+([,;])/g, '$1')
    .trim();
}

/** How it is built, with one set of labels for the profile and Compare. */
export function builtFacts(b: BackendResult): [string, string | null][] {
  const impl = b.implementation;
  return [
    ['Web server', plainFact(impl?.server ?? null)],
    ['How it handles many requests', plainFact(impl?.concurrency ?? null)],
    ['Database access', plainFact(impl?.dbAccess ?? null)],
    ['Database connections', b.db === 'none' ? 'None (no database)' : plainFact(impl?.pool ?? null, true)],
    ['How it is called', apiLabel(b.apiStyle)],
    ['Storage', storageLabel(b)],
    ['Versions', versionLine(b)],
  ];
}

// ------------------------------------------------------------ the phases

/** "Answered normally again 2 s after the burst." */
export function recoverySentence(q: QuickResult): string {
  if (q.restarted) return 'It did not recover after the burst and had to be restarted.';
  const s = q.recoveryS;
  if (s === null) return '';
  return s <= 0
    ? 'It answered normally again right after the burst.'
    : `It answered normally again ${secondsText(s)} after the burst.`;
}

/** Why a quick-mode hold failed, in two words. */
export function shortReason(run: RunSummary, achieved: number, asked: number, p99: number, errors: number): string {
  const slo = sloOf(run);
  if (p99 >= slo.p99Ms) return 'too slow';
  if (errors >= slo.errorRate) return 'too many failed';
  if (asked > 0 && achieved < asked * slo.servedRatio) return 'fell behind';
  return 'missed a limit';
}

// --------------------------------------------------------- every number

/** A metric's name in plain words, for the full list of numbers. */
export function plainMetricLabel(id: string, run?: RunSummary): string {
  const labels: Record<string, string> = {
    sustainable_rps: `Replies a second, 99% ${run ? sloPhrase(run) : 'within the limit'} (the result)`,
    peak_rps: 'Most replies a second, at any speed',
    avg_rps: 'Average requests a second',
    p50_ms: 'Median reply time',
    p90_ms: 'Reply time 9 in 10 beat',
    p99_ms: 'Reply time 99 in 100 beat',
    p999_ms: 'Reply time 999 in 1,000 beat',
    error_rate: 'Requests that failed',
    app_cpu: 'Processor use (share of its cores)',
    app_mem_mb: 'Memory use',
    db_cpu: 'Database processor use (100% is one core)',
    rps_per_core: 'Replies a second per core it used',
    rps_per_100mb: 'Replies a second per 100 MB of memory',
    bytes_in: 'Bytes a reply',
    bytes_out: 'Bytes a request',
    burst_achieved_rps: 'Burst: replies a second',
    burst_error_rate: 'Burst: requests that failed',
    burst_p99_ms: 'Burst: reply time 99 in 100 beat',
    recovery_s: 'Recovery after the burst',
  };
  return labels[id] ?? id;
}

/** Where the result was measured, in words. */
export function passedLoad(run: RunSummary): string {
  if (searchesLimit(run)) return 'the best rate it held through the confirm';
  return isQuick(run) ? 'the highest hold it passed' : 'the busiest step it passed';
}

/** Where the peak was measured. */
export function peakWhere(run: RunSummary): string {
  if (searchesLimit(run)) return 'in the better of its two peak tries';
  return isQuick(run) ? 'while we looked for its peak' : 'at any step';
}

/** What a measured number means, in plain words. */
export function metricMeaning(id: string, run: RunSummary): string {
  const cores = appCoreCount(run);
  switch (id) {
    case 'sustainable_rps':
      return `The main result: ${passedLoad(run)}, while 99 of every 100 replies came back ${sloPhrase(run)}, ${errorPhrase(run)} and it kept up with at least ${keptUp(run)} of the requests. Higher is better.`;
    case 'peak_rps':
      return `The most replies a second it gave ${peakWhere(run)}, however slow they were. The result only counts load where replies stayed fast, so the two can differ.`;
    case 'avg_rps':
      return 'Old method: the average requests a second while more and more visitors were added. Higher is better.';
    case 'p50_ms':
      return 'Median reply time: half of all replies came back faster than this.';
    case 'p90_ms':
      return '9 in 10 replies came back faster than this.';
    case 'p99_ms':
      return 'Reply time 99 in 100 beat: 99 of every 100 replies came back faster than this.';
    case 'p999_ms':
      return '999 of every 1,000 replies came back faster than this.';
    case 'error_rate':
      return 'The share of requests that failed.';
    case 'app_cpu':
      return `How much of its ${numberWord(cores)} processor ${cores === 1 ? 'core' : 'cores'} the app used. 100% is ${cores === 1 ? 'that core' : 'all of them'}.`;
    case 'app_mem_mb':
      return 'How much memory the app used.';
    case 'db_cpu':
      return 'How much processor the database used while serving this framework. 100% is one core.';
    case 'rps_per_core':
      return 'Requests a second for each processor core it really used.';
    case 'rps_per_100mb':
      return 'Replies a second for every 100 MB of memory it used.';
    case 'burst_achieved_rps':
      return 'Requests a second answered without an error when twice its peak was sent for 10 seconds, late answers included.';
    case 'burst_error_rate':
      return 'Share of requests that failed during the burst.';
    case 'burst_p99_ms':
      return '99th percentile response time during the burst.';
    case 'recovery_s':
      return 'Seconds until it answered health checks again after the burst.';
    default:
      return plainMetricLabel(id);
  }
}

/** A metric's value in plain words ("All numbers"). */
export function plainMetricValue(metric: Metric, v: number, cores: number): string {
  switch (metric.unit) {
    case 'rps':
    case 'ratio':
      return whole(v);
    case 'ms':
      return msText(v);
    case 'cpu':
      return metric.id === 'app_cpu' ? cpuText(v, cores) : `${whole(v)}%`;
    case 'mb':
      return memText(v);
    case 'bytes':
      return bytesText(v);
    case 'seconds':
      return secondsText(v);
    case 'percent':
      return shareText(v);
  }
}
