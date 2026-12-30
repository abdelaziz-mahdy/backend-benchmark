// All results (/all/): every framework in every test, for any of ten
// measures, sortable by any test or the overall score. Ported from
// benchmark-app/lib/screens/views/every_number.dart and overall_score.dart.
// A real <table>: every number is in the HTML; sorting, filters, search
// and the compare toggles (scripts/all.ts) work on the rows' data-
// attributes, and another measure is drawn again by allTable.

import {
  KIND_MEANING,
  KIND_PLURAL,
  bytesText,
  capFirst,
  cappedNote,
  cpuText,
  errorPhrase,
  keptUp,
  languageLabel,
  memText,
  msText,
  numberWord,
  rankHelp,
  secondsText,
  sloPhrase,
  testInfo,
  unitFor,
  whole,
} from '../copy';
import { href } from '../href';
import { esc } from '../html';
import { icon } from '../icons';
import {
  appCoreCount,
  burstOkRps,
  cmpName,
  hasSustained,
  headlineValue,
  isLegacy,
  isQuick,
  languagesOf,
  metricById,
  searchText,
  testsOf,
  toolLimit,
} from '../metrics';
import { kindsOfWork } from '../compare';
import type { BackendResult, RunIndexEntry, RunSummary, ScenarioResult } from '../types';
import { barShare, speedBar } from './bars';
import { langBadge, nameTags, testIcon, tip } from './common';
import { backendHref, runLineHtml, type RunContext } from './runs';

export type AllMeasure =
  | 'load'
  | 'peak'
  | 'burst'
  | 'recovery'
  | 'typical'
  | 'slow'
  | 'processor'
  | 'memory'
  | 'replyBytes'
  | 'requestBytes';

interface MeasureDef {
  id: AllMeasure;
  label: string;
  meaning: string;
  higher: boolean;
  value: (r: ScenarioResult) => number | null;
  format: (v: number, cores: number) => string;
}

const stat = (id: string) => (r: ScenarioResult) => metricById(id).value(r);

/** The ten measures, in the Flutter app's order (plain.dart Measure). */
export const ALL_MEASURES: MeasureDef[] = [
  { id: 'load', label: 'Replies a second', meaning: 'the main result', higher: true, value: headlineValue, format: (v) => whole(v) },
  {
    id: 'peak',
    label: 'Most replies a second, at any speed',
    meaning: 'the most replies a second it gave at any step, however slow they were',
    higher: true,
    value: stat('peak_rps'),
    format: (v) => whole(v),
  },
  {
    id: 'burst',
    label: 'Burst: replies a second',
    meaning: 'how many requests a second got an answer, some of them late, when we sent twice its peak for 10 seconds',
    higher: true,
    value: (r) => burstOkRps(r.quick),
    format: (v) => whole(v),
  },
  {
    id: 'recovery',
    label: 'Recovery after the burst',
    meaning: 'how many seconds it took to answer normally again after the burst',
    higher: false,
    value: (r) => r.quick?.recoveryS ?? null,
    format: (v) => secondsText(v),
  },
  { id: 'typical', label: 'Median reply time', meaning: 'half of all replies came back faster', higher: false, value: stat('p50_ms'), format: (v) => msText(v) },
  { id: 'slow', label: 'Reply time 99 in 100 beat', meaning: '99 of every 100 replies came back faster', higher: false, value: stat('p99_ms'), format: (v) => msText(v) },
  { id: 'processor', label: 'Processor use', meaning: 'how much of its processor cores it used', higher: false, value: stat('app_cpu'), format: (v, cores) => cpuText(v, cores) },
  { id: 'memory', label: 'Memory use', meaning: 'how much memory the framework used', higher: false, value: stat('app_mem_mb'), format: (v) => memText(v) },
  {
    id: 'replyBytes',
    label: 'Bytes a reply',
    meaning: 'how many bytes each reply took on the wire: status line, headers and body',
    higher: false,
    value: stat('bytes_in'),
    format: (v) => bytesText(v),
  },
  {
    id: 'requestBytes',
    label: 'Bytes a request',
    meaning: 'how many bytes each request took on the wire, as this framework needs it called: request line, headers and body',
    higher: false,
    value: stat('bytes_out'),
    format: (v) => bytesText(v),
  },
];

export const measureDef = (m: string): MeasureDef => ALL_MEASURES.find((d) => d.id === m) ?? ALL_MEASURES[0];

/** Its name in [run]: the result says its limit. */
export function measureTitle(m: AllMeasure, run: RunSummary): string {
  return m === 'load' ? capFirst(unitFor(run, hasSustained(run))) : measureDef(m).label;
}

