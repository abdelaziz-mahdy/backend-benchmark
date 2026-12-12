import { describe, expect, it } from 'vitest';
import { loadIndex, loadSummary } from '../data';
import { rankHelp, rankLabel, whole } from '../copy';
import { headlineValue, rankMeasures, rankRows, testsOf } from '../metrics';
import { ranking, rankingPage } from './ranking';
import { DEEP, LEGACY, V4, V5, fixtures } from '../../../test/fixtures';
import type { RunContext } from './runs';

async function ctx(id: string): Promise<RunContext> {
  const src = fixtures();
  const index = await loadIndex(src);
  // The run under test is the newest, as the built start page sees it.
  const own = index.find((e) => e.id === id)!;
  return { index: [own, ...index.filter((e) => e !== own)], run: await loadSummary(id, src) };
}

const decode = (html: string) =>
  html.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

describe('ranking', () => {
  it('has every framework and its Sustained number as text', async () => {
    const c = await ctx(V5);
    const html = ranking(c, 'db_mixed');
    for (const b of c.run.backends) {
      expect(decode(html)).toContain(b.baseName);
      const v = headlineValue(b.scenarios.db_mixed)!;
      const shown = `${whole(v)}${b.scenarios.db_mixed.loadgenBound ? '+' : ''}`;
      expect(html).toContain(`<span class="v">${shown}</span>`);
    }
    expect(whole(49200)).toBe('49,200');
  });

  it('ranks best first and numbers the places', async () => {
    const c = await ctx(V5);
    const rows = rankRows(c.run, 'db_mixed');
    const values = rows.map((r) => headlineValue(r.result!)!);
    expect(values).toEqual([...values].sort((a, b) => b - a));
    expect(rows.map((r) => r.rank)).toEqual(rows.map((_, i) => i + 1));
    const html = ranking(c, 'db_mixed');
    const order = [...html.matchAll(/<tr data-key="([^"]+)"/g)].map((m) => m[1]);
    expect(order).toEqual(rows.map((r) => r.backend.key));
  });

  it('says when results hit the testing tool’s limit', async () => {
    const c = await ctx(V5);
    expect(c.run.backends.some((b) => b.scenarios.no_db.loadgenBound)).toBe(true);
    expect(ranking(c, 'no_db')).toMatch(/marked \+ reached the most our load generator could send/);
  });

  it('says nothing about the limit when nothing hit it', async () => {
    const c = await ctx(DEEP);
    const test = 'db_write';
    expect(c.run.backends.some((b) => b.scenarios[test]?.loadgenBound)).toBe(false);
    expect(ranking(c, test)).not.toContain('load generator could send');
  });

  it('shows a framework without the test as not tested, never 0', async () => {
    const c = await ctx(V4);
    const html = ranking(c, 'db_mixed');
    const rails = /<tr class="untested" data-key="ruby-rails"[^]*?<\/tr>/.exec(html)?.[0];
    expect(rails).toBeDefined();
    expect(rails).toContain('Not tested in Read + save');
    expect(rails).not.toMatch(/>0</);
  });

  it('prints every column tip under the table', async () => {
    for (const id of [V5, V4, DEEP, LEGACY]) {
      const c = await ctx(id);
      const html = ranking(c, testsOf(c.run)[0]);
      const meanings = html.slice(html.indexOf('What the columns mean'));
      for (const m of rankMeasures(c.run)) {
        expect(meanings).toContain(`<dt>${rankLabel(m, c.run)}</dt>`);
        expect(decode(meanings)).toContain(rankHelp(m, c.run));
      }
    }
  });

  it('shows the burst and recovery only for quick runs', async () => {
    expect(rankMeasures((await ctx(V5)).run)).toEqual(['load', 'peak', 'burst', 'recovery']);
    expect(rankMeasures((await ctx(V4)).run)).toEqual(['load', 'peak', 'burst', 'recovery']);
    expect(rankMeasures((await ctx(DEEP)).run)).toEqual(['load', 'peak']);
    expect(rankMeasures((await ctx(LEGACY)).run)).toEqual(['load']);
  });

  it('draws v4, deep and old runs without NaN or undefined', async () => {
    for (const id of [V5, V4, DEEP, LEGACY]) {
      const c = await ctx(id);
      for (const test of Object.keys(c.run.backends[0].scenarios)) {
        const html = rankingPage(c, test);
        expect(html).not.toMatch(/NaN|undefined|null|\[object/);
      }
    }
  });

  it('calls the v1 number the average', async () => {
    const c = await ctx(LEGACY);
    expect(ranking(c, 'db_test')).toContain('>Average<');
  });

  it('links an older run’s tests and frameworks with ?run=', async () => {
    const src = fixtures();
    const index = await loadIndex(src);
    const newest = index.find((e) => e.id === V5)!;
    const c: RunContext = { index: [newest, ...index.filter((e) => e !== newest)], run: await loadSummary(V4, src) };
    const html = rankingPage(c, 'db_read');
    expect(html).toContain(`href="/backend-benchmark/next/?run=${V4}&amp;test=db_mixed"`);
    expect(html).toContain(`href="/backend-benchmark/next/backend/go-gin/?run=${V4}"`);
    expect(html).toContain('Back to the latest results');
  });

  it('links the newest run’s tests to their own pages, the first to the start page', async () => {
    const c = await ctx(V5);
    const html = rankingPage(c, 'db_read');
    expect(html).toContain('href="/backend-benchmark/next/"><svg');
    expect(html).toContain('href="/backend-benchmark/next/test/db_read/" aria-current="page"');
    expect(html).not.toContain('Back to the latest results');
  });
});
