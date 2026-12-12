// Compare, ported from benchmark-app/lib/screens/views/compare_view.dart
// and widgets/features_table.dart (FeaturesSideBySide): the verdict in
// words, then each test with one column per framework (the same renderers
// as the framework page, on one scale), what each one does for you and how
// each is built. Pure functions: the page script (scripts/compare.ts)
// draws them in the browser for any mix of frameworks and any run.

import {
  REPO_URL,
  aboutLine,
  builtFacts,
  capFirst,
  featureName,
  featureWord,
  joinAnd,
  languageLabel,
  measureText,
  metricMeaning,
  numberWord,
  ordinal,
  plainMetricLabel,
  plainMetricValue,
  rankHelp,
  rankLabel,
  sustainedText,
  testInfo,
  whole,
} from '../copy';
import { MAX_COMPARE, compareVerdict, leaderSentence, resultsIn } from '../compare';
import { backendColor } from '../colors';
import { FEATURE_ORDER } from '../data';
import { esc } from '../html';
import { icon } from '../icons';
import {
  METRICS,
  appCoreCount,
  byLanguage,
  headlineValue,
  isLegacy,
  isQuick,
  measureValue,
  rankMeasures,
  rankRows,
  searchText,
  sloOf,
  testsOf,
  type Metric,
} from '../metrics';
import type { BackendResult, FeatureStatus, RunSummary, ScenarioResult } from '../types';
import { barShare, speedBar } from './bars';
import { langBadge, nameTags, testIcon } from './common';
import { replyTimeBars, replyTimesLine, replyTimesTop } from './framework';
import { phaseBars, phaseChart, phaseLegend } from './phase';
import { backendHref, type RunContext } from './runs';
import { anyToolLimited, stepChart, type StepLine } from './steps';
import { colorVars, idMaker } from './svg';
import { hasField, timeSeriesChart, type TimeLine } from './timeseries';

/** Colours that stay apart on both themes, for frameworks that would
 * otherwise share their language's colour. */
const SPARE = ['#F2773A', '#7C93FF', '#2EC4A0', '#E879F9', '#D9A066', '#2FC6E0', '#B5E853', '#F472B6'];

/** Each picked framework's colour: its own, unless one picked before it
 * already has that colour. */
export function compareColors(keys: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  const used = new Set<string>();
  for (const k of keys) {
    let c = backendColor(k);
    if (used.has(c)) c = SPARE.find((s) => !used.has(s)) ?? c;
    used.add(c);
    out[k] = c;
  }
  return out;
}

// ------------------------------------------------------------- picking

/** A picked framework: its badge and name, the whole chip removes it. */
export function chipsHtml(picked: BackendResult[], colors: Record<string, string>): string {
  return picked
    .map(
      (b) =>
        `<li><button type="button" class="cmp-chip" data-remove="${esc(b.key)}" style="${colorVars(b.key, colors[b.key])}" aria-label="${esc(`Remove ${b.name}`)}">${langBadge(b.key, b.language, 26)}<span class="chip-name">${nameTags(b)}</span>${icon('close', 18)}</button></li>`,
    )
    .join('');
}

/** Every framework of the run under its language, as buttons that pick or
 * unpick; typing narrows the list (scripts/compare.ts). */
export function pickList(run: RunSummary): string {
  return byLanguage(run.backends)
    .map(
      ([lang, group]) =>
        `<li class="lang-group"><span class="lang-head"><span>${esc(languageLabel(lang))}</span></span><ul>${group
          .map(
            (b) =>
              `<li data-q="${esc(searchText(b))}"><button type="button" class="cmp-pick" data-pick="${esc(b.key)}" aria-pressed="false">${langBadge(b.key, b.language, 28)}<span class="pick-name">${nameTags(b)}</span><span class="pick-about small">${esc(aboutLine(b))}</span>${icon('check', 20, 'icon pick-on')}</button></li>`,
          )
          .join('')}</ul></li>`,
    )
    .join('');
}

