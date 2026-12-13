// One framework's page, ported from benchmark-app/lib/screens/views/
// one_framework.dart and framework_charts.dart: a picker, its name and
// version, Copy a link and Compare with…, where it ranks in each test,
// the details of each test (the first open), what it does for you and how
// it is built.

import {
  REPO_URL,
  aboutLine,
  linkHost,
  builtFacts,
  capFirst,
  featureName,
  joinAnd,
  languageLabel,
  longDate,
  measureText,
  metricMeaning,
  msText,
  numberWord,
  ordinal,
  plainMetricLabel,
  plainMetricValue,
  rankHelp,
  rankLabel,
  runLabel,
  sustainedText,
  testInfo,
  unitFor,
  versionLine,
  whole,
} from '../copy';
import { FEATURE_ORDER } from '../data';
import { esc } from '../html';
import { icon } from '../icons';
import {
  METRICS,
  appCoreCount,
  byLanguage,
  isLegacy,
  measureValue,
  param,
  rankMeasures,
  rankRows,
  searchText,
  sloOf,
  testsOf,
} from '../metrics';
import type { BackendResult, HistoryHeadlines, RunIndexEntry, RunSummary, ScenarioResult } from '../types';
import { langBadge, nameTags, testIcon, tip } from './common';
import { historyChart } from './history';
import { phaseChart, phaseMarks, recoveryLine } from './phase';
import { backendHref, compareHref, defaultTest, entryOf, runLineHtml, testHref, type RunContext } from './runs';
import { anyToolLimited, stepChart, type StepLine } from './steps';
import { colorVars, idMaker } from './svg';
import { hasField, timeSeriesChart, type TimeLine } from './timeseries';

export interface FrameworkContext extends RunContext {
  /** The framework, with its own file merged in (steps, time series). */
  backend: BackendResult;
  history: HistoryHeadlines;
}

/** The whole page body. */
export function frameworkPage(f: FrameworkContext): string {
  const b = f.backend;
  const about = [aboutLine(b), versionLine(b)].filter(Boolean).join(' · ');
  const nextId = idMaker(`c-${b.key}`);
  const tests = testsOf(f.run).filter((t) => b.scenarios[t]);
  return `<p class="back"><a class="text-link" href="${esc(testHref(defaultTest(f.run), f))}">${icon('arrowBack', 18)}Who's fastest</a></p>${picker(f)}
<header class="fw-head">
<h1>${langBadge(b.key, b.language, 36)}<span class="fw-title">${nameTags(b)}</span></h1>
<p class="about">${esc(about)}${b.homepage ? ` · <a class="text-link" href="${esc(b.homepage)}">${esc(linkHost(b.homepage))}</a>` : ''}</p>
${runLineHtml(f, (e) => backendHref(b.key, { ...f, run: { ...f.run, id: e.id } }), (e) => e.backends.includes(b.key))}
<p class="actions"><button type="button" class="button needs-js" data-copy-link>${icon('link', 19)}<span>Copy a link</span></button><a class="button primary" href="${esc(compareHref([b.key], f))}">${icon('compare', 19)}Compare with…</a></p>
</header>
<section aria-labelledby="ranks-head"><h2 id="ranks-head">How it ranks</h2>${rankTable(f)}</section>
<section aria-labelledby="details-head"><h2 id="details-head">Test details</h2><p class="small">${esc(detailsLine(f))}</p>${
    tests.length ? tests.map((t, i) => testDetails(f, t, i === 0, nextId)).join('') : `<p>${esc(capFirst(b.name))} has no results in this run.</p>`
  }</section>
${b.features && Object.keys(b.features).length ? `<section aria-labelledby="features-head"><h2 id="features-head">What it does for you</h2>${features(b)}</section>` : ''}
<section aria-labelledby="built-head"><h2 id="built-head">How it is built</h2>${implementation(f)}</section>`;
}

function detailsLine(f: FrameworkContext): string {
  if (f.run.methodology.endsWith('-quick')) return 'Each phase of the test, processor and memory over time, reply times, every number and its history.';
  if (isLegacy(f.run)) return 'Reply times, processor and memory over time, every number and its history.';
  return 'Every step of the load, reply times, processor and memory over time, every number and its history.';
}

/** Every framework of the run, under its language, as links. With
 * JavaScript, typing narrows the list. */
