import { describe, expect, it } from 'vitest';
import { compareVerdict, gapText, leaderSentence, parseKeys, resultsIn, topGroup, type CmpResult } from './compare';
import { loadBackend, loadIndex, loadSummary, withDetail } from './data';
import { compareColors, compareResults, featuresSideBySide, setAsideNote } from './render/compare';
import { DEEP, LEGACY, V4, V5, fixtures } from '../../test/fixtures';
import type { RunContext } from './render/runs';

const r = (name: string, value: number, extra: Partial<CmpResult> = {}): CmpResult => ({
  key: name.toLowerCase(),
  name,
  value,
  low: value,
  high: value,
  capped: false,
  ...extra,
});

const decode = (html: string) =>
  html.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

describe('parseKeys', () => {
  const known = new Set(['gin', 'axum', 'a', 'b', 'c']);

  it('keeps the first four known keys, sets aside the rest and names the unknown', () => {
    expect(parseKeys('gin,zzz,axum,a,b,c', known)).toEqual({ keys: ['gin', 'axum', 'a', 'b'], setAside: ['c'], unknown: ['zzz'] });
  });

  it('drops blanks and repeats', () => {
    expect(parseKeys(' gin,,gin, axum ,', known)).toEqual({ keys: ['gin', 'axum'], setAside: [], unknown: [] });
    expect(parseKeys(null, known)).toEqual({ keys: [], setAside: [], unknown: [] });
  });
});