/** The note for picks this view leaves out, said for what they are. */
export function setAsideNote(o: {
  setAside: string[];
  elsewhere: string[];
  nowhere: string[];
  picked: number;
  nameOf: (k: string) => string;
}): string {
  const names = (ks: string[]) => capFirst(joinAnd(ks.map(o.nameOf)));
  const out: string[] = [];
  const one = (n: number, a: string, b: string) => (n === 1 ? a : b);
  if (o.elsewhere.length) {
    const n = o.elsewhere.length;
    out.push(
      `<p>${esc(`${names(o.elsewhere)} ${one(n, 'is', 'are')} not in this run, so ${one(n, 'it is', 'they are')} set aside. ${one(n, 'It comes', 'They come')} back when you change to a run that has ${one(n, 'it', 'them')}.`)}</p>`,
    );
  }
  if (o.nowhere.length) {
    const n = o.nowhere.length;
    out.push(`<p>${esc(`No framework is called ${joinAnd(o.nowhere.map((k) => `“${k}”`)).replace(/ and (?=“[^“]*$)/, " or ")}, so ${one(n, 'that name was', 'those names were')} left out.`)}</p>`);
  }
  if (o.setAside.length) {
    const n = o.setAside.length;
    const room = MAX_COMPARE - o.picked;
    if (room <= 0) {
      out.push(
        `<p>${esc(`${names(o.setAside)} ${one(n, 'is', 'are')} set aside: Compare holds ${numberWord(MAX_COMPARE)}. Remove a pick to bring ${one(n, 'it', 'one')} back.`)}</p>`,
      );
    } else {
      const label = n === 1 ? 'Bring it back' : n <= room ? 'Bring them back' : `Bring back ${joinAnd(o.setAside.slice(0, room).map(o.nameOf))}`;
      out.push(
        `<p>${esc(`${names(o.setAside)} ${one(n, 'was', 'were')} set aside when Compare was full. There is room now${n > room ? ` for ${numberWord(room)}` : ''}.`)} <button type="button" class="text-link" data-bring-back>${esc(label)}</button></p>`,
      );
    }
  }
  return out.join('');
}

// ------------------------------------------------------------- results

/** Everything under the picker for two to four frameworks, each with its
 * own file merged in (withDetail). */
export function compareResults(ctx: RunContext, picked: BackendResult[]): string {
  const run = ctx.run;
  const keys = picked.map((b) => b.key);
  const colors = compareColors(keys);
  const tests = testsOf(run).filter((t) => picked.some((b) => b.scenarios[t]));
  const nextId = idMaker('cmp');
  const byTest = tests.map((t) => [t, resultsIn(run, t, keys)] as [string, ReturnType<typeof resultsIn>]);
  const full = Object.fromEntries(tests.map((t) => [t, resultsIn(run, t)]));
  const verdict = compareVerdict(byTest, full);
  const lines = byTest
    .map(([t, rs]) => {
      const missing = picked.filter((b) => !b.scenarios[t]).map((b) => b.name);
      const sentence = leaderSentence(rs, t, { all: full[t], missing, average: isLegacy(run) });
      return `<li>${icon(testIcon(t), 20)}<p>${esc(sentence)} <a class="text-link" href="#cmp-${esc(t)}">Details</a></p></li>`;
    })
    .join('');
  const answer = `<section class="cmp-answer" aria-labelledby="cmp-answer-h"><h2 id="cmp-answer-h">The short answer</h2><p class="answer">${esc(verdict)}</p><ul class="cmp-lines">${lines}</ul><p class="small">${esc(mainMeaning(run))}</p></section>`;
  // The phase legend once, under the first test with phases.
  const firstQuick = tests.find((t) => picked.some((b) => b.scenarios[t]?.quick));
  const sections = tests.map((t) => testSection(ctx, t, picked, colors, nextId, t === firstQuick)).join('');
  const feats = picked.some((b) => Object.keys(b.features).length)
    ? `<section class="cmp-section" aria-labelledby="cmp-feat-h"><h2 id="cmp-feat-h">What each one does for you</h2>${featuresSideBySide(picked, colors)}</section>`
    : '';
  const built = `<section class="cmp-section" aria-labelledby="cmp-built-h"><h2 id="cmp-built-h">How each one is built</h2>${builtSideBySide(run, picked, colors)}</section>`;
  return `${answer}${sections}${feats}${built}`;
}

/** What the main number is, once, under the answer. */
function mainMeaning(run: RunSummary): string {
  const label = rankLabel('load', run);
  const help = rankHelp('load', run);
  return help.startsWith(label) ? help : `${label}: ${help}`;
}

/** A framework's name over its column: badge, name, what it is. */
function colHead(ctx: RunContext, b: BackendResult): string {
  return `<div class="cmp-cell cmp-name"><a class="fw-link" href="${esc(backendHref(b.key, ctx))}">${langBadge(b.key, b.language, 28)}<span class="fw-text"><span class="fw-name">${nameTags(b)}</span><span class="about">${esc(aboutLine(b))}</span></span></a></div>`;
}