function picker(f: FrameworkContext): string {
  const groups = byLanguage(f.run.backends)
    .map(
      ([lang, group]) =>
        `<li class="lang-group"><span class="lang-head">${langBadge(group[0].key, lang, 20)}<span>${esc(languageLabel(lang))}</span></span><ul>${group
          .map(
            (x) =>
              `<li data-q="${esc(searchText(x))}"><a href="${esc(backendHref(x.key, f))}"${x.key === f.backend.key ? ' aria-current="page"' : ''}>${esc(x.name)}</a></li>`,
          )
          .join('')}</ul></li>`,
    )
    .join('');
  return `<details class="fw-picker"><summary class="button">${icon('search', 19)}Choose another framework</summary><div class="fw-menu"><label class="field needs-js"><span class="visually-hidden">Find a framework</span><span class="find-box">${icon('search', 20)}<input type="search" data-fw-find placeholder="Name or language" autocomplete="off"></span></label><ul class="fw-list">${groups}</ul></div></details>`;
}

/** Where it ranks in each test, with its numbers. */
function rankTable(f: FrameworkContext): string {
  const b = f.backend;
  const run = f.run;
  const tests = testsOf(run);
  const measures = rankMeasures(run);
  const rows = tests.filter((t) => b.scenarios[t]);
  if (!rows.length) return `<p>${esc(capFirst(b.name))} has no results in this run.</p>`;
  const missing = tests.filter((t) => !b.scenarios[t]).map((t) => testInfo(t).short);
  const body = rows
    .map((t) => {
      const all = rankRows(run, t).filter((r) => r.result);
      const i = all.findIndex((r) => r.backend.key === b.key);
      const r = b.scenarios[t];
      const cells = measures
        .map((m) => {
          const v = measureValue(m, r);
          const text = m === 'load' ? sustainedText(v, r.loadgenBound) : v === null ? '—' : measureText(m, v);
          const failed = m === 'burst' && (r.quick?.burstErrorRate ?? 0) >= 0.005 ? `<span class="failed">${Math.round((r.quick!.burstErrorRate ?? 0) * 100)}% failed</span>` : '';
          return `<td class="num m-${m}" data-label="${esc(rankLabel(m, run))}"><span class="v">${esc(text)}</span>${failed}</td>`;
        })
        .join('');
      return `<tr><th scope="row">${icon(testIcon(t), 18)}${esc(testInfo(t).short)}</th><td class="num place">${esc(i < 0 ? 'Storage test' : `${ordinal(i + 1)} of ${all.length}`)}</td>${cells}</tr>`;
    })
    .join('');
  const heads = measures.map((m) => `<th scope="col" class="num">${esc(rankLabel(m, run))}${tip(`fw-${m}`, rankHelp(m, run), rankLabel(m, run))}</th>`).join('');
  return `<div class="table-box"><table class="fw-ranks"><thead><tr><th scope="col">Kind of work</th><th scope="col" class="num">Place</th>${heads}</tr></thead><tbody>${body}</tbody></table></div>${
    missing.length ? `<p class="small">Not measured: ${esc(joinAnd(missing))}.</p>` : ''
  }`;
}

/** One test's details in a fold: phases or steps, reply times, over time,
 * every number, history. */
