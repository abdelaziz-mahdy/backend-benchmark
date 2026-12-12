// The ranking ("Who's fastest"), ported from
// benchmark-app/lib/screens/views/ranking.dart. A real <table>: every
// number is in the HTML; sorting, filters, search and the compare toggles
// (scripts/ranking.ts) work on the rows' data- attributes.

import {
  KIND_MEANING,
  KIND_PLURAL,
  QUESTION,
  aboutLine,
  burstFailed,
  cappedNote,
  extrasSentence,
  featureName,
  languageLabel,
  measureText,
  rankHelp,
  rankLabel,
  sustainedText,
  testInfo,
} from '../copy';
import { href } from '../href';
import { esc } from '../html';
import { icon } from '../icons';
import {
  headlineValue,
  languagesOf,
  measureValue,
  rankMeasures,
  rankRows,
  requestExtras,
  searchText,
  testsOf,
  toolLimit,
  type Measure,
  type RankRow,
} from '../metrics';
import type { RunIndexEntry, RunSummary } from '../types';
import { barShare, speedBar } from './bars';
import { langBadge, nameTags, testIcon, tip } from './common';
import { backendHref, latestTestHref, runLineHtml, testHref, type RunContext } from './runs';

/** The start page and /test/<scenario>/: heading, run line, ranking. */
export function rankingPage(ctx: RunContext, test: string): string {
  const pageFor = (e: RunIndexEntry) =>
    e.id === ctx.index[0]?.id
      ? latestTestHref(test, e)
      : `${href('')}?run=${encodeURIComponent(e.id)}&test=${encodeURIComponent(test)}`;
  return `<h1>${esc(QUESTION)}</h1>${runLineHtml(ctx, pageFor)}${ranking(ctx, test)}`;
}

/** The kind-of-work picker, filters, the table and what its columns mean. */
export function ranking(ctx: RunContext, test: string): string {
  const run = ctx.run;
  if (!run.backends.length) return '<p>This run has no results.</p>';
  const measures = rankMeasures(run);
  const rows = rankRows(run, test, 'load');
  const tested = rows.filter((r) => r.result);
  const best = Math.max(0, ...tested.map((r) => headlineValue(r.result!) ?? 0));
  const capped = tested.filter((r) => r.result!.loadgenBound).length;
  return `<section class="ranking" aria-label="Who's fastest" data-test="${esc(test)}">
${workPicker(ctx, test)}
${filters(run, measures)}
${capped ? `<p class="note">${icon('speed', 18)}<span>${esc(cappedNote(capped, toolLimit(run)))}</span></p>` : ''}
<div class="table-box">
<table class="rank-table" data-by="load">
<caption>${esc(testInfo(test).short)}: every framework, best first by ${esc(rankLabel('load', run))}</caption>
<thead><tr><th scope="col" class="rank"><span class="visually-hidden">Place</span></th><th scope="col" class="fw">Framework</th>${measures.map((m) => head(m, run, measures.length)).join('')}<th scope="col" class="cmp"><span class="visually-hidden">Compare</span></th></tr></thead>
<tbody>${rows.map((r) => row(r, ctx, test, measures, best)).join('\n')}</tbody>
</table>
</div>
<div class="no-match needs-js" hidden><p></p><button type="button" class="button" data-clear>Clear the filters</button></div>
${meanings(run, measures)}
<p class="after-table"><a class="button" href="${href('all/')}">${icon('rows', 19)}See all results</a></p>
</section>`;
}

function workPicker(ctx: RunContext, test: string): string {
  const tests = testsOf(ctx.run);
  const info = testInfo(test);
  return `<div class="work-picker"><p class="small label" id="work-label">Kind of work</p><nav class="segments" aria-label="Kind of work">${tests
    .map((t) => {
      const on = t === test;
      return `<a href="${esc(testHref(t, ctx))}"${on ? ' aria-current="page"' : ''}>${icon(testIcon(t), 18)}<span>${esc(testInfo(t).short)}</span></a>`;
    })
    .join('')}</nav><p class="what small">${esc(info.what)}</p></div>`;
}

