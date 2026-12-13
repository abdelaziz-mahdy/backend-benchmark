import { describe, expect, it } from 'vitest';
import { runLineHtml, type RunContext } from './runs';
import type { RunIndexEntry, RunSummary } from '../types';

const entry = (id: string, backends: string[]): RunIndexEntry => ({
  id,
  kind: 'run',
  date: '2026-12-13',
  machine: { slug: 'm' } as RunIndexEntry['machine'],
  methodology: '5-quick',
  dirty: false,
  contributor: null,
  backends,
  scenarios: ['db_mixed'],
  runs: [id],
  names: {},
  versions: {},
  file: `${id}.json`,
});

/** Just what runLine reads: the method and the cores. */
const shown = (id: string) => ({ id, methodology: '5-quick', date: '2026-12-13', params: {} }) as unknown as RunSummary;

const listedIds = (html: string) => [...html.matchAll(/<li><a href="\/([^"]+)"/g)].map((m) => m[1]);

describe('Change run', () => {
  const index = [entry('new', ['ruby-rails', 'go-gin']), entry('deep', ['go-gin']), entry('old', ['ruby-rails'])];
  const ctx: RunContext = { index, run: shown('new') };

  it('lists every run by default', () => {
    expect(listedIds(runLineHtml(ctx, (e) => `/${e.id}`))).toEqual(['new', 'deep', 'old']);
  });

  it("lists only a framework's own runs on its page", () => {
    const html = runLineHtml(ctx, (e) => `/${e.id}`, (e) => e.backends.includes('ruby-rails'));
    expect(listedIds(html)).toEqual(['new', 'old']);
  });

  it('always lists the run shown', () => {
    const html = runLineHtml({ index, run: shown('deep') }, (e) => `/${e.id}`, () => false);
    expect(listedIds(html)).toEqual(['deep']);
  });
});
