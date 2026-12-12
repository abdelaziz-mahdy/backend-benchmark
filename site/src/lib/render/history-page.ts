// History (/history/): how a number changed from run to run, one box per
// computer and method. Ported from benchmark-app/lib/screens/history_screen.dart.
// The default pick is built ahead of time; another test or number is drawn
// by scripts/history.ts with these same functions.

import {
  capFirst,
  joinAnd,
  longDate,
  memText,
  methodName,
  methodNumber,
  metricMeaning,
  msText,
  numberWord,
  ordinal,
  testInfo,
  unitFor,
  whole,
} from '../copy';
import { esc } from '../html';
import { icon } from '../icons';
import { hasSustained, metricById, orderTests, type Metric } from '../metrics';
import type { HistoryHeadlines, RunIndexEntry, RunSummary } from '../types';
import { barShare, speedBar } from './bars';
import { langBadge, testIcon } from './common';
import { runDates } from './framework';
import { historyChart } from './history';

/** What History needs: every run, every run's headline numbers, and today's
 * names and words (from the newest run), so the browser can redraw it from
 * index.json and history.json alone. */
export interface HistoryData {
  index: RunIndexEntry[];
  history: HistoryHeadlines;
  /** backend key -> today's name and language. */
  names: Record<string, { name: string; language: string }>;
  /** The newest run's cores for each app: processor use is a share of them. */
  cores: number;
  /** The number switch's names and meanings, in the newest run's words. */
  labels: Record<string, string>;
  meanings: Record<string, string>;
}

/** The numbers History can plot (index.json's headline data), in order. */
export const HISTORY_METRICS = ['sustainable_rps', 'peak_rps', 'p99_ms', 'app_cpu', 'app_mem_mb'];

/** The words History uses, worked out from the newest run. */
export function historyWords(run: RunSummary): Pick<HistoryData, 'labels' | 'meanings'> {
  const labels: Record<string, string> = {
    sustainable_rps: capFirst(unitFor(run, hasSustained(run))),
    peak_rps: 'Most at any speed',
    p99_ms: 'Reply time 99 in 100 beat',
    app_cpu: 'Processor use',
    app_mem_mb: 'Memory use',
    avg_rps: 'Average requests a second',
  };
  const meanings: Record<string, string> = {
    sustainable_rps: metricMeaning('sustainable_rps', run),
    avg_rps: 'Old method: the average requests a second while users were added. Higher is better.',
    peak_rps:
      'The most replies a second it gave at any step, however slow they were. The result only counts steps where replies stayed fast, so the two can differ.',
    p99_ms: 'Reply time 99 in 100 beat: 99 of every 100 replies came back faster than this.',
    app_cpu: 'How much of its processor cores it used. 100% is all of them (in the old method, 100% is one core).',
    app_mem_mb: 'How much memory it used.',
  };
  return { labels, meanings };
}

/** The old method's test closest to a current one. */
export const legacyScenario = (s: string) => (s.startsWith('no_db') ? 'no_db_test' : 'db_test');

const groupKey = (e: RunIndexEntry) => `${e.machine.slug}|${e.methodology}`;

/** Computer and method groups, newest first (combined views left out). */
export function historyGroups(index: RunIndexEntry[]): string[] {
  const seen: string[] = [];
  for (const e of index) {
    if (e.kind === 'latest') continue;
    const k = groupKey(e);
    if (!seen.includes(k)) seen.push(k);
  }
  return seen;
}

/** The tests History offers: the newest current-method run's. */
export function historyTests(index: RunIndexEntry[]): string[] {
  const e = index.find((x) => x.methodology !== 'v1' && x.scenarios.length);
  return orderTests(e?.scenarios ?? []);
}

/** A number in plain form: "30,000", "12 ms", "150%", "383 MB". */
export function historyFormat(m: Metric, v: number | null): string {
  if (v === null) return '—';
  switch (m.unit) {
    case 'ms':
      return msText(v);
    case 'cpu':
      return `${Math.min(100, Math.round(v))}%`;
    case 'mb':
      return memText(v);
    default:
      return whole(v);
  }
}

export interface HistoryLine {
  key: string;
  name: string;
  language: string;
  values: (number | null)[];
  versions: (string | null)[];
}

export interface HistoryGroup {
  key: string;
  runs: RunIndexEntry[];
  scenario: string;
  metric: Metric;
  lines: HistoryLine[];
  /** Frameworks whose newest number here hit our testing tool's limit. */
  capped: Set<string>;
}