function filters(run: RunSummary, measures: Measure[]): string {
  const langs = languagesOf(run)
    .map(([l, n]) => [l, `${languageLabel(l)} (${n})`] as const)
    .sort((a, b) => (a[1] < b[1] ? -1 : 1));
  const kinds = (['web_server', 'framework'] as const).filter((k) => run.backends.some((b) => b.kind === k));
  const kindPicker = kinds.length
    ? `<fieldset class="kind-picker"><legend class="small">Show ${tip('kinds', KIND_MEANING, 'web server and framework')}</legend><div class="segments"><label><input type="radio" name="kind" value="" checked><span>All</span></label>${kinds
        .map((k) => `<label><input type="radio" name="kind" value="${k}"><span>${KIND_PLURAL[k]}</span></label>`)
        .join('')}</div></fieldset>`
    : '';
  const rankBy =
    measures.length > 1
      ? `<label class="field rank-by"><span class="small">Rank by</span><select data-rank-by>${measures
          .map((m) => `<option value="${m}">${esc(rankLabel(m, run))}</option>`)
          .join('')}</select></label>`
      : '';
  return `<div class="filters needs-js">
<label class="field find"><span class="small">Find</span><span class="find-box">${icon('search', 20)}<input type="search" data-find placeholder="Name or language" autocomplete="off" aria-keyshortcuts="/"></span></label>
<label class="field"><span class="small">Language</span><select data-language><option value="">All languages</option>${langs
    .map(([l, label]) => `<option value="${esc(l)}">${esc(label)}</option>`)
    .join('')}</select></label>
${rankBy}
${kindPicker}
</div>${kinds.length ? `<p class="kind-meaning small needs-js">${esc(KIND_MEANING)}</p>` : ''}`;
}

function head(m: Measure, run: RunSummary, count: number): string {
  const label = esc(rankLabel(m, run));
  const sortable = count > 1;
  const inner = sortable
    ? `<button type="button" class="sort" data-sort="${m}">${label}${icon('arrowDown', 16, 'icon sort-on')}${icon('unfold', 16, 'icon sort-off')}</button>`
    : label;
  return `<th scope="col" class="num m-${m}"${m === 'load' ? ' aria-sort="descending"' : ''}>${inner}${tip(`col-${m}`, rankHelp(m, run), rankLabel(m, run))}</th>`;
}

function cell(m: Measure, r: RankRow, best: number, run: RunSummary): string {
  const res = r.result!;
  const v = measureValue(m, res);
  const label = esc(rankLabel(m, run));
  if (m === 'load') {
    const capped = res.loadgenBound;
    return `<td class="num m-load" data-label="${label}">${speedBar(r.backend.key, barShare(v, best), capped)}<span class="v">${esc(sustainedText(v, capped))}</span></td>`;
  }
  const failed = m === 'burst' ? burstFailed(res.quick) : null;
  return `<td class="num m-${m}" data-label="${label}"><span class="v">${v === null ? '—' : esc(measureText(m, v))}</span>${failed ? `<span class="failed">${esc(failed)}</span>` : ''}</td>`;
}

function row(r: RankRow, ctx: RunContext, test: string, measures: Measure[], best: number): string {
  const b = r.backend;
  const extras = requestExtras(b, test);
  const data = [
    `data-key="${esc(b.key)}"`,
    `data-name="${esc(b.name)}"`,
    `data-lang="${esc(b.language)}"`,
    `data-kind="${esc(b.kind ?? '')}"`,
    `data-q="${esc(searchText(b))}"`,
    ...measures.map((m) => {
      const v = measureValue(m, r.result ?? undefined);
      return `data-${m}="${v === null ? '' : v}"`;
    }),
  ].join(' ');
  const chips = extras.length
    ? `<span class="chips" title="${esc(extrasSentence(extras))}">${extras.map((k) => `<span class="chip">${esc(featureName(k))}</span>`).join('')}</span>`
    : '';
  const name = `<th scope="row" class="fw"><a class="fw-link" href="${esc(backendHref(b.key, ctx))}">${langBadge(b.key, b.language, 26)}<span class="fw-text"><span class="fw-name">${nameTags(b)}</span><span class="about">${esc(aboutLine(b))}</span></span></a>${chips}</th>`;
  const toggle = `<td class="cmp"><button type="button" class="cmp-toggle needs-js" data-cmp="${esc(b.key)}" aria-pressed="false" aria-label="${esc(`Compare ${b.name} with others`)}">${icon('compare', 20, 'icon off')}${icon('check', 20, 'icon on')}</button></td>`;
  if (!r.result) {
    return `<tr class="untested" ${data}><td class="rank">–</td>${name}<td class="not-tested" colspan="${measures.length}">Not tested in ${esc(testInfo(test).short)}</td>${toggle}</tr>`;
  }
  return `<tr ${data}><td class="rank">${r.rank}</td>${name}${measures.map((m) => cell(m, r, best, ctx.run)).join('')}${toggle}</tr>`;
}

/** Each column's tip again as text, for phones, screen readers and agents. */
function meanings(run: RunSummary, measures: Measure[]): string {
  const items = measures
    .map((m) => `<dt>${esc(rankLabel(m, run))}</dt><dd>${esc(rankHelp(m, run))}</dd>`)
    .join('');
  const kinds = run.backends.some((b) => b.kind)
    ? `<dt class="no-js">Web servers and frameworks</dt><dd class="no-js">${esc(KIND_MEANING)}</dd>`
    : '';
  return `<section class="meanings" aria-labelledby="meanings-head"><h2 id="meanings-head">What the columns mean</h2><dl>${items}${kinds}</dl></section>`;
}
