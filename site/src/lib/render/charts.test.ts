import { describe, expect, it } from 'vitest';
import { loadBackend, loadHistory, loadIndex, loadSummary, withDetail } from '../data';
import { testsOf } from '../metrics';
import { DEEP, LEGACY, V4, V5, fixtures } from '../../../test/fixtures';
import { frameworkPage, historyRuns, notInRunPage, runDates } from './framework';
import { historyChart } from './history';
import { phaseBars, phaseChart, phaseDetails, phaseMarks } from './phase';
import { stepChart } from './steps';
import { niceInterval } from './svg';
import { timeSeriesChart } from './timeseries';
import type { FrameworkContext } from './framework';

async function page(runId: string, key: string): Promise<FrameworkContext> {
  const src = fixtures();
  const index = await loadIndex(src);
  const own = index.find((e) => e.id === runId)!;
  const run = await loadSummary(runId, src);
  const b = run.backends.find((x) => x.key === key)!;
  const detail = await loadBackend(runId, key, src);
  return {
    index: [own, ...index.filter((e) => e !== own)],
    run,
    backend: withDetail(b, detail, run.methodology),
    history: await loadHistory(src),
  };
}

const BAD = /NaN|undefined|Infinity|\[object|null(?![-\w])/;

/** The drawing without its coordinates, so the snapshots read as what a
 * reader sees: titles, descriptions, labels, table cells. */
const words = (html: string) =>
  html
    .replace(/<path[^>]*>/g, '')
    .replace(/ (x|y|x1|x2|y1|y2|cx|cy|r|width|height|d|style|data-hover)="[^"]*"/g, '')
    .replace(/></g, '>\n<');

describe('phase chart', () => {
  it('draws a v5 test: the better peak, each try, confirm, burst', async () => {
    const f = await page(V5, 'go-gin');
    const bars = phaseBars(f.run, f.backend.scenarios.db_mixed);
    expect(bars[0].label).toBe('Peak');
    expect(bars.filter((b) => b.label === 'Peak')).toHaveLength(1);
    expect(bars.some((b) => b.label.startsWith('Try '))).toBe(true);
    expect(bars.some((b) => b.label === 'Confirm')).toBe(true);
    expect(bars.some((b) => b.label.startsWith('Burst'))).toBe(true);
    const html = phaseChart(f.run, f.backend.scenarios.db_mixed, { id: 'p', subject: 'Gin, Read + save' });
    expect(html).toContain('<title id="p-w-t">What happened in each phase: Gin, Read + save</title>');
    // Phones get the tries folded into one Search column.
    expect(html).toContain('class="only-narrow"');
    expect(html).toMatch(/>\d+ tries</);
    expect(html).not.toMatch(BAD);
    expect(words(html)).toMatchSnapshot();
  });

  it('draws a v4 test: peak, holds as shares of the peak, burst', async () => {
    const f = await page(V4, 'go-gin');
    const bars = phaseBars(f.run, f.backend.scenarios.db_mixed);
    expect(bars.map((b) => b.kind)).toContain('hold');
    expect(bars.find((b) => b.kind === 'hold')!.label).toMatch(/^Hold \d+%$/);
    const html = phaseChart(f.run, f.backend.scenarios.db_mixed, { id: 'p', subject: 'Gin' });
    expect(html).not.toMatch(/>\d+ tries</);
    expect(html).not.toMatch(BAD);
    expect(words(html)).toMatchSnapshot();
  });

  it('explains each phase in a sentence, with what comes next', async () => {
    const f = await page(V5, 'go-gin');
    const bars = phaseBars(f.run, f.backend.scenarios.db_mixed);
    const said = phaseDetails(f.run, bars);
    expect(said).toHaveLength(bars.length);
    expect(said[0]).toMatch(/^We sent requests as fast as it answered them/);
    bars.forEach((b, i) => {
      if (b.kind !== 'tryStep') return;
      const next = bars[i + 1];
      if (next?.kind === 'tryStep') expect(said[i]).toMatch(b.pass ? /next try asks for more\.$/ : /next try asks for less\.$/);
      else expect(said[i]).toMatch(/The search ends here/);
      if (b.pass === false) expect(said[i]).toMatch(/, but /);
    });
    const html = phaseChart(f.run, f.backend.scenarios.db_mixed, { id: 'p', subject: 'Gin', steps: 'tap' });
    expect(html).toContain('data-steps="tap"');
    expect(html.match(/<li data-phase-i=/g)).toHaveLength(bars.length);
    expect(html).toContain('data-phase-act="back"');
    expect(phaseChart(f.run, f.backend.scenarios.db_mixed, { id: 'p', subject: 'Gin', steps: 'auto' })).toContain('data-phase-act="play"');
    // Compare's charts have no walk-through.
    expect(phaseChart(f.run, f.backend.scenarios.db_mixed, { id: 'p', subject: 'Gin' })).not.toContain('phase-steps');
  });

  it('marks phases on the time axis, one mark for the search', async () => {
    const f = await page(V5, 'go-gin');
    const marks = phaseMarks(f.backend.scenarios.db_mixed).map(([, n]) => n);
    expect(marks.filter((n) => n === 'Search')).toHaveLength(1);
    expect(marks[0]).toBe('Peak');
  });
});

describe('step chart', () => {
  it('draws a deep run with the result pinned and every step in the table', async () => {
    const f = await page(DEEP, 'java-foam3-embedded');
    const r = f.backend.scenarios.db_read;
    expect(r.steps.length).toBeGreaterThan(2);
    const line = { key: 'java-foam3-embedded', name: f.backend.name, steps: r.steps, capped: r.loadgenBound };
    const tp = stepChart([line], { id: 's', mode: 'throughput', limitMs: 100, sustainable: r.stats.sustainable_rps?.median, capped: r.loadgenBound });
    const p99 = stepChart([line], { id: 's2', mode: 'p99', limitMs: 100 });
    expect(tp).toContain('result ');
    expect(p99).toContain('limit 100 ms');
    expect((p99.match(/<tr>/g) ?? []).length).toBe(r.steps.length + 1);
    for (const html of [tp, p99]) expect(html).not.toMatch(BAD);
    expect(words(p99)).toMatchSnapshot();
  });
});

describe('time series', () => {
  it('summarises each phase in its table', async () => {
    const f = await page(V5, 'go-gin');
    const r = f.backend.scenarios.db_mixed;
    const html = timeSeriesChart([{ key: 'go-gin', name: 'Gin', ts: r.timeseries }], {
      id: 't',
      title: 'Processor use over time',
      field: 'app_cpu',
      kind: 'percent',
      divideBy: 2,
      maxValue: 100,
      ceiling: 100,
      ceilingLabel: 'all its cores',
      marks: phaseMarks(r),
    });
    expect(html).toContain('>all its cores<');
    expect(html).toMatch(/<th scope="row">Warm-up \(0–\d+ s\)<\/th>/);
    expect(html).toMatch(/<th scope="row">Burst \(\d+–\d+ s\)<\/th>/);
    expect(html).not.toMatch(BAD);
    expect(words(html)).toMatchSnapshot();
  });

  it('says so when a field was not recorded', () => {
    expect(timeSeriesChart([{ key: 'a', name: 'A', ts: { t: [0, 1], series: {} } }], { id: 'x', title: 'X', field: 'rps', kind: 'whole' })).toContain('Not recorded');
  });

  it('writes memory in GB once it passes 1,000 MB', () => {
    const html = timeSeriesChart([{ key: 'a', name: 'A', ts: { t: [0, 1, 2], series: { m: [800, 1500, 1200] } } }], { id: 'x', title: 'Memory', field: 'm', kind: 'memory' });
    expect(html).toContain('1.5 GB');
    expect(html).not.toContain(' MB');
  });
});

describe('history chart', () => {
  it('draws one point per run with its release', () => {
    const html = historyChart([{ key: 'go-gin', name: 'Gin', values: [100, null, 300], versions: ['1.9', null, '1.10'] }], {
      id: 'h',
      title: 'History of Gin',
      labels: ['1 May 2026', '2 May 2026', '3 May 2026'],
      format: (v) => String(Math.round(v)),
      valueName: 'Requests a second',
    });
    // Two points in each of the two drawings (wide and phone).
    expect((html.match(/<circle/g) ?? []).length).toBe(4);
    expect(html).toContain('Gin 1.10, 3 May 2026: 300');
    expect(html).not.toMatch(BAD);
  });

  it('numbers repeated dates', () => {
    const e = (date: string) => ({ date }) as never;
    expect(runDates([e('2026-05-01'), e('2026-05-01'), e('2026-05-02')])).toEqual(['1 May 2026 (run 1)', '1 May 2026 (run 2)', '2 May 2026']);
  });

  it('never divides by zero', () => {
    expect(niceInterval(0)).toBe(1);
    expect(niceInterval(Number.NaN)).toBe(1);
    expect(niceInterval(87)).toBe(20);
  });
});

describe('framework page', () => {
  for (const [id, key] of [
    [V5, 'go-gin'],
    [V5, 'java-foam3-embedded'],
    [V4, 'ruby-rails'],
    [DEEP, 'dart-server-pod-v4.1.1'],
    [LEGACY, 'go-mux'],
  ] as const) {
    it(`draws ${key} in ${id} without NaN or undefined`, async () => {
      const f = await page(id, key);
      const html = frameworkPage(f);
      expect(html).not.toMatch(BAD);
      expect(html).toContain(f.backend.baseName);
      // Every test it ran has its own fold; the first is open.
      const tests = testsOf(f.run).filter((t) => f.backend.scenarios[t]);
      expect((html.match(/<details class="test-details"/g) ?? []).length).toBe(tests.length);
      expect(html).toContain(`<details class="test-details" id="test-${tests[0]}" open>`);
    });
  }

  it('says where it ranks in each test and what it was not measured in', async () => {
    const f = await page(V4, 'ruby-rails');
    const html = frameworkPage(f);
    expect(html).toMatch(/\d+(st|nd|rd|th) of \d+/);
    expect(html).toContain('Not measured: Read + save.');
  });

  it('lists its features with notes and docs links', async () => {
    const f = await page(V5, 'dart-server-pod');
    const html = frameworkPage(f);
    expect(html).toContain('Used on every request here');
    expect(html).toContain('>Docs<');
  });

  it('keeps history to runs on the same computer and method', async () => {
    const f = await page(V5, 'go-gin');
    const own = f.index[0];
    const runs = historyRuns(f.index, own);
    expect(runs.every((e) => e.methodology === own.methodology && e.kind !== 'latest')).toBe(true);
  });

  it('points a framework missing from the run to the runs that have it', async () => {
    const src = fixtures();
    const index = await loadIndex(src);
    const run = await loadSummary(V5, src);
    const html = notInRunPage('rust-axum', 'axum', { index, run });
    expect(html).toContain('Axum was not part of this run');
    expect(html).toContain(`?run=${V4}`);
  });
});
