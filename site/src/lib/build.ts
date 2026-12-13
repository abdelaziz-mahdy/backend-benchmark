// What the pages need at build time: the run index, the newest run and the
// history, each read once per build and shared by every page.

import { findBackend, loadBackend, loadHistory, loadIndex, loadSummary, withDetail } from './data';
import { buildSource } from './data-fs';
import { QUESTION, aboutLine, ordinal, rankingDescription, sustainedText, testInfo } from './copy';
import { headlineValue, rankRows, testsOf } from './metrics';
import type { FrameworkContext } from './render/framework';
import type { RunContext } from './render/runs';
import type { HistoryHeadlines } from './types';

let latest: Promise<RunContext> | null = null;
let historyP: Promise<HistoryHeadlines> | null = null;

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

/** Every run's headline numbers (history.json), read once per build. */
export function buildHistory(): Promise<HistoryHeadlines> {
  historyP ??= loadHistory(buildSource());
  return historyP;
}

/** Every framework that any run measured, with the name it last had, so
 * links from older runs never lead nowhere. */
export async function everyFramework(): Promise<{ key: string; name: string }[]> {
  const { index } = await latestContext();
  const names = new Map<string, string>();
  // Oldest first, so the newest name wins.
  for (const e of [...index].reverse()) for (const k of e.backends) names.set(k, e.names[k] ?? names.get(k) ?? k);
  return [...names].map(([key, name]) => ({ key, name })).sort((a, b) => (a.key < b.key ? -1 : 1));
}

/** The newest run's page for [key]: the framework with its own file, or
 * null when the newest run did not measure it. */
export async function frameworkContext(key: string): Promise<FrameworkContext | null> {
  const ctx = await latestContext();
  const b = findBackend(ctx.run, key);
  if (!b) return null;
  historyP ??= loadHistory(buildSource());
  const detail = await loadBackend(ctx.run.id, key, buildSource());
  return { ...ctx, backend: withDetail(b, detail, ctx.run.methodology), history: await historyP };
}

/** Title and description of a framework's page: its number and place in
 * each test. */
export function frameworkMeta(f: FrameworkContext): { title: string; description: string } {
  const b = f.backend;
  const parts = testsOf(f.run)
    .filter((t) => b.scenarios[t])
    .map((t) => {
      const all = rankRows(f.run, t).filter((r) => r.result);
      const i = all.findIndex((r) => r.backend.key === b.key);
      const place = i < 0 ? '' : `, ${ordinal(i + 1)} of ${all.length}`;
      return `${testInfo(t).short}: ${sustainedText(headlineValue(b.scenarios[t]), b.scenarios[t].loadgenBound)} a second${place}`;
    });
  return {
    title: `${b.name}: how much traffic it handles · Backend Bench`,
    description: `${b.name} (${aboutLine(b)}) in the same small-app benchmark as every other backend. ${parts.join('. ')}.`,
  };
}