/** The measures [run] has numbers for (the result always). */
export function allMeasures(run: RunSummary): AllMeasure[] {
  const results = run.backends.flatMap((b) => Object.values(b.scenarios));
  return ALL_MEASURES.filter((d) => d.id === 'load' || results.some((r) => d.value(r) !== null)).map((d) => d.id);
}

/** What [m] means, for the (i) by the picker and the text under the table. */
export function allMeasureMeaning(m: AllMeasure, run: RunSummary): string {
  if (m === 'load') {
    if (isLegacy(run)) return 'The average requests a second during the old test. Higher is better.';
    return isQuick(run)
      ? `The main result. ${rankHelp('load', run)} Higher is better.`
      : `The main result. ${measureTitle(m, run)}: the busiest rate we sent where 99 of every 100 replies came back ${sloPhrase(run)}, ${errorPhrase(run)}, and it answered at least ${keptUp(run)} of the requests. Near its limit the rate goes up in small steps, so two frameworks can land on the same number. Higher is better.`;
  }
  if (m === 'peak' || m === 'burst' || m === 'recovery') {
    return `${measureDef(m).label}: ${rankHelp(m, run)} ${m === 'recovery' ? 'Lower is better.' : 'Higher is better.'}`;
  }
  const cores = appCoreCount(run);
  const def = measureDef(m);
  const what = m === 'processor' ? `how much of its ${numberWord(cores)} processor ${cores === 1 ? 'core' : 'cores'} the framework used` : def.meaning;
  const when =
    m === 'replyBytes' || m === 'requestBytes'
      ? 'Counted by the testing tool at the result step. The same for every framework except what its own reply format or calls add. Lower is better.'
      : isLegacy(run)
        ? 'Measured during the old test, which sent the same traffic to every framework.'
        : "Measured at each framework's own top load, so not a like-for-like race. Lower is better.";
  const ms = m === 'typical' || m === 'slow' ? ' 1,000 ms is one second.' : '';
  return `${def.label}: ${what}. ${when}${ms}`;
}

/** What the overall score is, for the (i) by its column. */
export const OVERALL_MEANING =
  "One score from all four tests. In each test, a framework's result is divided by the best result in that test. The four shares are combined with a geometric mean, so one weak test pulls the score down. 100 means the best in every test. Higher is better.";

export const hasOverall = (run: RunSummary) => run.backends.some((b) => b.overall?.score != null);

/** "All results" for [measure] of [ctx]'s run: heading, run line, filters,
 * the table and what its columns mean. */
export function allPage(ctx: RunContext, measure: AllMeasure = 'load'): string {
  const run = ctx.run;
  const pageFor = (e: RunIndexEntry) => (e.id === ctx.index[0]?.id ? href('all/') : `${href('all/')}?run=${encodeURIComponent(e.id)}`);
  const tests = testsOf(run);
  const lede = `All ${run.backends.length} frameworks across the ${kindsOfWork(tests.length)}.`;
  if (!run.backends.length) return `<h1>All results</h1>${runLineHtml(ctx, pageFor)}<p>This run has no results.</p>`;
  return `<h1>All results</h1><p class="lede muted">${esc(lede)}</p>${runLineHtml(ctx, pageFor)}
<section class="all" aria-label="Every number">
${allFilters(run, measure)}
<div class="all-body">${allTable(ctx, measure)}</div>
<div class="no-match needs-js" hidden><p></p><button type="button" class="button" data-clear>Clear the filters</button></div>
</section>`;
}

function allFilters(run: RunSummary, measure: AllMeasure): string {
  const langs = languagesOf(run)
    .map(([l, n]) => [l, `${languageLabel(l)} (${n})`] as const)
    .sort((a, b) => (a[1] < b[1] ? -1 : 1));
  const kinds = (['web_server', 'framework'] as const).filter((k) => run.backends.some((b) => b.kind === k));
  const kindPicker = kinds.length
    ? `<fieldset class="kind-picker"><legend class="small">Show ${tip('all-kinds', KIND_MEANING, 'web server and framework')}</legend><div class="segments"><label><input type="radio" name="kind" value="" checked><span>All</span></label>${kinds
        .map((k) => `<label><input type="radio" name="kind" value="${k}"><span>${KIND_PLURAL[k]}</span></label>`)
        .join('')}</div></fieldset>`
    : '';
  const measures = allMeasures(run);
  const tests = testsOf(run);
  const sortOptions = [
    ...tests.map((t) => `<option value="${esc(t)}">${esc(testInfo(t).short)}</option>`),
    hasOverall(run) ? '<option value="overall">Overall score</option>' : '',
    '<option value="name">Name</option>',
  ].join('');
  // The range of the tries: only deep runs made more than one.
  const range =
    !isLegacy(run) && !isQuick(run)
      ? `<label class="check" data-range-box${measure === 'load' ? '' : ' hidden'}><input type="checkbox" data-range><span>Also show the lowest and highest try</span></label>`
      : '';
  return `<div class="filters all-filters needs-js">
<label class="field find"><span class="small">Find</span><span class="find-box">${icon('search', 20)}<input type="search" data-find placeholder="Name or language" autocomplete="off" aria-keyshortcuts="/"></span></label>
<label class="field"><span class="small">Language</span><select data-language><option value="">All languages</option>${langs
    .map(([l, label]) => `<option value="${esc(l)}">${esc(label)}</option>`)
    .join('')}</select></label>
${kindPicker}
</div>
<div class="filters all-measure needs-js">
<label class="field measure"><span class="small">What to show</span><select data-measure>${measures
    .map((m) => `<option value="${m}"${m === measure ? ' selected' : ''}>${esc(measureTitle(m, run))}</option>`)
    .join('')}</select></label>
<label class="field sort-by"><span class="small">Sort by</span><select data-sort-by>${sortOptions}</select></label>
${range}
</div>`;
}

