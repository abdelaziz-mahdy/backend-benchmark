import { describe, expect, it } from 'vitest';
import { loadHistory, loadIndex, loadSummary } from '../data';
import { appCoreCount, testsOf } from '../metrics';
import { ALL_MEASURES, allMeasures, allPage, allTable, hasOverall } from './all';
import { buildGroup, historyData, historyGroups, historyPage, historyTests } from './history-page';
import { DEEP, LEGACY, V4, V5, fixtures } from '../../../test/fixtures';
import type { RunContext } from './runs';

async function ctx(id: string): Promise<RunContext> {
  const src = fixtures();
  const index = await loadIndex(src);
  const own = index.find((e) => e.id === id)!;
  return { index: [own, ...index.filter((e) => e !== own)], run: await loadSummary(id, src) };
}

const bad = /NaN|undefined|null|\[object/;

describe('all results', () => {
  it('has a row for every framework with a cell for every test, plus the overall score', async () => {
    const c = await ctx(V5);
    const html = allPage(c);
    const tests = testsOf(c.run);
    expect(hasOverall(c.run)).toBe(true);
    expect(html).toContain('data-sort="overall"');
    for (const b of c.run.backends) {
      const row = new RegExp(`<tr data-key="${b.key}"[^]*?</tr>`).exec(html)?.[0];
      expect(row, b.key).toBeTruthy();
      for (const t of tests) expect(row).toContain(`data-col="${t}"`);
      expect(row).toContain('data-col="overall"');
    }
    expect(html).not.toMatch(bad);
  });

  it('draws every measure of every kind of run without broken numbers', async () => {
    for (const id of [V5, V4, DEEP, LEGACY]) {
      const c = await ctx(id);
      const ms = allMeasures(c.run);
      expect(ms[0]).toBe('load');
      for (const m of ms) expect(allTable(c, m), `${id} ${m}`).not.toMatch(bad);
    }
  });

  it('offers burst and recovery only where a run measured them', async () => {
    expect(allMeasures((await ctx(V5)).run)).toContain('burst');
    expect(allMeasures((await ctx(DEEP)).run)).not.toContain('burst');
    expect(ALL_MEASURES).toHaveLength(10);
  });

  it('sorts the first test best first, missing results last', async () => {
    const c = await ctx(V5);
    const html = allTable(c, 'load');
    const t = testsOf(c.run)[0];
    const values = [...html.matchAll(new RegExp(`data-s-${t}="([^"]*)"`, 'g'))].map((m) => (m[1] === '' ? null : Number(m[1])));
    const known = values.filter((v): v is number => v !== null);
    expect(known).toEqual([...known].sort((a, b) => b - a));
    expect(values.slice(known.length).every((v) => v === null)).toBe(true);
    // Reply times: lowest first.
    const slow = allTable(c, 'slow');
    const ms = [...slow.matchAll(new RegExp(`data-s-${t}="([^"]*)"`, 'g'))].map((m) => Number(m[1])).filter((v) => v > 0);
    expect(ms).toEqual([...ms].sort((a, b) => a - b));
  });
});

describe('history', () => {
  async function data() {
    const src = fixtures();
    const index = await loadIndex(src);
    const run = await loadSummary(index[0].id, src);
    return historyData(index, run, await loadHistory(src), appCoreCount(run));
  }

  it('builds one box per computer and method, newest first', async () => {
    const d = await data();
    const groups = historyGroups(d.index);
    expect(groups.length).toBeGreaterThan(1);
    const html = historyPage(d, historyTests(d.index)[0], 'sustainable_rps');
    expect(html.match(/class="hist-card"/g)).toHaveLength(groups.length);
    expect(html).not.toMatch(bad);
  });

  it('maps the old method to its closest test and its average', async () => {
    const d = await data();
    const key = historyGroups(d.index).find((k) => k.endsWith('|v1'))!;
    const g = buildGroup(d, key, 'db_read', 'sustainable_rps');
    expect(g.scenario).toBe('db_test');
    expect(g.metric.id).toBe('avg_rps');
  });

  it('draws every test and number without broken numbers', async () => {
    const d = await data();
    for (const t of historyTests(d.index)) {
      for (const n of ['sustainable_rps', 'peak_rps', 'p99_ms', 'app_cpu', 'app_mem_mb']) {
        expect(historyPage(d, t, n), `${t} ${n}`).not.toMatch(bad);
      }
    }
  });
});
