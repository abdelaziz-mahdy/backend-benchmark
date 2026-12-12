// The load steps of a deep run, ported from StepLoadChart in
// benchmark-app/lib/widgets/charts.dart: requested rate on a doubling
// axis; either what it handled (with the "handled everything" diagonal) or
// the 99-in-100 reply time (with the limit and the red zone above it).
// Hollow red points missed a limit; hollow amber squares stopped at the
// testing tool's limit. A pin marks the result.

import { msText, whole } from '../copy';
import { esc } from '../html';
import type { LoadStep } from '../types';
import { c, colorVars, numbersTable, svgOpen } from './svg';

export interface StepLine {
  key: string;
  name: string;
  steps: LoadStep[];
  /** Its result hit the testing tool's limit. */
  capped: boolean;
  /** Overrides the identity colour (Compare). */
  color?: string;
}

export type StepMode = 'throughput' | 'p99';

/** The tool, not the app, was the limit at [s]: flagged so, or it only
 * fell short of answering enough while the result hit the tool's limit. */
export function toolLimited(line: StepLine, s: LoadStep, limitMs: number): boolean {
  return s.k6Bound || (line.capped && !s.pass && s.p99 < limitMs && s.errorRate < 0.01);
}

export const anyToolLimited = (line: StepLine, limitMs: number) => line.steps.some((s) => !s.pass && toolLimited(line, s, limitMs));

export interface StepChartOptions {
  id: string;
  mode: StepMode;
  limitMs: number;
  /** The result, pinned when one framework is drawn. */
  sustainable?: number | null;
  capped?: boolean;
}

/** The drawing area at one size; phones get a narrower drawing. */
interface Box {
  W: number;
  HT: number;
  L: number;
  R: number;
  T: number;
  B: number;
}
const WIDE: Box = { W: 720, HT: 290, L: 66, R: 16, T: 26, B: 40 };
const NARROW: Box = { W: 360, HT: 260, L: 54, R: 10, T: 26, B: 40 };

const log2 = Math.log2;
const log10 = Math.log10;

function stepOutcome(line: StepLine, s: LoadStep, limitMs: number): string {
  if (s.pass) return 'kept up';
  return toolLimited(line, s, limitMs) ? "stopped at our testing tool's limit" : 'missed the limits';
}