function testSection(
  ctx: RunContext,
  test: string,
  picked: BackendResult[],
  colors: Record<string, string>,
  nextId: () => string,
  withLegend: boolean,
): string {
  const run = ctx.run;
  const info = testInfo(test);
  const here = picked.filter((b) => b.scenarios[test]);
  const best = Math.max(0, ...here.map((b) => headlineValue(b.scenarios[test]) ?? 0));
  const quick = here.some((b) => b.scenarios[test].quick);
  const phaseTop = Math.max(1, ...here.flatMap((b) => phaseBars(run, b.scenarios[test]).map((p) => p.achieved)));
  const pctTop = Math.max(0, ...here.map((b) => replyTimesTop(run, b.scenarios[test])));
  const hasPct = here.some((b) => b.scenarios[test].stats.p50_ms || b.scenarios[test].stats.p99_ms);
  const all = rankRows(run, test).filter((r) => r.result);
  const others = rankMeasures(run).filter((m) => m !== 'load');
  const label = (text: string) => `<h3 class="cmp-label">${esc(text)}</h3>`;
  const cols = picked
    .map((b) => {
      const r = b.scenarios[test];
      const cells: string[] = [colHead(ctx, b)];
      if (!r) {
        cells.push(`<div class="cmp-cell cmp-main"><p class="not-tested">Not tested in ${esc(info.short)}</p></div>`);
        if (quick) cells.push('<div class="cmp-cell"></div>');
        if (hasPct) cells.push('<div class="cmp-cell"></div>');
        return `<div class="cmp-col untested">${cells.join('')}</div>`;
      }
      const v = headlineValue(r);
      const place = all.findIndex((x) => x.backend.key === b.key) + 1;
      const extra = others
        .map((m) => {
          const x = measureValue(m, r);
          const failed = m === 'burst' && (r.quick?.burstErrorRate ?? 0) >= 0.005 ? ` (${Math.round(r.quick!.burstErrorRate! * 100)}% failed)` : '';
          return `<div><dt>${esc(rankLabel(m, run))}</dt><dd>${esc(x === null ? '—' : measureText(m, x))}${esc(failed)}</dd></div>`;
        })
        .join('');
      const restarted = r.quick?.restarted ? `<p class="small error">It did not recover after the burst and had to be restarted.</p>` : '';
      cells.push(
        `<div class="cmp-cell cmp-main">${label(rankLabel('load', run))}<p class="big"><strong>${esc(sustainedText(v, r.loadgenBound))}</strong> <span class="small">${esc(isLegacy(run) ? 'a second on average' : 'a second')}</span></p>${speedBar(b.key, barShare(v, best), r.loadgenBound, colors[b.key])}<p class="small">${esc(place ? `${ordinal(place)} of ${all.length} in this test` : '')}</p>${extra ? `<dl class="cmp-dl">${extra}</dl>` : ''}${restarted}</div>`,
      );
      if (quick)
        cells.push(
          `<div class="cmp-cell">${label('What happened in each phase')}${
            r.quick ? phaseChart(run, r, { id: nextId(), subject: `${b.name}, ${info.short}`, top: phaseTop, compact: true, legend: false }) : '<p class="small">No phases were recorded.</p>'
          }</div>`,
        );
      if (hasPct) cells.push(`<div class="cmp-cell">${label('Reply times')}${replyTimeBars(run, b.key, r, pctTop, colors[b.key]) || '<p class="small">Not recorded.</p>'}</div>`);
      return `<div class="cmp-col">${cells.join('')}</div>`;
    })
    .join('');
  const rowCount = 2 + (quick ? 1 : 0) + (hasPct ? 1 : 0);
  const notes: string[] = [];
  if (quick) {
    const bars = here.filter((b) => b.scenarios[test].quick).flatMap((b) => phaseBars(run, b.scenarios[test]));
    notes.push(
      withLegend
        ? `<p class="small">Phase bars: requests a second answered, all on one scale.</p>${phaseLegend(run, bars)}`
        : '<p class="small">Phase bars: requests a second answered, all on one scale. What each phase means is under the first test.</p>',
    );
  }
  if (hasPct) notes.push(`<p class="small">Reply times: ${esc(replyTimesLine(run).replace(/^How/, 'how'))}</p>`);
  const grid = `<div class="cmp-grid" style="--n:${picked.length};--rows:${rowCount}">${cols}</div>`;
  return `<section class="cmp-test" id="cmp-${esc(test)}" aria-labelledby="cmp-${esc(test)}-h"><h2 id="cmp-${esc(test)}-h">${icon(testIcon(test), 22)}${esc(info.short)}</h2><p class="what small">${esc(info.what)}</p>${grid}<div class="cmp-notes">${notes.join('')}</div>${steps(run, test, here, colors, nextId)}${overTime(run, test, here, colors, nextId)}${numbersSideBySide(run, test, here)}</section>`;
}