/** The table for [measure], with what the measure means above it and the
 * columns' meanings under it. Redrawn whole when the measure changes. */
export function allTable(ctx: RunContext, measure: AllMeasure): string {
  const run = ctx.run;
  const def = measureDef(measure);
  const tests = testsOf(run);
  const cores = appCoreCount(run);
  const overall = hasOverall(run);
  // The best in each column, for the bars under the numbers.
  const most: Record<string, number> = {};
  for (const t of tests) {
    most[t] = Math.max(0, ...run.backends.map((b) => (b.scenarios[t] ? def.value(b.scenarios[t]) ?? 0 : 0)));
  }
  const topScore = Math.max(0, ...run.backends.map((b) => b.overall?.score ?? 0));
  const capped = measure === 'load' ? run.backends.filter((b) => Object.values(b.scenarios).some((r) => r.loadgenBound)).length : 0;
  const ordered = sortRows(run.backends, tests[0], def);
  const title = measureTitle(measure, run);
  return `<p class="measure-meaning small">${esc(allMeasureMeaning(measure, run))}</p>
${capped ? `<p class="note">${icon('speed', 18)}<span>${esc(cappedNote(capped, toolLimit(run)))}</span></p>` : ''}
<div class="table-box all-box">
<table class="all-table" data-measure="${measure}" data-higher="${def.higher}">
<caption>${esc(`${title}: every framework in every test`)}</caption>
<thead><tr><th scope="col" class="fw"><button type="button" class="sort" data-sort="name">Framework${icon('arrowDown', 16, 'icon sort-on')}${icon('unfold', 16, 'icon sort-off')}</button></th>${tests
    .map(
      (t, i) =>
        `<th scope="col" class="num"${i === 0 ? ` aria-sort="${def.higher ? 'descending' : 'ascending'}"` : ''}><button type="button" class="sort" data-sort="${esc(t)}">${icon(testIcon(t), 16, 'icon test-icon')}<span>${esc(testInfo(t).short)}</span>${icon('arrowDown', 16, 'icon sort-on')}${icon('unfold', 16, 'icon sort-off')}</button></th>`,
    )
    .join('')}${overall ? `<th scope="col" class="num overall"><button type="button" class="sort" data-sort="overall">Overall score${icon('arrowDown', 16, 'icon sort-on')}${icon('unfold', 16, 'icon sort-off')}</button>${tip('all-overall', OVERALL_MEANING, 'the overall score')}</th>` : ''}<th scope="col" class="cmp"><span class="visually-hidden">Compare</span></th></tr></thead>
<tbody>${ordered.map((b) => row(b, ctx, tests, def, cores, most, overall, topScore)).join('\n')}</tbody>
</table>
</div>
${meanings(run, tests, title, measure, overall)}`;
}

/** Best first in [test] (missing last), name order among equals. */
function sortRows(rows: BackendResult[], test: string | undefined, def: MeasureDef): BackendResult[] {
  const v = (b: BackendResult) => (test && b.scenarios[test] ? def.value(b.scenarios[test]) : null);
  return [...rows].sort((a, b) => {
    const x = v(a);
    const y = v(b);
    if (x === null || y === null) {
      if (x !== null) return -1;
      if (y !== null) return 1;
      return cmpName(a.name, b.name);
    }
    const c = def.higher ? y - x : x - y;
    return c !== 0 ? c : cmpName(a.name, b.name);
  });
}

