// Which run a page shows and how its links keep it: the latest run's pages
// are built ahead of time; any other run is the same page with ?run=<id>,
// drawn in the browser from the same renderers.

import { olderRunNote, runDetail, runLabel, runLine } from '../copy';
import { href } from '../href';
import { esc } from '../html';
import { icon } from '../icons';
import { closestTest, orderTests, testsOf } from '../metrics';
import type { RunIndexEntry, RunSummary } from '../types';

export interface RunContext {
  /** Every run, newest first (index.json). */
  index: RunIndexEntry[];
  run: RunSummary;
}

export const newestOf = (ctx: RunContext) => ctx.index[0];
export const entryOf = (ctx: RunContext) => ctx.index.find((e) => e.id === ctx.run.id);
export const isNewest = (ctx: RunContext) => ctx.run.id === ctx.index[0]?.id;

/** "?run=<id>" for a run other than the newest, else "". */
export function runQuery(ctx: RunContext): string {
  return isNewest(ctx) ? '' : `?run=${encodeURIComponent(ctx.run.id)}`;
}

/** The first test of a run: the start page's. */
export const defaultTest = (run: RunSummary) => testsOf(run)[0] ?? 'db_mixed';

/** The newest run's ranking closest to [test]: its own page, or the start
 * page for the first test (and for a test the newest run does not have). */
export function latestTestHref(test: string, newest: RunIndexEntry): string {
  const tests = orderTests(newest.scenarios);
  const near = closestTest(test, tests);
  return near === null || near === tests[0] ? href('') : href(`test/${near}/`);
}

/** The ranking of [test]: its own page for the newest run, else the start
 * page with the run and test asked for. */
export function testHref(test: string, ctx: RunContext): string {
  if (isNewest(ctx)) return latestTestHref(test, ctx.index[0]);
  return `${href('')}?run=${encodeURIComponent(ctx.run.id)}&test=${encodeURIComponent(test)}`;
}

/** Compare with [keys] picked, in the same run. */
export function compareHref(keys: string[], ctx: RunContext): string {
  const q = runQuery(ctx);
  return `${href('compare/')}?k=${keys.map(encodeURIComponent).join(',')}${q ? `&${q.slice(1)}` : ''}`;
}

/** A framework's own page, in the same run. */
export const backendHref = (key: string, ctx: RunContext) => href(`backend/${key}/`) + runQuery(ctx);

/** The line under the heading: the method, date and cores, then Change
 * run (as links that keep this page) and How we test. Change run lists every
 * run, or with [listed] only the runs it keeps (a framework's page: the runs
 * that measured it), and always the run shown. */
export function runLineHtml(
  ctx: RunContext,
  pageFor: (e: RunIndexEntry) => string,
  listed: (e: RunIndexEntry) => boolean = () => true,
): string {
  const entry = entryOf(ctx);
  const newest = newestOf(ctx);
  const items = ctx.index
    .filter((e) => e.id === ctx.run.id || listed(e))
    .map((e) => {
      const on = e.id === ctx.run.id;
      return `<li><a href="${esc(pageFor(e))}"${on ? ' aria-current="true"' : ''}><span class="run-name">${esc(runLabel(e, newest))}</span><span class="run-detail">${esc(runDetail(e))}${e.dirty ? '<br>Made from code with changes not yet saved' : ''}</span>${on ? icon('check', 18, 'icon run-on') : ''}</a></li>`;
    })
    .join('');
  const note = isNewest(ctx) || !entry
    ? ''
    : `<p class="older-note"><strong>${esc(olderRunNote(entry))}</strong> <a class="text-link" href="${esc(pageFor(newest))}">Back to the latest results</a></p>`;
  return `<div class="run-line"><p class="small">${icon('calendar', 16)} ${esc(runLine(ctx.run, entry, newest))}</p><details class="run-picker"><summary class="text-link">Change run${icon('expand', 18)}</summary><div class="run-menu"><p class="small">Show the results of</p><ul>${items}</ul><p><a href="${href('method/')}">How this run was made</a></p></div></details><a class="text-link" href="${href('method/')}">How we test</a></div><p class="run-status" role="status" aria-live="polite"></p>${note}`;
}