describe('leaderSentence', () => {
  it('names the leader, its number and the gap', () => {
    expect(leaderSentence([r('Gin', 24_200), r('Drogon', 50_950)], 'db_mixed')).toBe('In Read + save, Drogon handles 50,950 a second, 2.1× Gin.');
  });

  it('lists every follower and says small gaps as a share', () => {
    expect(leaderSentence([r('A', 10_000), r('B', 9_500), r('C', 500)], 'no_db')).toBe('In No database, A handles 10,000 a second, 5% more than B and 20× C.');
  });

  it('calls overlapping tries about the same', () => {
    const s = leaderSentence([r('Gin', 49_200, { low: 48_000, high: 50_000 }), r('axum', 48_900, { low: 48_000, high: 50_000 }), r('Rails', 9_000)], 'db_read');
    expect(s).toBe('In Read only, Gin and axum are about the same (49,200 and 48,900 a second), 5.5× Rails.');
  });

  it('says when the leader hit the testing tool’s limit', () => {
    const s = leaderSentence([r('Drogon', 84_750, { capped: true }), r('Gin', 40_000)], 'no_db');
    expect(s).toBe("In No database, Drogon handles 84,750+ a second, at least 2.1× Gin. It hit our testing tool's limit, so it may be faster than this.");
    const tie = leaderSentence([r('A', 84_750, { capped: true }), r('B', 84_000, { capped: true })], 'no_db');
    expect(tie).toMatch(/tie at our testing tool's limit/);
  });

  it('says who was not measured and who held nothing', () => {
    expect(leaderSentence([r('Gin', 5_000), r('Rails', 0)], 'app_mix', { missing: ['FastAPI'] })).toBe(
      'In Everyday use, Gin handles 5,000 a second. Rails held no rate within the limits. FastAPI was not measured here.',
    );
    expect(leaderSentence([], 'app_mix', { missing: ['Gin', 'Rails'] })).toBe('None of them was measured in Everyday use. Gin and Rails were not measured here.');
  });

  it('formats gaps in plain words', () => {
    expect(gapText(100, 100, 'X')).toBe('a little more than X');
    expect(gapText(108, 100, 'X')).toBe('8% more than X');
    expect(gapText(250, 100, 'X')).toBe('2.5× X');
    expect(gapText(1500, 100, 'X')).toBe('15× X');
  });
});

describe('topGroup and compareVerdict', () => {
  it('uses the whole test’s tie, so Compare agrees with the ranking', () => {
    const a = r('A', 100, { low: 90, high: 110 });
    const b = r('B', 95, { low: 90, high: 110 });
    expect(topGroup([a, b]).map((x) => x.name)).toEqual(['A', 'B']);
    expect(topGroup([r('A', 100), r('B', 50)]).map((x) => x.name)).toEqual(['A']);
  });

  it('counts the tests each one won', () => {
    const v = compareVerdict([
      ['db_mixed', [r('A', 10), r('B', 5)]],
      ['db_read', [r('A', 10), r('B', 5)]],
      ['no_db', [r('A', 5), r('B', 10)]],
    ]);
    expect(v).toBe('A was fastest in two of the three tests. B led in the No database test.');
    expect(compareVerdict([['db_mixed', [r('A', 10)]]])).toBe('Pick frameworks that were measured in the same tests.');
  });
});

describe('setAsideNote', () => {
  const nameOf = (k: string) => k.toUpperCase();
  it('says why a pick is left out and offers to bring it back', () => {
    const html = decode(setAsideNote({ setAside: ['c'], elsewhere: ['old'], nowhere: ['zzz'], picked: 3, nameOf }));
    expect(html).toContain('OLD is not in this run, so it is set aside.');
    expect(html).toContain('No framework is called “zzz”');
    expect(html).toContain('C was set aside when Compare was full. There is room now.');
    expect(html).toContain('Bring it back');
    const full = decode(setAsideNote({ setAside: ['c'], elsewhere: [], nowhere: [], picked: 4, nameOf }));
    expect(full).toContain('C is set aside: Compare holds four.');
  });
});

async function picked(id: string, n = 3): Promise<{ ctx: RunContext; html: string }> {
  const src = fixtures();
  const index = await loadIndex(src);
  const run = await loadSummary(id, src);
  const keys = run.backends.slice(0, n).map((b) => b.key);
  const bs = await Promise.all(keys.map(async (k) => withDetail(run.backends.find((b) => b.key === k)!, await loadBackend(id, k, src), run.methodology)));
  const ctx = { index, run };
  return { ctx, html: compareResults(ctx, bs) };
}

describe('compareResults', () => {
  for (const [label, id] of [
    ['v5', V5],
    ['v4', V4],
    ['deep', DEEP],
    ['old method', LEGACY],
  ] as const) {
    it(`draws a ${label} run with no missing values`, async () => {
      const { ctx, html } = await picked(id);
      expect(html).not.toMatch(/NaN|undefined|null/);
      expect(html).toContain('The short answer');
      for (const b of ctx.run.backends.slice(0, 3)) expect(decode(html)).toContain(b.name);
    });
  }

  it('puts phase charts side by side for quick runs, step charts for deep runs', async () => {
    expect((await picked(V5)).html).toContain('What happened in each phase');
    expect((await picked(V4)).html).toContain('What happened in each phase');
    const deep = (await picked(DEEP)).html;
    expect(deep).toContain('Requests handled at each step');
    expect(deep).not.toContain('class="phase-chart');
  });

  it('gives two frameworks of one language different colours', () => {
    const c = compareColors(['go-gin', 'go-chi', 'rust-axum']);
    expect(c['go-gin']).not.toBe(c['go-chi']);
    expect(new Set(Object.values(c)).size).toBe(3);
  });

  it('shows the features that differ first and folds the rest', async () => {
    const src = fixtures();
    const run = await loadSummary(V5, src);
    const bs = run.backends.slice(0, 2);
    const html = featuresSideBySide(bs, compareColors(bs.map((b) => b.key)));
    const firstSame = html.indexOf('class="same"');
    const rows = [...html.matchAll(/<tr( class="same" hidden)?><th scope="row">/g)].map((m) => Boolean(m[1]));
    // Every differing row comes before every same row.
    expect(rows).toEqual([...rows].sort((a, b) => Number(a) - Number(b)));
    if (firstSame >= 0) expect(html).toContain('data-show-same');
  });

  it('ranks the picks by the same numbers as the ranking', async () => {
    const run = await loadSummary(V5, fixtures());
    const rs = resultsIn(run, 'db_mixed');
    expect(rs.map((x) => x.value)).toEqual([...rs.map((x) => x.value)].sort((a, b) => b - a));
  });
});
