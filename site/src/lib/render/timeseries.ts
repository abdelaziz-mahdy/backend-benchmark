// One line per framework over time for one recorded field (requests a
// second, processor, memory), ported from TimeSeriesChart in
// benchmark-app/lib/widgets/charts.dart. Phase starts are dashed lines with
// their names; a ceiling (all its cores) is a dashed limit. The table under
// it gives the low, average and high of each phase rather than every
// second.

import { whole } from '../copy';
import { esc } from '../html';
import type { TimeSeries } from '../types';
import { c, colorVars, niceInterval, numbersTable, svgOpen } from './svg';

export type ValueFormat = 'whole' | 'percent' | 'mb' | 'gb';

/** A formatter for one axis: memory is MB or GB, never both. */
export function formatFor(kind: 'whole' | 'percent' | 'memory', top: number): ValueFormat {
  if (kind === 'memory') return top >= 1000 ? 'gb' : 'mb';
  return kind;
}

export function formatValue(f: ValueFormat, v: number): string {
  switch (f) {
    case 'whole':
      return whole(v);
    case 'percent':
      return `${Math.round(v)}%`;
    case 'mb':
      return `${whole(v)} MB`;
    case 'gb':
      return `${(v / 1024).toFixed(1)} GB`;
  }
}

export interface TimeLine {
  key: string;
  name: string;
  ts: TimeSeries;
  /** Overrides the identity colour (Compare). */
  color?: string;
}

export interface TimeSeriesOptions {
  id: string;
  title: string;
  field: string;
  kind: 'whole' | 'percent' | 'memory';
  /** Every value is divided by this (processor: per core to all cores). */
  divideBy?: number;
  /** Every value is capped at this (a share of cores never passes 100%). */
  maxValue?: number;
  ceiling?: number;
  ceilingLabel?: string;
  /** Phase starts: [seconds, name]. */
  marks?: [number, string][];
}

/** The drawing area at one size. Phones get their own, narrower drawing so
 * its words stay readable; CSS shows one. */
interface Box {
  W: number;
  HT: number;
  L: number;
  R: number;
  T: number;
  B: number;
}

const WIDE: Box = { W: 720, HT: 230, L: 58, R: 14, T: 16, B: 26 };
const NARROW: Box = { W: 360, HT: 210, L: 48, R: 8, T: 16, B: 26 };

interface Points {
  line: TimeLine;
  t: number[];
  v: number[];
}

function pointsOf(lines: TimeLine[], o: TimeSeriesOptions): Points[] {
  const out: Points[] = [];
  for (const line of lines) {
    const raw = line.ts.series[o.field];
    if (!raw) continue;
    const t: number[] = [];
    const v: number[] = [];
    for (let i = 0; i < line.ts.t.length && i < raw.length; i++) {
      const x = raw[i];
      if (x === null || !Number.isFinite(x)) continue;
      let y = x / (o.divideBy ?? 1);
      if (o.maxValue !== undefined) y = Math.min(o.maxValue, y);
      t.push(line.ts.t[i]);
      v.push(y);
    }
    if (t.length) out.push({ line, t, v });
  }
  return out;
}

/** At most [n] points, keeping the lowest and highest of each stretch so
 * drops and spikes still show. */
function thin(p: Points, n: number): Points {
  if (p.t.length <= n) return p;
  const size = Math.ceil(p.t.length / (n / 2));
  const t: number[] = [];
  const v: number[] = [];
  for (let a = 0; a < p.t.length; a += size) {
    let lo = a;
    let hi = a;
    for (let i = a; i < Math.min(p.t.length, a + size); i++) {
      if (p.v[i] < p.v[lo]) lo = i;
      if (p.v[i] > p.v[hi]) hi = i;
    }
    for (const i of lo <= hi ? [lo, hi] : [hi, lo]) {
      if (t.length && t[t.length - 1] === p.t[i]) continue;
      t.push(p.t[i]);
      v.push(p.v[i]);
    }
  }
  return { line: p.line, t, v };
}

/** Whether [lines] recorded [field] at all. */
export const hasField = (lines: TimeLine[], field: string) => lines.some((l) => (l.ts.series[field] ?? []).some((v) => v !== null));

interface Scale {
  maxT: number;
  top: number;
  step: number;
  fmt: ValueFormat;
}