export function stepChart(lines: StepLine[], o: StepChartOptions): string {
  const all = lines.flatMap((l) => l.steps).filter((s) => s.targetRps > 0);
  if (!all.length) return '<p class="small">No load steps were recorded.</p>';
  const base = Math.min(...all.map((s) => s.targetRps));
  const lx = (rps: number) => log2(Math.max(rps, 1) / base);
  const maxX = Math.max(1, lx(Math.max(...all.map((s) => s.targetRps))));
  const tp = o.mode === 'throughput';
  const yv = (s: LoadStep) => (tp ? lx(s.achievedRps) : log10(Math.max(s.p99, 0.1)));
  let minY = Math.min(...all.map(yv));
  let maxY = Math.max(...all.map(yv));
  if (tp) {
    minY = Math.min(minY, 0);
    maxY = Math.max(maxY, maxX);
  } else {
    minY = Math.min(minY, 0);
    maxY = Math.max(maxY, log10(o.limitMs * 3));
  }
  minY = Math.floor(minY);
  maxY = Math.max(minY + 1, Math.ceil(maxY));
  const drawAt = (box: Box): string => {
  const { W, HT, L, R, T, B } = box;
  const x = (v: number) => L + ((W - L - R) * v) / maxX;
  const y = (v: number) => T + (HT - T - B) * (1 - (v - minY) / (maxY - minY));
  const fmtX = (v: number) => whole(base * 2 ** v);
  const fmtY = (v: number) => {
    if (tp) return whole(base * 2 ** v);
    const ms = 10 ** v;
    if (ms >= 1000) return `${Math.round(ms / 1000)} s`;
    return ms >= 1 ? `${Math.round(ms)} ms` : `${ms.toFixed(1)} ms`;
  };
  const p: string[] = [];
  if (!tp) {
    const ly = y(log10(o.limitMs));
    p.push(`<rect class="red-zone" x="${L}" y="${T}" width="${W - L - R}" height="${c(Math.max(0, ly - T))}"/>`);
  }
  for (let g = minY + 1; g <= maxY; g++) {
    p.push(`<line class="grid" x1="${L}" x2="${W - R}" y1="${c(y(g))}" y2="${c(y(g))}"/><text class="axis" x="${L - 6}" y="${c(y(g) + 4)}" text-anchor="end">${esc(fmtY(g))}</text>`);
  }
  const every = maxX > (box === NARROW ? 4 : 8) ? 2 : 1;
  for (let k = Math.round(maxX); k >= 0; k -= every) {
    p.push(`<text class="axis" x="${c(x(k))}" y="${HT - B + 16}" text-anchor="${k === Math.round(maxX) ? 'end' : 'middle'}">${esc(fmtX(k))}</text>`);
  }
  p.push(`<text class="axis-name" x="${c((L + W - R) / 2)}" y="${HT - 4}" text-anchor="middle">requests a second asked for</text>`);
  p.push(`<text class="axis-name" x="4" y="12">${tp ? 'handled a second' : '99 in 100 within'}</text>`);
  if (tp) p.push(`<line class="diagonal" x1="${c(x(0))}" y1="${c(y(0))}" x2="${c(x(maxX))}" y2="${c(y(maxX))}"/>`);
  else {
    const ly = y(log10(o.limitMs));
    p.push(`<line class="limit" x1="${L}" x2="${W - R}" y1="${c(ly)}" y2="${c(ly)}"/><text class="limit-label" x="${L + 4}" y="${c(ly - 4)}">limit ${esc(msText(o.limitMs))}</text>`);
  }
  const single = lines.length === 1;
  if (single && o.sustainable && o.sustainable > 0) {
    const px = x(lx(o.sustainable));
    p.push(`<line class="pin" x1="${c(px)}" x2="${c(px)}" y1="${T}" y2="${HT - B}"/><text class="pin-label" x="${c(px - 4)}" y="${tp ? T + 12 : HT - B - 6}" text-anchor="end">result ${whole(o.sustainable)}${o.capped ? '+' : ''}</text>`);
  }
  for (const line of lines) {
    const st = line.steps.filter((s) => s.targetRps > 0);
    if (!st.length) continue;
    const d = st.map((s, i) => `${i ? 'L' : 'M'}${c(x(lx(s.targetRps)))} ${c(y(yv(s)))}`).join('');
    if (single) p.push(`<path class="area" style="${colorVars(line.key, line.color)}" d="${d}L${c(x(lx(st[st.length - 1].targetRps)))} ${HT - B}L${c(x(lx(st[0].targetRps)))} ${HT - B}Z"/>`);
    p.push(`<path class="line" style="${colorVars(line.key, line.color)}" d="${d}"/>`);
    for (const s of st) {
      const px = c(x(lx(s.targetRps)));
      const py = c(y(yv(s)));
      const tip = `${line.name}, asked for ${whole(s.targetRps)} a second: handled ${whole(s.achievedRps)} · 99 in 100 within ${msText(s.p99)}${s.errorRate > 0 ? ` · ${(s.errorRate * 100).toFixed(2)}% failed` : ''}${s.pass ? '' : ` · ${stepOutcome(line, s, o.limitMs)}`}`;
      if (!s.pass && toolLimited(line, s, o.limitMs))
        p.push(`<rect class="pt tool" x="${c(Number(px) - 3.5)}" y="${c(Number(py) - 3.5)}" width="7" height="7" data-tip="${esc(tip)}"><title>${esc(tip)}</title></rect>`);
      else
        p.push(
          `<circle class="pt ${s.pass ? 'ok' : 'bad'}" style="${colorVars(line.key, line.color)}" cx="${px}" cy="${py}" r="${s.pass ? 3 : 4}" data-tip="${esc(tip)}"><title>${esc(tip)}</title></circle>`,
        );
    }
  }
  p.push(`<line class="axis-line" x1="${L}" x2="${W - R}" y1="${HT - B + 0.5}" y2="${HT - B + 0.5}"/>`);
  return p.join('');
  };
  const what = tp ? 'Requests handled at each step' : 'Reply time 99 in 100 beat, at each step';
  const desc = lines
    .map((l) => `${l.name}: ${l.steps.length} steps from ${whole(l.steps[0]?.targetRps ?? 0)} to ${whole(l.steps[l.steps.length - 1]?.targetRps ?? 0)} a second; ${l.steps.filter((s) => s.pass).length} kept up`)
    .join('. ');
  const rows = lines.flatMap((l) =>
    l.steps.map((s) => [
      `${lines.length > 1 ? `${l.name}, ` : ''}${whole(s.targetRps)} a second`,
      whole(s.achievedRps),
      msText(s.p99),
      `${(s.errorRate * 100).toFixed(2)}%`,
      stepOutcome(l, s, o.limitMs),
    ]),
  );
  // Both charts of a test draw the same steps: the table goes under the second.
  const table = tp ? '' : numbersTable('Each load step', ['Asked for', 'Handled a second', '99 in 100 within', 'Failed', 'Outcome'], rows, [false, true, true, true, false]);
  const title = `${what}: ${lines.map((l) => l.name).join(', ')}`;
  return `<figure class="steps"><div class="only-wide">${svgOpen(`${o.id}-w`, WIDE.W, WIDE.HT, title, desc, 'chart line-chart')}${drawAt(WIDE)}</svg></div><div class="only-narrow">${svgOpen(`${o.id}-n`, NARROW.W, NARROW.HT, title, desc, 'chart line-chart')}${drawAt(NARROW)}</svg></div>${table}</figure>`;
}