/** A line per framework in its colour, under charts that draw them all. */
function lineLegend(bs: BackendResult[], colors: Record<string, string>): string {
  return `<p class="swatches line-legend small">${bs
    .map((b) => `<span class="swatch"><span class="sw line" style="${colorVars(b.key, colors[b.key])}" aria-hidden="true"></span>${esc(b.name)}</span>`)
    .join('')}</p>`;
}

function fold(title: string, sub: string | null, body: string): string {
  return `<details class="cmp-fold"><summary>${esc(title)}${icon('expand', 22, 'icon chevron')}</summary><div class="fold-body">${sub ? `<p class="small read">${esc(sub)}</p>` : ''}${body}</div></details>`;
}

/** Deep runs: every load step of each, on one chart. */
function steps(run: RunSummary, test: string, here: BackendResult[], colors: Record<string, string>, nextId: () => string): string {
  const lines: StepLine[] = here
    .filter((b) => !b.scenarios[test].quick && b.scenarios[test].steps.length)
    .map((b) => ({ key: b.key, name: b.name, steps: b.scenarios[test].steps, capped: b.scenarios[test].loadgenBound, color: colors[b.key] }));
  if (!lines.length) return '';
  const limitMs = sloOf(run).p99Ms;
  const amber = lines.some((l) => anyToolLimited(l, limitMs)) ? " Amber squares stopped at our testing tool's limit, not the framework's." : '';
  const shown = here.filter((b) => lines.some((l) => l.key === b.key));
  return `<div class="block"><h3>Requests handled at each step</h3><p class="small read">${esc(
    `Where a line leaves the dashed diagonal, that framework stopped keeping up, or our testing tool could send no more.${amber}`,
  )}</p>${stepChart(lines, { id: nextId(), mode: 'throughput', limitMs })}${lineLegend(shown, colors)}</div><div class="block"><h3>Reply time 99 in 100 beat, at each step</h3><p class="small read">${esc(
    `Above the red line is too slow; hollow points missed a limit.${amber}`,
  )}</p>${stepChart(lines, { id: nextId(), mode: 'p99', limitMs })}${lineLegend(shown, colors)}</div>`;
}

/** Processor, memory and requests over time, every framework on one chart,
 * in a fold. */
function overTime(run: RunSummary, test: string, here: BackendResult[], colors: Record<string, string>, nextId: () => string): string {
  const withTs = here.filter((b) => b.scenarios[test].timeseries.t.length);
  if (!withTs.length) return '';
  const lines: TimeLine[] = withTs.map((b) => ({ key: b.key, name: b.name, ts: b.scenarios[test].timeseries, color: colors[b.key] }));
  const cores = appCoreCount(run);
  const charts: string[] = [];
  const legend = lineLegend(withTs, colors);
  if (hasField(lines, 'app_cpu'))
    charts.push(
      `<div class="block"><h3>Processor use over time</h3><p class="small read">${esc(
        `How much of its ${numberWord(cores)} processor ${cores === 1 ? 'core' : 'cores'} each one used; 100% is ${cores === 1 ? 'that core' : 'all of them'}.`,
      )}</p>${timeSeriesChart(lines, { id: nextId(), title: 'Processor use over time', field: 'app_cpu', kind: 'percent', divideBy: cores, maxValue: 100, ceiling: 100, ceilingLabel: cores === 1 ? 'its core' : 'all its cores' })}${legend}</div>`,
    );
  if (hasField(lines, 'app_mem_mb'))
    charts.push(`<div class="block"><h3>Memory use over time</h3>${timeSeriesChart(lines, { id: nextId(), title: 'Memory use over time', field: 'app_mem_mb', kind: 'memory' })}${legend}</div>`);
  if (hasField(lines, 'rps'))
    charts.push(`<div class="block"><h3>Requests a second over time</h3>${timeSeriesChart(lines, { id: nextId(), title: 'Requests a second over time', field: 'rps', kind: 'whole' })}${legend}</div>`);
  if (hasField(lines, 'db_cpu'))
    charts.push(
      `<div class="block"><h3>Database processor use over time</h3><p class="small read">The database's processor use; 100% is one core.</p>${timeSeriesChart(lines, { id: nextId(), title: 'Database processor use over time', field: 'db_cpu', kind: 'percent' })}${legend}</div>`,
    );
  if (!charts.length) return '';
  const sub = isLegacy(run)
    ? 'The whole test; every framework ran for the same time.'
    : isQuick(run)
      ? 'The whole test, warm-up included. Each framework went through the same phases at its own rates; a line runs longer when a hold failed and a lower one was tried.'
      : 'The whole test, warm-up included. A line runs longer when its framework kept up with more steps, or when its app had to be restarted during the test.';
  return fold('Processor, memory and requests over time', sub, charts.join(''));
}

