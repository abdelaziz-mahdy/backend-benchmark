import { describe, expect, it } from 'vitest';
import { parseSummary } from '../data';
import { coresText, saveText, storageGroups, storagePage, storeName } from './storage';
import type { RunContext } from './runs';

const scenario = (rps: number) => ({ reps: 1, sustainable_rps: { median: rps, min: rps, max: rps } });

const backend = (key: string, extra: Record<string, unknown>, rps: number) => ({
  key,
  name: 'Axum',
  language: 'rust',
  path: 'rust/axum',
  db: 'postgres',
  status: 'ok',
  scenarios: { app_mix: scenario(rps), no_db: scenario(90_000) },
  ...extra,
});

const run = parseSummary({
  id: 'r',
  methodology: 'v6-quick',
  machine: {},
  params: { cpusets: { app: '0-1', db: '2-4' } },
  backends: [
    backend('rust-axum', { variant: 'postgres' }, 30_000),
    backend('rust-axum-pgrust', { variant: 'pgrust', db: 'pgrust', label: 'pgrust', group: 'storage', durability: 'synced' }, 28_000),
    backend(
      'rust-axum-sqlite',
      { variant: 'sqlite', db: 'none', label: 'SQLite', group: 'storage', durability: 'synced', embedded_store: true, app_cores: 5 },
      40_000,
    ),
    { key: 'go-gin', name: 'Gin', language: 'go', path: 'go/gin', db: 'postgres', status: 'ok', scenarios: { app_mix: scenario(20_000) } },
  ],
});
const ctx: RunContext = { index: [], run };

describe('Storage', () => {
  it('keeps storage variants out of the ranking', () => {
    expect(run.backends.map((b) => b.key)).toEqual(['rust-axum', 'go-gin']);
    expect(run.storage.map((b) => b.key)).toEqual(['rust-axum-pgrust', 'rust-axum-sqlite']);
  });

  it("puts the app's own Postgres row first, then its storage rows", () => {
    expect(storageGroups(run).map((g) => g.rows.map((b) => b.key))).toEqual([['rust-axum', 'rust-axum-pgrust', 'rust-axum-sqlite']]);
  });

  it('says what each store is, its cores and how saves reach the disk', () => {
    const [pg, pgrust, sqlite] = storageGroups(run)[0].rows;
    expect([storeName(pg), storeName(pgrust), storeName(sqlite)]).toEqual(['Postgres', 'pgrust', 'SQLite']);
    expect(coresText(pg, run)).toBe('5 cores: 2 for the app, 3 for the database');
    expect(coresText(sqlite, run)).toBe('5 cores, store inside the app');
    expect(saveText(pg)).toBe('Each save is on disk before the reply');
  });

  it('shows the tests with a database, not no_db, and marks the best', () => {
    const html = storagePage(ctx);
    expect(html).toContain('Everyday use');
    expect(html).not.toContain('No database');
    expect(html).toMatch(/st-best"[^>]*><span class="v">40,000/);
  });

  it('marks a number the load tool capped with a plus and explains it', () => {
    const capped = parseSummary({
      id: 'c',
      methodology: 'v6-quick',
      machine: {},
      backends: [
        backend(
          'rust-axum-sqlite',
          { variant: 'sqlite', db: 'none', label: 'SQLite', group: 'storage', embedded_store: true, app_cores: 5 },
          0,
        ),
      ].map((b) => ({ ...b, scenarios: { db_read: { ...scenario(49_850), loadgen_bound: true } } })),
    });
    const html = storagePage({ index: [], run: capped });
    expect(html).toContain('49,850+');
    expect(html).toContain('could not send more');
  });

  it('says so when a run has no storage rows', () => {
    const plain = parseSummary({ id: 'p', methodology: 'v6-quick', machine: {}, backends: [] });
    expect(storagePage({ index: [], run: plain })).toContain('no storage results yet');
  });
});