/** One line per framework for one computer and method. Runs from other
 * computers or methods never end up in the same group. */
export function buildGroup(d: HistoryData, key: string, test: string, metricId: string): HistoryGroup {
  const runs = d.index
    .filter((e) => e.kind !== 'latest' && groupKey(e) === key)
    .sort((a, b) => ((a.date ?? '') < (b.date ?? '') ? -1 : (a.date ?? '') > (b.date ?? '') ? 1 : 0));
  const legacy = runs.length > 0 && runs[0].methodology === 'v1';
  const sc = legacy ? legacyScenario(test) : test;
  const id = legacy && metricId === 'sustainable_rps' ? 'avg_rps' : metricId;
  const metric = metricById(id);
  // Old-method runs gave the app no fixed cores, so their processor stays
  // per core; the current method gives every app the same cores.
  const cores = legacy ? 1 : d.cores;
  // Today's frameworks only, as in the ranking: a variant since removed
  // stays in its own run.
  const current = d.index.find((e) => e.kind === 'latest' && groupKey(e) === key)?.backends;
  const at = (r: RunIndexEntry, k: string) => d.history[r.id]?.[k]?.[sc];
  const keys = [
    ...new Set(
      runs.flatMap((r) => Object.keys(d.history[r.id] ?? {}).filter((k) => at(r, k)?.[id] !== undefined && (!current || current.includes(k)))),
    ),
  ].sort();
  const capped = new Set<string>();
  if (id === 'sustainable_rps') {
    for (const k of keys) {
      const last = [...runs].reverse().find((r) => at(r, k)?.[id] !== undefined);
      if (last && at(last, k)?.loadgen_bound === 1) capped.add(k);
    }
  }
  const nameOf = (k: string) => d.names[k]?.name ?? d.index.find((e) => e.names[k])?.names[k] ?? k;
  return {
    key,
    runs,
    scenario: sc,
    metric,
    capped,
    lines: keys.map((k) => ({
      key: k,
      name: nameOf(k),
      language: d.names[k]?.language ?? k.split('-')[0],
      values: runs.map((r) => {
        const v = at(r, k)?.[id];
        if (v === undefined) return null;
        return id === 'app_cpu' ? Math.min(100, v / cores) : v;
      }),
      versions: runs.map((r) => r.versions[k] ?? null),
    })),
  };
}

const lastOf = (v: (number | null)[]) => [...v].reverse().find((x): x is number => x !== null) ?? null;

/** The test and number switches; they stay while the boxes are redrawn. */
export function historyPickers(d: HistoryData, test: string, metricId: string): string {
  const tests = historyTests(d.index);
  return `<div class="hist-pickers needs-js">
<fieldset class="kind-picker"><legend class="small">Test</legend><div class="segments">${tests
    .map((t) => `<label><input type="radio" name="hist-test" value="${esc(t)}"${t === test ? ' checked' : ''}>${icon(testIcon(t), 18)}<span>${esc(testInfo(t).short)}</span></label>`)
    .join('')}</div></fieldset>
<fieldset class="kind-picker"><legend class="small">Number to show</legend><div class="segments">${HISTORY_METRICS.map(
    (m) => `<label><input type="radio" name="hist-number" value="${m}"${m === metricId ? ' checked' : ''}><span>${esc(d.labels[m] ?? m)}</span></label>`,
  ).join('')}</div></fieldset>
</div>`;
}

/** What is shown and one box per computer and method, for [test] and
 * [metricId]. */
export function historyBody(d: HistoryData, test: string, metricId: string): string {
  const current = d.index[0]?.methodology ?? null;
  const shown = `<p class="small hist-meaning"><strong>${esc(testInfo(test).short)}:</strong> ${esc(testInfo(test).what)} <strong>${esc(d.labels[metricId] ?? metricId)}:</strong> ${esc(d.meanings[metricId] ?? '')}</p>`;
  const cards = historyGroups(d.index)
    .map((k) => card(d, buildGroup(d, k, test, metricId), current))
    .join('');
  return `${shown}<div class="hist-cards">${cards}</div>`;
}