function draw(b: Box, pts: Points[], s: Scale, o: TimeSeriesOptions): string {
  const { W, HT, L, R, T, B } = b;
  const x = (t: number) => L + ((W - L - R) * t) / s.maxT;
  const y = (v: number) => T + (HT - T - B) * (1 - v / s.top);
  const parts: string[] = [];
  for (let g = 0; g <= s.top + 1e-9; g += s.step) {
    parts.push(`<line class="grid" x1="${L}" x2="${W - R}" y1="${c(y(g))}" y2="${c(y(g))}"/>`);
    if (g < s.top - 1e-9 || g === 0) parts.push(`<text class="axis" x="${L - 6}" y="${c(y(g) + 4)}" text-anchor="end">${esc(formatValue(s.fmt, g))}</text>`);
  }
  const tStep = niceInterval(b === NARROW ? s.maxT * 0.6 : s.maxT);
  for (let t = 0; t < s.maxT - tStep * 0.3; t += tStep) {
    parts.push(`<text class="axis" x="${c(x(t))}" y="${HT - 6}" text-anchor="middle">${whole(t)}s</text>`);
  }
  let lastLabel = -Infinity;
  for (const [t, name] of o.marks ?? []) {
    if (t > s.maxT) continue;
    parts.push(`<line class="mark" x1="${c(x(t))}" x2="${c(x(t))}" y1="${T}" y2="${HT - B}"/>`);
    // A name too close to the one before is left to the table.
    if (x(t) - lastLabel > name.length * 6.5 + 6) {
      parts.push(`<text class="mark-label" x="${c(x(t) + 3)}" y="${T + 11}">${esc(name)}</text>`);
      lastLabel = x(t);
    }
  }
  if (o.ceiling !== undefined) {
    parts.push(`<line class="ceiling" x1="${L}" x2="${W - R}" y1="${c(y(o.ceiling))}" y2="${c(y(o.ceiling))}"/>`);
    if (o.ceilingLabel) parts.push(`<text class="ceiling-label" x="${W - R - 2}" y="${c(y(o.ceiling) - 4)}" text-anchor="end">${esc(o.ceilingLabel)}</text>`);
  }
  const single = pts.length === 1;
  for (const p of pts) {
    const d = p.t.map((t, i) => `${i ? 'L' : 'M'}${c(x(t))} ${c(y(p.v[i]))}`).join('');
    if (single) parts.push(`<path class="area" style="${colorVars(p.line.key, p.line.color)}" d="${d}L${c(x(p.t[p.t.length - 1]))} ${HT - B}L${c(x(p.t[0]))} ${HT - B}Z"/>`);
    parts.push(`<path class="line" style="${colorVars(p.line.key, p.line.color)}" d="${d}"/>`);
  }
  parts.push(`<line class="axis-line" x1="${L}" x2="${W - R}" y1="${HT - B + 0.5}" y2="${HT - B + 0.5}"/>`);
  return parts.join('');
}

/** The chart and its per-phase table; a short note when nothing was recorded. */
export function timeSeriesChart(lines: TimeLine[], o: TimeSeriesOptions): string {
  const pts = pointsOf(lines, o);
  if (!pts.length) return '<p class="small">Not recorded in this test.</p>';
  const maxT = Math.max(1, ...pts.flatMap((p) => p.t));
  const maxY = Math.max(0, ...pts.flatMap((p) => p.v));
  const top0 = o.ceiling === undefined ? maxY : Math.max(maxY, o.ceiling * 1.05);
  const step = niceInterval(top0);
  const top = Math.max(step, Math.ceil(top0 / step) * step);
  const fmt = formatFor(o.kind, top0);
  const s: Scale = { maxT, top, step, fmt };
  const who = pts.map((p) => p.line.name);
  const title = `${o.title}: ${who.join(', ')}`;
  const desc = pts
    .map((p) => `${p.line.name}: from ${formatValue(fmt, Math.min(...p.v))} to ${formatValue(fmt, Math.max(...p.v))} over ${whole(maxT)} seconds`)
    .join('. ');
  // Pointer values on wide screens only; phones read the table.
  const hover = {
    x0: WIDE.L,
    x1: WIDE.W - WIDE.R,
    t1: maxT,
    y0: WIDE.T,
    y1: WIDE.HT - WIDE.B,
    top,
    fmt,
    lines: pts.map((p) => ({ name: p.line.name, key: p.line.key, t: p.t, v: p.v.map((v) => Math.round(v * 10) / 10) })),
  };
  const wide = svgOpen(`${o.id}-w`, WIDE.W, WIDE.HT, title, desc, 'chart line-chart').replace('<svg ', `<svg data-hover="${esc(JSON.stringify(hover))}" `);
  const narrow = svgOpen(`${o.id}-n`, NARROW.W, NARROW.HT, title, desc, 'chart line-chart');
  const thinned = pts.map((p) => thin(p, 160));
  return `<figure class="over-time"><div class="only-wide">${wide}${draw(WIDE, pts, s, o)}</svg></div><div class="only-narrow">${narrow}${draw(NARROW, thinned, s, o)}</svg></div>${phaseTable(pts, o, fmt, maxT)}</figure>`;
}

/** Low, average and high of each phase (or of the whole test). */
function phaseTable(pts: Points[], o: TimeSeriesOptions, fmt: ValueFormat, maxT: number): string {
  const marks = (o.marks ?? []).filter(([t]) => t <= maxT);
  const spans: [string, number, number][] = [];
  if (!marks.length) spans.push(['Whole test', 0, maxT + 1]);
  else {
    if (marks[0][0] > 0) spans.push(['Warm-up', 0, marks[0][0]]);
    marks.forEach(([t, name], i) => spans.push([name, t, i + 1 < marks.length ? marks[i + 1][0] : maxT + 1]));
  }
  const many = pts.length > 1;
  const rows: string[][] = [];
  for (const [name, a, b] of spans) {
    for (const p of pts) {
      const vs = p.v.filter((_, i) => p.t[i] >= a && p.t[i] < b);
      if (!vs.length) continue;
      const avg = vs.reduce((s, v) => s + v, 0) / vs.length;
      rows.push([
        `${many ? `${p.line.name}, ` : ''}${name} (${whole(a)}–${whole(Math.min(b, maxT))} s)`,
        formatValue(fmt, Math.min(...vs)),
        formatValue(fmt, avg),
        formatValue(fmt, Math.max(...vs)),
      ]);
    }
  }
  return numbersTable(`${o.title}, by phase`, ['Phase', 'Lowest', 'Average', 'Highest'], rows, [false, true, true, true]);
}