function row(
  b: BackendResult,
  ctx: RunContext,
  tests: string[],
  def: MeasureDef,
  cores: number,
  most: Record<string, number>,
  overall: boolean,
  topScore: number,
): string {
  const values = tests.map((t) => (b.scenarios[t] ? def.value(b.scenarios[t]) : null));
  const score = b.overall?.score ?? null;
  const data = [
    `data-key="${esc(b.key)}"`,
    `data-name="${esc(b.name)}"`,
    `data-lang="${esc(b.language)}"`,
    `data-kind="${esc(b.kind ?? '')}"`,
    `data-q="${esc(searchText(b))}"`,
    ...tests.map((t, i) => `data-s-${esc(t)}="${values[i] === null ? '' : values[i]}"`),
    `data-s-overall="${score === null ? '' : score}"`,
  ].join(' ');
  const name = `<th scope="row" class="fw"><a class="fw-link" href="${esc(backendHref(b.key, ctx))}">${langBadge(b.key, b.language, 22)}<span class="fw-name">${nameTags(b)}</span></a></th>`;
  const cells = tests
    .map((t, i) => {
      const r = b.scenarios[t];
      const v = values[i];
      const label = esc(testInfo(t).short);
      if (!r || v === null) {
        const why = r ? 'Not measured in this test' : `Not tested in ${testInfo(t).short}`;
        return `<td class="num none" data-col="${esc(t)}" data-label="${label}"><span class="v" title="${esc(why)}" aria-label="${esc(why)}">—</span></td>`;
      }
      const capped = def.id === 'load' && r.loadgenBound;
      const text = `${def.format(v, cores)}${capped ? '+' : ''}`;
      const bar = def.higher ? speedBar(b.key, barShare(v, most[t]), capped) : '';
      const range = def.id === 'load' ? rangeText(r) : null;
      return `<td class="num" data-col="${esc(t)}" data-label="${label}"><span class="v"${capped ? ` title="+ = it hit our testing tool's limit, so it may be faster."` : ''}>${esc(text)}</span>${bar}${range ? `<span class="range small">${esc(range)}</span>` : ''}</td>`;
    })
    .join('');
  const overallCell = overall
    ? (() => {
        const o = b.overall;
        if (score === null) {
          const why = o?.missing.length ? `Not scored: no result for ${o.missing.map((id) => testInfo(id).title).join(', ')}.` : 'Not scored.';
          return `<td class="num overall none" data-col="overall" data-label="Overall score"><span class="v" title="${esc(why)}" aria-label="${esc(why)}">—</span></td>`;
        }
        const text = `${whole(score)}${o?.capped ? '+' : ''}`;
        return `<td class="num overall" data-col="overall" data-label="Overall score"><span class="v"${o?.capped ? ` title="+ = in at least one test it hit our testing tool's limit, so it may score higher."` : ''}>${esc(text)}</span>${speedBar(b.key, barShare(score, topScore), !!o?.capped)}</td>`;
      })()
    : '';
  const toggle = `<td class="cmp"><button type="button" class="cmp-toggle needs-js" data-cmp="${esc(b.key)}" aria-pressed="false" aria-label="${esc(`Compare ${b.name} with others`)}">${icon('compare', 20, 'icon off')}${icon('check', 20, 'icon on')}</button></td>`;
  return `<tr ${data}>${name}${cells}${overallCell}${toggle}</tr>`;
}

/** "21,000 to 23,500": the lowest and highest try of a deep run's result. */
function rangeText(r: ScenarioResult): string | null {
  const s = r.stats.sustainable_rps ?? r.stats.avg_rps;
  if (!s || r.reps < 2) return null;
  return whole(s.min) === whole(s.max) ? 'all tries equal' : `${whole(s.min)} to ${whole(s.max)}`;
}

function meanings(run: RunSummary, tests: string[], title: string, measure: AllMeasure, overall: boolean): string {
  const items = [
    `<dt>${esc(title)}</dt><dd>${esc(allMeasureMeaning(measure, run))}</dd>`,
    ...tests.map((t) => `<dt>${esc(testInfo(t).short)}</dt><dd>${esc(testInfo(t).what)}</dd>`),
    overall ? `<dt>Overall score</dt><dd>${esc(OVERALL_MEANING)}</dd>` : '',
    measure === 'load' && !isLegacy(run) ? `<dt>+</dt><dd>It hit our testing tool's limit, so it may be faster.</dd>` : '',
    `<dt>—</dt><dd>Not measured in that test.</dd>`,
  ].join('');
  return `<section class="meanings" aria-labelledby="all-meanings"><h2 id="all-meanings">What the columns mean</h2><dl>${items}</dl></section>`;
}

/** The page's title and description for the newest run. */
export function allMeta(ctx: RunContext): { title: string; description: string } {
  const run = ctx.run;
  const tests = testsOf(run);
  return {
    title: 'All results: every framework in every test · Backend Bench',
    description: `Every number for ${run.backends.length} backend frameworks across ${kindsOfWork(tests.length)} (${tests
      .map((t) => testInfo(t).short)
      .join(', ')}): replies a second, reply times, processor and memory, with an overall score.`,
  };
}
