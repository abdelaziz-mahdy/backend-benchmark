// A number across runs, one line per framework, ported from HistoryChart
// in benchmark-app/lib/widgets/charts.dart. Each point carries its value
// (and the release measured) as a tooltip; the table lists every run.

import { esc } from '../html';
import { c, colorVars, niceInterval, numbersTable, svgOpen } from './svg';

export interface HistoryLine {
  key: string;
  name: string;
  values: (number | null)[];
  /** The release each point was measured on, where known. */
  versions?: (string | null)[];
}

export interface HistoryOptions {
  id: string;
  title: string;
  /** One per run, oldest first: "12 December 2026". */
  labels: string[];
  format: (v: number) => string;
  /** Unit for the table head: "Requests a second". */
  valueName: string;
  /** A fixed top for the value axis. */
  top?: number;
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
const WIDE: Box = { W: 720, HT: 260, L: 64, R: 18, T: 14, B: 28 };
const NARROW: Box = { W: 360, HT: 230, L: 52, R: 12, T: 14, B: 28 };

export function historyChart(lines: HistoryLine[], o: HistoryOptions): string {
  const shown = lines.filter((l) => l.values.some((v) => v !== null && Number.isFinite(v)));
  if (!shown.length || !o.labels.length) return '<p class="small">No values.</p>';
  const maxY = Math.max(0, ...shown.flatMap((l) => l.values.filter((v): v is number => v !== null)));
  const step = o.top !== undefined ? o.top / 4 : niceInterval(maxY * 1.1);
  const top = o.top ?? Math.max(step, Math.ceil((maxY * 1.1) / step) * step);
  const n = o.labels.length;
  const drawAt = (box: Box): string => {
  const { W, HT, L, R, T, B } = box;
  const x = (i: number) => (n === 1 ? (L + W - R) / 2 : L + 20 + ((W - L - R - 40) * i) / (n - 1));
  const y = (v: number) => T + (HT - T - B) * (1 - v / top);
  const p: string[] = [];
  for (let g = 0; g <= top + 1e-9; g += step) {
    p.push(`<line class="grid" x1="${L}" x2="${W - R}" y1="${c(y(g))}" y2="${c(y(g))}"/><text class="axis" x="${L - 6}" y="${c(y(g) + 4)}" text-anchor="end">${esc(o.format(g))}</text>`);
  }
  // Labels: the first, the last, and as many between as fit.
  const room = Math.max(1, Math.floor((W - L - R) / 120));
  const every = Math.max(1, Math.ceil(n / room));
  o.labels.forEach((label, i) => {
    if (i !== n - 1 && i % every !== 0) return;
    if (i !== n - 1 && n - 1 - i < every) return;
    const anchor = n === 1 ? 'middle' : i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle';
    p.push(`<text class="axis" x="${c(x(i))}" y="${HT - 8}" text-anchor="${anchor}">${esc(label)}</text>`);
  });
  for (const l of shown) {
    let d = '';
    let pen = false;
    l.values.forEach((v, i) => {
      if (v === null) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${c(x(i))} ${c(y(v))}`;
      pen = true;
    });
    p.push(`<path class="line hist" data-key="${esc(l.key)}" style="${colorVars(l.key)}" d="${d}"/>`);
    l.values.forEach((v, i) => {
      if (v === null) return;
      const ver = l.versions?.[i];
      const tip = `${l.name}${ver ? ` ${ver}` : ''}, ${o.labels[i]}: ${o.format(v)}`;
      p.push(`<circle class="pt dot" data-key="${esc(l.key)}" style="${colorVars(l.key)}" cx="${c(x(i))}" cy="${c(y(v))}" r="4" data-tip="${esc(tip)}"><title>${esc(tip)}</title></circle>`);
    });
  }
  p.push(`<line class="axis-line" x1="${L}" x2="${W - R}" y1="${HT - B + 0.5}" y2="${HT - B + 0.5}"/>`);
  return p.join('');
  };
  const desc = shown
    .map((l) => {
      const vs = l.values.filter((v): v is number => v !== null);
      return `${l.name}: ${vs.length} ${vs.length === 1 ? 'run' : 'runs'}, from ${o.format(Math.min(...vs))} to ${o.format(Math.max(...vs))}; the latest ${o.format(vs[vs.length - 1])}`;
    })
    .join('. ');
  const many = shown.length > 1;
  const rows: string[][] = [];
  o.labels.forEach((label, i) => {
    for (const l of shown) {
      const v = l.values[i];
      if (v === null) continue;
      rows.push([`${many ? `${l.name}, ` : ''}${label}`, o.format(v), l.versions?.[i] ?? '—']);
    }
  });
  return `<figure class="history"><div class="only-wide">${svgOpen(`${o.id}-w`, WIDE.W, WIDE.HT, o.title, desc, 'chart line-chart')}${drawAt(WIDE)}</svg></div><div class="only-narrow">${svgOpen(`${o.id}-n`, NARROW.W, NARROW.HT, o.title, desc, 'chart line-chart')}${drawAt(NARROW)}</svg></div>${numbersTable(o.title, ['Run', o.valueName, 'Release'], rows, [false, true, false])}</figure>`;
}