/** Metrics where a smaller or larger number is not better or worse. */
const NO_BEST = new Set(['bytes_in', 'bytes_out']);

/** Every number of the test, one column per framework, the best in each
 * row marked. */
function numbersSideBySide(run: RunSummary, test: string, here: BackendResult[]): string {
  if (here.length < 2) return '';
  const cores = appCoreCount(run);
  const rs = here.map((b) => b.scenarios[test]);
  const metrics = METRICS.filter((m) => rs.some((r) => m.value(r) !== null));
  const fmt = (m: Metric, r: ScenarioResult) => {
    const v = m.value(r);
    if (v === null) return '—';
    return m.id === 'sustainable_rps' && r.loadgenBound ? `${whole(v)}+` : plainMetricValue(m, v, cores);
  };
  const head = `<tr><th scope="col"><span class="visually-hidden">Number</span></th>${here.map((b) => `<th scope="col" class="num">${langBadge(b.key, b.language, 20)} ${esc(b.name)}</th>`).join('')}</tr>`;
  const body = metrics
    .map((m) => {
      const values = rs.map((r) => m.value(r));
      const known = values.filter((v): v is number => v !== null);
      const best = NO_BEST.has(m.id) || known.length < 2 || new Set(known.map((v) => fmt(m, rs[values.indexOf(v)]))).size < 2 ? null : m.higherIsBetter ? Math.max(...known) : Math.min(...known);
      const label = plainMetricLabel(m.id, run);
      const meaning = metricMeaning(m.id, run);
      const said = meaning === label || meaning === plainMetricLabel(m.id) ? '' : `<span class="meaning">${esc(meaning)}</span>`;
      const cells = rs
        .map((r, i) => {
          const text = fmt(m, r);
          const top = best !== null && values[i] === best;
          return `<td class="num" data-label="${esc(here[i].name)}">${top ? `<strong class="best">${esc(text)}<span class="visually-hidden"> (best)</span></strong>` : esc(text)}</td>`;
        })
        .join('');
      return `<tr><th scope="row">${esc(label)}${said}</th>${cells}</tr>`;
    })
    .join('');
  const sub = isLegacy(run)
    ? 'The old test sent every framework the same traffic. The best in each row is in bold.'
    : 'Each one at its own result, so only the first rows are a race. The best in each row is in bold.';
  return fold('Every number side by side', sub, `<div class="table-box"><table class="cmp-numbers"><thead>${head}</thead><tbody>${body}</tbody></table></div>`);
}

const STATUS: Record<FeatureStatus, { text: string; cls: string }> = {
  used: { text: 'Used', cls: 'used' },
  built_in: { text: 'Built in', cls: 'built' },
  none: { text: 'Not included', cls: 'none' },
};

/** Features side by side: the rows where they differ first; the rows
 * where they agree behind "Show all"; the ones none has, in one line. */