function card(d: HistoryData, g: HistoryGroup, current: string | null): string {
  const first = g.runs[0];
  const legacy = first?.methodology === 'v1';
  const method = first?.methodology ?? '';
  const older = !legacy && current !== null && method !== current;
  const version = methodNumber(method).replace('-quick', '');
  const [pill, on] = legacy
    ? ['Old method: cannot be compared with newer runs', false]
    : older
      ? [`Older method: ${methodName(method).toLowerCase()} (version ${version})`, false]
      : [`Current method: ${methodName(method).toLowerCase()} (version ${version})`, true];
  const label = d.labels[g.metric.id] ?? g.metric.id;
  const facts = [first ? `${first.machine.cores} cores` : '', first ? `${first.machine.ramGb} GB memory` : '', `${g.runs.length} ${g.runs.length === 1 ? 'run' : 'runs'}`]
    .filter(Boolean)
    .join(' · ');
  const multi = g.lines.filter((l) => l.values.filter((v) => v !== null).length > 1);
  const single = g.lines.length - multi.length;
  const higher = g.metric.higherIsBetter;
  const legend = [...g.lines].sort((a, b) => {
    const va = lastOf(a.values) ?? -1;
    const vb = lastOf(b.values) ?? -1;
    const c = higher ? vb - va : va - vb;
    return c !== 0 ? c : a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });
  const plus = (k: string) => (g.capped.has(k) ? '+' : '');
  const fmt = (v: number | null) => historyFormat(g.metric, v);
  const head = `<p class="pill${on ? ' on' : ''}">${icon(on ? 'check' : 'history', 16)}<span>${esc(pill)}</span></p>
<h2>${esc(first?.machine.cpu ?? g.key)}</h2>
<p class="small">${esc(facts)}</p>
<p class="small">${esc(`Showing: ${label}, in the “${testInfo(g.scenario).title}” test.`)}</p>
${g.capped.size ? `<p class="small">${esc(multi.length ? "+ = hit our testing tool's limit, so it may be faster." : "+ and a striped bar end = hit our testing tool's limit, so it may be faster.")}</p>` : ''}`;
  let body: string;
  if (!g.lines.length) {
    const any = g.runs.some((r) => Object.values(d.history[r.id] ?? {}).some((m) => m[g.scenario] !== undefined));
    body = `<p class="muted">${esc(any ? (legacy ? 'The old method did not record this number.' : 'These runs did not record this number.') : 'No results for this test on this computer.')}</p>`;
  } else if (!multi.length) {
    body = snapshot(g, legend, fmt, plus);
  } else {
    const dates = runDates(g.runs);
    const changes = multi
      .map((l) => change(l, dates, g.metric))
      .join('');
    const chips = legend
      .map(
        (l) =>
          `<li><button type="button" class="hist-chip" data-focus="${esc(l.key)}" aria-pressed="false">${langBadge(l.key, l.language, 20)}<span class="hist-name">${esc(l.name)}</span><span class="hist-value">${esc(`${fmt(lastOf(l.values))}${plus(l.key)}`)}</span></button></li>`,
      )
      .join('');
    const chart = historyChart(
      g.lines.map((l) => ({ key: l.key, name: l.name, values: l.values, versions: l.versions })),
      {
        id: `hist-${g.key.replace(/[^A-Za-z0-9]/g, '-')}`,
        title: `${label}, ${testInfo(g.scenario).short}, ${first?.machine.cpu ?? ''}, ${methodName(method).toLowerCase()}`,
        labels: dates,
        format: (v) => fmt(v),
        valueName: label,
        top: g.metric.id === 'app_cpu' && !legacy ? 100 : undefined,
      },
    );
    body = `<h3>${icon('history', 18)}What changed</h3><ul class="hist-changes">${changes}</ul>${
      single ? `<p class="small">${esc(`${single} of ${g.lines.length} frameworks have only one run here so far. They show as single dots.`)}</p>` : ''
    }<h3>Latest numbers</h3><p class="small">Select a name to highlight its line.</p><ul class="hist-chips">${chips}</ul>${chart}`;
  }
  return `<section class="hist-card" data-group="${esc(g.key)}" aria-label="${esc(`${first?.machine.cpu ?? g.key}, ${methodName(method).toLowerCase()}`)}">${head}${body}</section>`;
}

