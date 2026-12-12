import { describe, expect, it } from 'vitest';
import { loadBackend, loadHistory, loadIndex, loadSummary, safeName, withDetail } from './data';
import { DEEP, LEGACY, V4, V5, V5_SMOKE, fixtures } from '../../test/fixtures';

describe('loadIndex', () => {
  it('lists every fixture run without the History numbers', async () => {
    const runs = await loadIndex(fixtures());
    expect(runs.map((r) => r.id).sort()).toEqual([DEEP, V4, V5, V5_SMOKE, LEGACY].sort());
    const v5 = runs.find((r) => r.id === V5)!;
    expect(v5.file).toBe(`${V5}/summary.json`);
    expect(v5.names['go-gin']).toBe('Gin');
    expect('headline' in v5).toBe(false);
  });
});

describe('loadSummary', () => {
  it('parses a v5 quick run with its burst and recovery', async () => {
    const run = await loadSummary(V5, fixtures());
    expect(run.methodology).toBe('v5-quick');
    const gin = run.backends.find((b) => b.key === 'go-gin')!;
    const r = gin.scenarios.db_mixed;
    expect(r.stats.sustainable_rps.median).toBeGreaterThan(0);
    expect(r.quick?.burstAchievedRps).toBeGreaterThan(0);
    expect(r.quick?.confirmed).not.toBeNull();
    // The summary carries no time series: that is the backend's own file.
    expect(r.timeseries.t).toEqual([]);
    expect(r.phases).toEqual([]);
    expect(gin.features.routing.status).toBe('used');
    expect(gin.features.routing.note).toBeNull();
  });

  it('tags a database that sets a framework apart, then the variant', async () => {
    const run = await loadSummary(V5, fixtures());
    const embedded = run.backends.find((b) => b.key === 'java-foam3-embedded')!;
    const pg = run.backends.find((b) => b.key === 'java-foam3-postgres')!;
    expect(embedded.tags).toEqual(['Embedded']);
    expect(pg.tags).toEqual(['Postgres']);
    expect(embedded.name).toBe('FOAM3 · Embedded');
  });

  it('parses the dashboard’s own v5 fixture', async () => {
    const run = await loadSummary(V5_SMOKE, fixtures());
    expect(run.backends.map((b) => b.key)).toEqual(['go-gin']);
  });

  it('parses a v4 quick run, where one backend misses a test', async () => {
    const run = await loadSummary(V4, fixtures());
    expect(run.methodology).toBe('v4-quick');
    const rails = run.backends.find((b) => b.key === 'ruby-rails')!;
    expect(rails.scenarios.db_mixed).toBeUndefined();
    expect(rails.scenarios.db_read.quick?.peakRps).toBeGreaterThan(0);
    expect(rails.scenarios.db_read.quick?.searchSteps).toBeNull();
  });

  it('parses a deep run with no quick fields', async () => {
    const run = await loadSummary(DEEP, fixtures());
    expect(run.methodology).toBe('v3');
    for (const b of run.backends) {
      for (const r of Object.values(b.scenarios)) {
        expect(r.quick).toBeNull();
        expect(r.stats.sustainable_rps).toBeDefined();
      }
    }
  });

  it('parses the old v1 run without features', async () => {
    const run = await loadSummary(LEGACY, fixtures());
    expect(run.kind).toBe('legacy');
    for (const b of run.backends) {
      expect(b.features).toEqual({});
      expect(Object.values(b.scenarios)[0].stats.avg_rps).toBeDefined();
    }
  });
});

describe('loadBackend', () => {
  it('adds the phases, time series and feature notes', async () => {
    const run = await loadSummary(V5, fixtures());
    const gin = run.backends.find((b) => b.key === 'go-gin')!;
    const full = withDetail(gin, await loadBackend(V5, 'go-gin', fixtures()), run.methodology);
    expect(full.scenarios.db_mixed.phases.length).toBeGreaterThan(3);
    expect(full.scenarios.db_mixed.timeseries.t.length).toBeGreaterThan(3);
    expect(full.features.routing.note).not.toBeNull();
    // The summary's object is left alone.
    expect(gin.scenarios.db_mixed.phases).toEqual([]);
  });

  it('gives deep runs their steps', async () => {
    const run = await loadSummary(DEEP, fixtures());
    const b = run.backends[0];
    const full = withDetail(b, await loadBackend(DEEP, b.key, fixtures()), run.methodology);
    expect(Object.values(full.scenarios)[0].steps.length).toBeGreaterThan(0);
  });
});

describe('safeName', () => {
  it('refuses paths', () => {
    expect(() => safeName('../index')).toThrow();
    expect(() => safeName('a/b')).toThrow();
    expect(safeName('dart-server-pod-relic-native-2.0.1')).toBe('dart-server-pod-relic-native-2.0.1');
  });
});

describe('loadHistory', () => {
  it('keeps each run’s headline numbers', async () => {
    const h = await loadHistory(fixtures());
    expect(h[V5]['go-gin'].db_mixed.sustainable_rps).toBeGreaterThan(0);
  });
});

describe('feature scope', () => {
  it('a login check scoped to app_mix shows only in app_mix', async () => {
    const { runsIn } = await import('./metrics');
    const auth = { status: 'used' as const, note: null, source: null, scope: ['app_mix'] };
    const orm = { status: 'used' as const, note: null, source: null };
    expect(runsIn(auth, 'app_mix')).toBe(true);
    expect(runsIn(auth, 'db_read')).toBe(false);
    expect(runsIn(auth)).toBe(false);
    expect(runsIn(orm, 'db_read')).toBe(true);
    expect(runsIn(orm)).toBe(true);
    expect(runsIn({ ...orm, status: 'built_in' }, 'db_read')).toBe(false);
  });
});
