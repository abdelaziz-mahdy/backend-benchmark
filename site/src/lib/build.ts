// What the pages need at build time: the run index and the newest run, read
// once per build and shared by every page.

import { loadIndex, loadSummary } from './data';
import { buildSource } from './data-fs';
import { QUESTION, rankingDescription, testInfo } from './copy';
import { rankRows, headlineValue } from './metrics';
import type { RunContext } from './render/runs';

let latest: Promise<RunContext> | null = null;

/** The newest run with the index, as the start page shows it. */
export function latestContext(): Promise<RunContext> {
  latest ??= (async () => {
    const index = await loadIndex(buildSource());
    if (!index.length) throw new Error('index.json lists no runs: run python3 bench/report/report.py first.');
    return { index, run: await loadSummary(index[0].id, buildSource()) };
  })();
  return latest;
}

/** Title and description of the ranking page for [test]. */
export function rankingMeta(ctx: RunContext, test: string, first: boolean): { title: string; description: string } {
  const rows = rankRows(ctx.run, test).filter((r) => r.result);
  const top = rows[0];
  const v = top ? headlineValue(top.result!) : null;
  const leader = top && v !== null ? { name: top.backend.name, value: v, capped: top.result!.loadgenBound } : null;
  const q = QUESTION[0].toLowerCase() + QUESTION.slice(1);
  return {
    title: first ? `${QUESTION} · Backend Bench` : `${testInfo(test).short}: ${q} · Backend Bench`,
    description: rankingDescription(ctx.run, test, leader, rows.length),
  };
}