/** One framework's first and latest number in a group, with the change. */
function change(l: HistoryLine, dates: string[], metric: Metric): string {
  const i0 = l.values.findIndex((v) => v !== null);
  const i1 = l.values.length - 1 - [...l.values].reverse().findIndex((v) => v !== null);
  const a = l.values[i0]!;
  const b = l.values[i1]!;
  const pct = a === 0 ? null : ((b - a) / a) * 100;
  const better = metric.higherIsBetter ? b > a : b < a;
  const same = historyFormat(metric, a) === historyFormat(metric, b);
  // Reply times, processor and memory were measured at each run's own
  // result, so a change in them is not "better" or "worse" by itself.
  const race = metric.higherIsBetter;
  const tone = same || !race ? '' : better ? ' up' : ' down';
  const delta =
    pct !== null && !same
      ? `<span class="hist-delta${tone}">${icon(b > a ? 'arrowUp' : 'arrowDown', 15)}${esc(`${pct >= 0 ? '+' : '−'}${Math.round(Math.abs(pct))}%${!race ? '' : better ? ' (better)' : ' (worse)'}`)}</span>`
      : '<span class="small">no change</span>';
  return `<li>${langBadge(l.key, l.language, 20)}<strong>${esc(l.name)}</strong><span class="hist-from">${esc(historyFormat(metric, a))}</span><span aria-label="to">${icon('arrowForward', 15)}</span><strong class="hist-to">${esc(historyFormat(metric, b))}</strong>${delta}<span class="small">${esc(`${dates[i0]} to ${dates[i1]}`)}</span></li>`;
}

/** Every framework has one run here: no time to plot yet, so a ranked
 * snapshot (longer bar is better). */
function snapshot(g: HistoryGroup, lines: HistoryLine[], fmt: (v: number | null) => string, plus: (k: string) => string): string {
  const race = g.metric.higherIsBetter;
  const best = lastOf(lines[0].values) ?? 0;
  const most = Math.max(0, ...lines.map((l) => lastOf(l.values) ?? 0));
  const places: number[] = [];
  lines.forEach((l, i) => {
    const same = i > 0 && lastOf(l.values) === lastOf(lines[i - 1].values);
    places.push(same ? places[i - 1] : i + 1);
  });
  const dates = joinAnd([...new Set(g.runs.map((r) => longDate(r.date)))]);
  const n = g.runs.length;
  const intro =
    n === 1
      ? `<strong>One run so far,</strong> made on ${esc(dates)}, so there is no line to draw yet.`
      : `<strong>${esc(capFirst(numberWord(n)))} runs on ${esc(dates)},</strong> and each framework is in only one of them, so there is no line to draw yet.`;
  const how = race
    ? '<strong>Longer bar is better.</strong> Ranked from best to worst.'
    : '<strong>Not a race:</strong> each framework was measured at its own result, so these numbers describe it rather than rank it. Longer bar = a bigger number.';
  const rows = lines
    .map((l, i) => {
      const v = lastOf(l.values);
      const share = race ? barShare(v, best) : most <= 0 ? 0 : (v ?? 0) / most;
      return `<li>${race ? `<span class="hist-place">${ordinal(places[i])}</span>` : ''}${langBadge(l.key, l.language, 20)}<span class="hist-name">${esc(l.name)}</span>${speedBar(l.key, share, g.capped.has(l.key))}<span class="hist-value">${esc(`${fmt(v)}${plus(l.key)}`)}</span></li>`;
    })
    .join('');
  return `<ul class="points"><li>${intro}</li><li>${how}</li></ul><ol class="hist-snapshot${race ? ' race' : ''}">${rows}</ol>`;
}

/** History's whole page for the newest run's words: heading, what the boxes
 * are, the pickers and every box. */
export function historyPage(d: HistoryData, test: string, metricId: string): string {
  return `<h1>History</h1><p class="lede muted">How the results changed from run to run.</p>
<ul class="points"><li><strong>Each box below</strong> is one computer and one way of testing.</li><li><strong>Compare numbers only inside one box.</strong> Another computer or method gives different numbers.</li></ul>
${historyPickers(d, test, metricId)}<div class="hist-body">${historyBody(d, test, metricId)}</div>`;
}

/** History's data from a built run context and history.json. */
export function historyData(index: RunIndexEntry[], run: RunSummary, history: HistoryHeadlines, cores: number): HistoryData {
  const names: HistoryData['names'] = {};
  for (const b of run.backends) names[b.key] = { name: b.name, language: b.language };
  return { index, history, names, cores, ...historyWords(run) };
}