export function featuresSideBySide(bs: BackendResult[], colors: Record<string, string>): string {
  const of = (b: BackendResult, k: string): FeatureStatus => b.features[k]?.status ?? 'none';
  const rows = FEATURE_ORDER.filter((k) => bs.some((b) => of(b, k) !== 'none'));
  const nobody = FEATURE_ORDER.filter((k) => !rows.includes(k));
  const differ = rows.filter((k) => new Set(bs.map((b) => of(b, k))).size > 1);
  const same = rows.filter((k) => !differ.includes(k));
  const row = (k: string, hidden: boolean) =>
    `<tr${hidden ? ' class="same" hidden' : ''}><th scope="row">${esc(featureName(k))}</th>${bs
      .map((b) => {
        const st = STATUS[of(b, k)];
        const s = st.cls === 'used' && b.features[k]?.scope?.length ? { ...st, text: 'Real-app test' } : st;
        const note = b.features[k]?.note;
        const mark = s.cls === 'used' ? icon('check', 18) : s.cls === 'built' ? '<span class="ring" aria-hidden="true"></span>' : '';
        return `<td class="feat ${s.cls}" data-label="${esc(b.name)}"${note ? ` title="${esc(note)}"` : ''}>${mark}<span>${esc(s.text)}</span></td>`;
      })
      .join('')}</tr>`;
  const head = `<tr><th scope="col"><span class="visually-hidden">Feature</span></th>${bs
    .map((b) => `<th scope="col" style="${colorVars(b.key, colors[b.key])}">${langBadge(b.key, b.language, 20)} ${esc(b.name)}</th>`)
    .join('')}</tr>`;
  const lead = differ.length
    ? `${capFirst(numberWord(differ.length))} ${differ.length === 1 ? 'feature differs' : 'features differ'}${same.length ? `; ${numberWord(same.length)} more ${same.length === 1 ? 'is' : 'are'} the same for all of them` : ''}.`
    : 'They do the same things for you.';
  const toggle =
    differ.length && same.length
      ? `<button type="button" class="button" data-show-same aria-expanded="false" data-more="${esc(`Show all ${rows.length} features`)}" data-less="Show only the differences">Show all ${rows.length} features</button>`
      : '';
  return `<p class="small">${esc(lead)}</p><div class="table-box"><table class="cmp-features"><thead>${head}</thead><tbody>${differ
    .map((k) => row(k, false))
    .join('')}${same.map((k) => row(k, differ.length > 0)).join('')}</tbody></table></div>${toggle ? `<p class="after-table">${toggle}</p>` : ''}${
    nobody.length ? `<p class="small">None of them includes: ${esc(nobody.map(featureWord).join(', '))}.</p>` : ''
  }<p class="small">Used: runs on every request here. Real-app test: runs only in that test. Built in: the framework has it, this app leaves it off.</p>`;
}

/** How each is built, the same labels as the framework page's card. */
function builtSideBySide(run: RunSummary, bs: BackendResult[], colors: Record<string, string>): string {
  const facts = bs.map(builtFacts);
  const labels = facts[0].map(([k]) => k);
  const head = `<tr><th scope="col"><span class="visually-hidden">Detail</span></th>${bs
    .map((b) => `<th scope="col" style="${colorVars(b.key, colors[b.key])}">${langBadge(b.key, b.language, 20)} ${esc(b.name)}</th>`)
    .join('')}</tr>`;
  const rows = labels
    .map((label, i) => {
      if (facts.every((f) => f[i][1] === null)) return '';
      return `<tr><th scope="row">${esc(label)}</th>${bs.map((b, j) => `<td data-label="${esc(b.name)}">${esc(facts[j][i][1] ?? '—')}</td>`).join('')}</tr>`;
    })
    .join('');
  const sha = run.dirty ? null : run.gitSha;
  const code = `<tr><th scope="row">Code</th>${bs
    .map((b) => {
      if (!b.path) return `<td data-label="${esc(b.name)}">No longer in the project</td>`;
      const url = `${REPO_URL}/tree/${sha ?? 'main'}/backends/${b.path}`;
      return `<td data-label="${esc(b.name)}"><a class="text-link" href="${esc(url)}" target="_blank" rel="noopener">Code on GitHub${icon('openInNew', 15)}</a></td>`;
    })
    .join('')}</tr>`;
  const today = bs.filter((b) => b.implementationFrom === 'manifest').map((b) => b.name);
  return `<div class="table-box"><table class="cmp-built"><thead>${head}</thead><tbody>${rows}${code}</tbody></table></div>${
    today.length ? `<p class="small">${esc(`How ${joinAnd(today)} ${today.length === 1 ? 'is' : 'are'} built comes from today's code: this run did not record it.`)}</p>` : ''
  }`;
}

/** With JavaScript off: what Compare is, and every framework's own page. */
export function noScriptList(ctx: RunContext): string {
  return `<p>Compare draws the frameworks you pick side by side, so it needs JavaScript. Every number is also on each framework's own page:</p><ul class="fw-list">${byLanguage(ctx.run.backends)
    .map(
      ([lang, group]) =>
        `<li class="lang-group"><span class="lang-head">${langBadge(group[0].key, lang, 20)}<span>${esc(languageLabel(lang))}</span></span><ul>${group
          .map((b) => `<li><a href="${esc(backendHref(b.key, ctx))}">${esc(b.name)}</a></li>`)
          .join('')}</ul></li>`,
    )
    .join('')}</ul>`;
}