function testDetails(f: FrameworkContext, test: string, open: boolean, nextId: () => string): string {
  const b = f.backend;
  const run = f.run;
  const r = b.scenarios[test];
  const info = testInfo(test);
  const subject = `${b.name}, ${info.short}`;
  const blocks: string[] = [];
  if (r.quick) {
    blocks.push(block('What happened in each phase', 'Bars: requests a second it answered.', phaseChart(run, r, { id: nextId(), subject, steps: 'tap' })));
    const rec = recoveryLine(r);
    if (rec) blocks.push(`<p>${esc(rec)}</p>`);
  } else if (r.steps.length) {
    const limitMs = sloOf(run).p99Ms;
    const line: StepLine = { key: b.key, name: b.name, steps: r.steps, capped: r.loadgenBound };
    const amber = anyToolLimited(line, limitMs) ? " Amber squares stopped at our testing tool's limit, not the framework's." : '';
    const oneTry = r.reps > 1 ? ` From one of the ${numberWord(r.reps)} tries, so its numbers can differ a little from the table above.` : '';
    const sustainable = r.stats.sustainable_rps?.median ?? null;
    blocks.push(
      block(
        'Requests handled at each step',
        `The dashed line is "handled everything it was asked". Where the line drops below it, the framework stopped keeping up. Hollow points missed a limit.${amber}${oneTry}`,
        stepChart([line], { id: nextId(), mode: 'throughput', limitMs, sustainable, capped: r.loadgenBound }),
      ),
      block(
        'Reply time 99 in 100 beat, at each step',
        `99 of every 100 replies were faster than this. Above the red line is too slow.${oneTry}${amber}`,
        stepChart([line], { id: nextId(), mode: 'p99', limitMs, sustainable, capped: r.loadgenBound }),
      ),
    );
  }
  blocks.push(percentiles(f, r));
  blocks.push(...overTime(f, r, nextId));
  blocks.push(block('All numbers from this test', r.reps > 1 ? `The middle of ${numberWord(r.reps)} tries, with the lowest and highest try after it.` : null, allNumbers(f, r)));
  if (r.fromRun) blocks.push(`<p class="small">Measured on ${esc(longDate(r.fromRun.split('_')[0]))}.</p>`);
  blocks.push(history(f, test, nextId));
  const v = measureValue('load', r);
  return `<details class="test-details" id="test-${esc(test)}"${open ? ' open' : ''}><summary><span class="t-name">${icon(testIcon(test), 20)}${esc(info.short)}</span><span class="t-sum">${esc(sustainedText(v, r.loadgenBound))} ${esc(isLegacy(run) ? 'a second on average' : 'a second')}</span>${icon('expand', 22, 'icon chevron')}</summary><div class="t-body"><p class="what small">${esc(info.what)}</p>${blocks.join('')}</div></details>`;
}

function block(title: string, subtitle: string | null, body: string): string {
  return `<div class="block"><h3>${esc(title)}</h3>${subtitle ? `<p class="small">${esc(subtitle)}</p>` : ''}${body}</div>`;
}

/** Reply time percentiles as bars, with the reply-time limit marked. */
function percentiles(f: FrameworkContext, r: ScenarioResult): string {
  const bars = replyTimeBars(f.run, f.backend.key, r);
  return bars ? block('Reply times', replyTimesLine(f.run), bars) : '';
}

/** What the reply-time bars show, in one line. */
export function replyTimesLine(run: RunSummary): string {
  const legacy = isLegacy(run);
  const limit = legacy ? null : sloOf(run).p99Ms;
  return `How fast replies came back ${legacy ? 'during the old test' : 'at its result'}: half of them were faster than the first bar, and so on.${limit === null ? '' : ` The red mark is the ${msText(limit)} limit.`}`;
}

const PCT_IDS = ['p50_ms', 'p90_ms', 'p99_ms', 'p999_ms'];

/** The longest bar [r] draws, so bars side by side (Compare) share a scale. */
export function replyTimesTop(run: RunSummary, r: ScenarioResult): number {
  const limit = isLegacy(run) ? 0 : sloOf(run).p99Ms;
  return Math.max(limit, ...PCT_IDS.filter((id) => r.stats[id]).map((id) => r.stats[id].median));
}

/** The reply-time bars of [r] in [key]'s colour, the limit marked; [top]
 * sets a shared scale. Empty when no reply time was recorded. */
export function replyTimeBars(run: RunSummary, key: string, r: ScenarioResult, top?: number, color?: string): string {
  const ids = PCT_IDS.filter((id) => r.stats[id]);
  if (!ids.length) return '';
  const values = ids.map((id) => r.stats[id].median);
  const limit = isLegacy(run) ? null : sloOf(run).p99Ms;
  const max = (top ?? Math.max(limit ?? 0, ...values)) * 1.15 || 1;
  const rows = ids
    .map((id, i) => {
      const w = ((values[i] / max) * 100).toFixed(1);
      return `<div class="pct-row"><span class="small">${esc(plainMetricLabel(id))}</span><span class="pct-track" aria-hidden="true"><span class="pct-fill" style="${colorVars(key, color)};width:${w}%"></span>${
        limit !== null ? `<span class="pct-limit" style="left:${((limit / max) * 100).toFixed(1)}%"></span>` : ''
      }</span><span class="num">${esc(msText(values[i]))}</span></div>`;
    })
    .join('');
  return `<div class="pcts">${rows}</div>`;
}

