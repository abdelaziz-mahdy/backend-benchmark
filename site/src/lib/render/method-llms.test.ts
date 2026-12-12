import { describe, expect, it } from 'vitest';
import { loadBackend, loadIndex, loadSummary, withDetail } from '../data';
import { dataFiles, llmsText, sitePages } from '../llms';
import { legacyPath } from '../../scripts/legacy-hash';
import { contributionsPage, parseContributions, change } from './contributions';
import { exampleOf, methodPage, methodSections } from './method';
import { DEEP, LEGACY, V4, V5, fixtures } from '../../../test/fixtures';
import type { RunContext } from './runs';

async function ctx(id: string): Promise<RunContext> {
  const src = fixtures();
  const index = await loadIndex(src);
  const own = index.find((e) => e.id === id)!;
  return { index: [own, ...index.filter((e) => e !== own)], run: await loadSummary(id, src) };
}

const bad = /NaN|undefined|null|\[object/;

describe('method', () => {
  it('has every v5 section heading, the setup drawing and the key facts', async () => {
    const c = await ctx(V5);
    const html = methodPage(c, null);
    const titles = methodSections(c).map((s) => s.title);
    expect(titles).toEqual([
      'How the traffic is sent',
      'What the numbers mean',
      'The tests',
      'Fairness rules',
      'Deep mode: the step search',
      'This run and the computer',
      'Marks next to results',
      'Words we use',
      "What these numbers can't tell you",
    ]);
    titles.forEach((t, i) => expect(html).toContain(`${i + 1}. ${t.replace("'", '&#39;')}`));
    expect(html).toContain('<details class="m-section" id="m-load" open>');
    expect(html).toContain('class="chart m-setup"');
    expect(html).toContain('Search for the limit');
    expect(html).not.toMatch(bad);
  });

  it('draws one real try from the example framework of each kind of run', async () => {
    for (const id of [V5, V4, DEEP]) {
      const c = await ctx(id);
      const pick = exampleOf(c.run);
      expect(pick, id).not.toBeNull();
      const b = c.run.backends.find((x) => x.key === pick!.key)!;
      const detail = await loadBackend(id, pick!.key, fixtures()).catch(() => null);
      if (!detail) continue; // the fixtures keep only some frameworks' files
      const html = methodPage(c, { backend: withDetail(b, detail, c.run.methodology), test: pick!.test });
      expect(html, id).toContain('m-example');
      expect(html, id).not.toMatch(bad);
    }
  });

  it('says the old method plainly for the legacy run and has no setup drawing', async () => {
    const c = await ctx(LEGACY);
    expect(exampleOf(c.run)).toBeNull();
    const html = methodPage(c, null);
    expect(html).toContain('This is an old run, made with an older method.');
    expect(html).toContain('1. Overview');
    expect(html).not.toContain('m-setup');
    expect(html).not.toMatch(bad);
  });

  it('links the exact code only for a single run without unsaved changes', async () => {
    const c = await ctx(V5);
    const html = methodPage(c, null);
    if (c.run.gitSha && !c.run.dirty) expect(html).toContain(`/tree/${c.run.gitSha}`);
    else expect(html).not.toContain('/tree/');
  });
});

describe('llms.txt', () => {
  it('lists every page and data file, and has a "How to read the numbers" paragraph', async () => {
    const c = await ctx(V5);
    const frameworks = c.run.backends.map((b) => ({ key: b.key, name: b.name }));
    const text = llmsText({ ...c, frameworks, origin: 'https://example.org' });
    expect(text).toContain('## How to read the numbers');
    for (const [p] of sitePages(c, frameworks)) expect(text).toContain(`https://example.org/backend-benchmark/next/${p})`);
    for (const f of dataFiles(c.index)) expect(text).toContain(`https://example.org/backend-benchmark/next/${f}`);
    expect(text).toContain('data/index.json');
    expect(text).toContain('/compare/');
    expect(text).toContain('## Fastest in each test');
    expect(text).not.toMatch(bad);
  });
});

describe('old links', () => {
  it('sends old hash routes to their pages', () => {
    expect(legacyPath('#/one/gin?s=db_read')).toBe('backend/gin/');
    expect(legacyPath('#/f/gin')).toBe('backend/gin/');
    expect(legacyPath('#/compare/gin,axum')).toBe('compare/?k=gin,axum');
    expect(legacyPath('#/compare/gin,axum?s=no_db&run=abc_1')).toBe('compare/?k=gin,axum&run=abc_1');
    expect(legacyPath('#/all')).toBe('all/');
    expect(legacyPath('#/history?s=no_db')).toBe('history/?test=no_db');
    expect(legacyPath('#/method')).toBe('method/');
    expect(legacyPath('#/contributions')).toBe('contributions/');
    expect(legacyPath('#/?s=db_write')).toBe('test/db_write/');
    expect(legacyPath('#/')).toBeNull();
    expect(legacyPath('#m-load')).toBeNull();
    expect(legacyPath('')).toBeNull();
    expect(legacyPath('#/one/../etc')).toBe('all/');
  });
});

describe('contributions', () => {
  it('draws every card with its totals, newest first', () => {
    const list = parseContributions({
      contributions: [
        { title: 'Old', repo: 'a/b', project: 'B', stars: 12000, date: '2026-01-02', summary: 's', links: [{ kind: 'pr', number: 1, url: 'https://x/1', state: 'merged' }], numbers: [] },
        {
          title: 'New',
          repo: 'c/d',
          project: 'D',
          stars: 5,
          date: '2026-02-03',
          summary: 's',
          links: [{ kind: 'issue', number: 2, url: 'https://x/2', state: 'open' }],
          numbers: [{ label: 'L', before: 1750, after: 19000, unit: 'replies a second' }],
        },
      ],
    });
    expect(list.map((c) => c.title)).toEqual(['New', 'Old']);
    const html = contributionsPage(list);
    expect(html).toContain('1 of 1 fixes merged · 1 still open · 2 projects, 12.0k GitHub stars');
    expect(html).toContain('1,750 to 19,000 replies a second, 11× as many · Issue: 1 open');
    expect(change({ label: '', before: 100, after: 77, unit: '' })).toBe('−23%');
    expect(html).not.toMatch(bad);
  });
});