function overTime(f: FrameworkContext, r: ScenarioResult, nextId: () => string): string[] {
  const ts = r.timeseries;
  if (!ts.t.length) return [];
  const b = f.backend;
  const lines: TimeLine[] = [{ key: b.key, name: b.name, ts }];
  const cores = appCoreCount(f.run);
  const seconds = param(f.run, 'step_seconds');
  const marks = phaseMarks(r);
  const out: string[] = [];
  if (hasField(lines, 'rps')) out.push(block('Requests a second over time', null, timeSeriesChart(lines, { id: nextId(), title: 'Requests a second over time', field: 'rps', kind: 'whole', marks })));
  if (hasField(lines, 'app_cpu'))
    out.push(
      block(
        'Processor use over time',
        `How much of its ${numberWord(cores)} processor ${cores === 1 ? 'core' : 'cores'} it used. 100% is ${cores === 1 ? 'that core' : 'all of them'}.${seconds !== null ? ` Each step lasted ${whole(seconds)} seconds.` : ''}`,
        timeSeriesChart(lines, {
          id: nextId(),
          title: 'Processor use over time',
          field: 'app_cpu',
          kind: 'percent',
          divideBy: cores,
          maxValue: 100,
          ceiling: 100,
          ceilingLabel: cores === 1 ? 'its core' : 'all its cores',
          marks,
        }),
      ),
    );
  if (hasField(lines, 'app_mem_mb'))
    out.push(
      block(
        'Memory use over time',
        r.phases.length ? 'The whole test, warm-up included; lines mark each phase.' : 'The whole test, warm-up included.',
        timeSeriesChart(lines, { id: nextId(), title: 'Memory use over time', field: 'app_mem_mb', kind: 'memory', marks }),
      ),
    );
  return out;
}

/** Every number the test recorded, in plain words, with the range of tries. */
function allNumbers(f: FrameworkContext, r: ScenarioResult): string {
  const cores = appCoreCount(f.run);
  const rows = METRICS.filter((m) => m.value(r) !== null)
    .map((m) => {
      const v = m.value(r)!;
      const shown = m.id === 'sustainable_rps' && r.loadgenBound ? `${whole(v)}+` : plainMetricValue(m, v, cores);
      const s = r.stats[m.id];
      const range =
        s && r.reps > 1 && plainMetricValue(m, s.min, cores) !== plainMetricValue(m, s.max, cores)
          ? `<span class="range">${esc(plainMetricValue(m, s.min, cores))} to ${esc(plainMetricValue(m, s.max, cores))}</span>`
          : '';
      const label = plainMetricLabel(m.id, f.run);
      const meaning = metricMeaning(m.id, f.run);
      // A meaning that only repeats the name is left out.
      const said = meaning === label || meaning === plainMetricLabel(m.id) ? '' : `<span class="meaning">${esc(meaning)}</span>`;
      return `<tr><th scope="row">${esc(label)}${said}</th><td class="num"><strong>${esc(shown)}</strong>${range}</td></tr>`;
    })
    .join('');
  return `<table class="all-numbers"><tbody>${rows}</tbody></table>`;
}

/** Runs on the same computer with the same method, oldest first. */
export function historyRuns(index: RunIndexEntry[], entry: RunIndexEntry): RunIndexEntry[] {
  const group = `${entry.machine.slug}|${entry.methodology}`;
  return index
    .filter((e) => e.kind !== 'latest' && `${e.machine.slug}|${e.methodology}` === group)
    .sort((a, b) => ((a.date ?? '') < (b.date ?? '') ? -1 : (a.date ?? '') > (b.date ?? '') ? 1 : 0));
}

/** "12 December 2026", with "(run 2)" where a date repeats. */
export function runDates(runs: RunIndexEntry[]): string[] {
  const dates = runs.map((r) => longDate(r.date));
  const seen: Record<string, number> = {};
  return dates.map((d) => {
    if (dates.filter((x) => x === d).length < 2) return d;
    seen[d] = (seen[d] ?? 0) + 1;
    return `${d} (run ${seen[d]})`;
  });
}

function history(f: FrameworkContext, test: string, nextId: () => string): string {
  const b = f.backend;
  const entry = entryOf(f);
  if (!entry) return '';
  const metric = Object.values(b.scenarios).some((r) => r.stats.sustainable_rps) ? 'sustainable_rps' : 'avg_rps';
  const runs = historyRuns(f.index, entry).filter((e) => f.history[e.id]?.[b.key]?.[test]?.[metric] !== undefined);
  if (runs.length < 2) {
    const text = !runs.length
      ? `No earlier runs of ${b.name} with this method on this computer.`
      : entry.kind === 'legacy' || isLegacy(f.run)
        ? 'The old method ran once; newer runs use a different method, so they are not mixed in here.'
        : `Only one run of ${b.name} with this method on this computer so far; later runs will show up here.`;
    return block('History', null, `<p class="small">${esc(text)}</p>`);
  }
  const unit = unitFor(f.run, metric === 'sustainable_rps');
  return block(
    'History',
    `Every run of ${b.name} on ${entry.machine.cpu} with the same method, in ${unit}.`,
    historyChart(
      [{ key: b.key, name: b.name, values: runs.map((e) => f.history[e.id][b.key][test][metric]), versions: runs.map((e) => e.versions[b.key] ?? null) }],
      { id: nextId(), title: `History of ${b.name}, ${testInfo(test).short}`, labels: runDates(runs), format: whole, valueName: capFirst(unit) },
    ),
  );
}

/** What it does for you: used on every request, built in but off, and
 * (in one line) not included. */
function features(b: BackendResult): string {
  const f = b.features;
  const keys = (s: string) => FEATURE_ORDER.filter((k) => f[k]?.status === s && (s !== 'used' || !f[k].scope?.length));
  const scoped = FEATURE_ORDER.filter((k) => f[k]?.status === 'used' && f[k].scope?.length);
  const group = (title: string, ks: string[]) =>
    ks.length
      ? `<h3>${esc(title)}</h3><table class="features"><tbody>${ks
          .map((k) => {
            const ft = f[k];
            const docs = ft.source && /^https?:\/\//.test(ft.source) ? `<a class="text-link" href="${esc(ft.source)}" target="_blank" rel="noopener" aria-label="${esc(`Docs for ${featureName(k)}`)}">Docs${icon('openInNew', 15)}</a>` : '';
            return `<tr><th scope="row">${esc(featureName(k))}</th><td class="small">${esc(ft.note ?? '')}</td><td class="docs">${docs}</td></tr>`;
          })
          .join('')}</tbody></table>`
      : '';
  const none = keys('none');
  return `${group('Used on every request here', keys('used'))}${group('Used in the Everyday use test only', scoped)}${group('Built in, left off in this app', keys('built_in'))}${
    none.length ? `<h3>Not included</h3><p class="small">${esc(none.map(featureName).join(', '))}</p>` : ''
  }`;
}

/** The fact sheet: server, concurrency, database access, code links. */
function implementation(f: FrameworkContext): string {
  const b = f.backend;
  const source = b.path ? `${REPO_URL}/tree/main/backends/${b.path}` : null;
  const atSha = !f.run.dirty && b.path && f.run.gitSha ? `${REPO_URL}/tree/${f.run.gitSha}/backends/${b.path}` : null;
  const link = (url: string, label: string) => `<a class="text-link" href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}${icon('openInNew', 15)}</a>`;
  const facts = builtFacts(b)
    .filter((x): x is [string, string] => x[1] !== null)
    .map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`)
    .join('');
  const code = source ? `${link(source, 'Code on GitHub')}${atSha ? ` ${link(atSha, 'Code at the time of this run')}` : ''}` : 'No longer in the project';
  return `<div class="card built"><p class="card-head">${langBadge(b.key, b.language, 24)}<strong>How ${esc(b.name)} is built</strong></p>${
    b.implementation ? '' : '<p class="small">How it is built was not recorded for this framework. Its code shows how it is run.</p>'
  }<dl class="facts">${facts}<div><dt>Code</dt><dd>${code}</dd></div></dl>${b.notes ? `<p class="notes">${esc(b.notes)}</p>` : ''}${
    b.implementationFrom === 'manifest' ? `<p class="small">These details come from today's code: this run did not record them.</p>` : ''
  }</div>`;
}

/** A framework that is not in the run on screen: say so, and list the
 * runs that have it. */
export function notInRunPage(key: string, name: string, ctx: RunContext): string {
  const runs = ctx.index.filter((e) => e.backends.includes(key));
  return `<h1>${esc(name)}</h1><p class="lede muted">${esc(capFirst(name))} was not part of this run. Pick another framework, or one of the runs that measured it.</p>${
    runs.length
      ? `<h2 class="run-links-h">Runs with ${esc(name)}</h2><ul class="run-links">${runs
          .map((e) => `<li><a href="${esc(backendHref(key, { ...ctx, run: { ...ctx.run, id: e.id } }))}">${esc(runLabel(e, ctx.index[0]))}</a></li>`)
          .join('')}</ul>`
      : ''
  }${picker({ ...ctx, backend: { key, name } as BackendResult, history: {} })}`;
}

