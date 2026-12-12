// Values under the pointer on charts. Lines over time carry their points
// in data-hover; a guide line follows the pointer and a tip shows each
// line's value at that second. Points with data-tip (load steps, history)
// show their text. Every number is also in the table under each chart, so
// this only saves a click. One listener on the document: charts drawn later
// (?run=) need no wiring.

import { whole } from '../lib/copy';
import { formatValue, type ValueFormat } from '../lib/render/timeseries';

interface Hover {
  x0: number;
  x1: number;
  t1: number;
  y0: number;
  y1: number;
  top: number;
  fmt: ValueFormat;
  lines: { name: string; key: string; t: number[]; v: number[] }[];
}

const tipEl = document.createElement('div');
tipEl.className = 'chart-tip';
tipEl.setAttribute('aria-hidden', 'true');
tipEl.hidden = true;
document.body.append(tipEl);

const SVG = 'http://www.w3.org/2000/svg';
const parsed = new WeakMap<SVGSVGElement, Hover | null>();
let guide: SVGLineElement | null = null;

function hoverOf(svg: SVGSVGElement): Hover | null {
  if (!parsed.has(svg)) {
    try {
      parsed.set(svg, JSON.parse(svg.dataset.hover ?? 'null') as Hover | null);
    } catch {
      parsed.set(svg, null);
    }
  }
  return parsed.get(svg) ?? null;
}

function nearest(t: number[], at: number): number {
  let lo = 0;
  let hi = t.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (t[mid] < at) lo = mid;
    else hi = mid;
  }
  return Math.abs(t[lo] - at) <= Math.abs(t[hi] - at) ? lo : hi;
}

function place(x: number, y: number): void {
  tipEl.hidden = false;
  const w = tipEl.offsetWidth;
  const left = Math.min(window.innerWidth - w - 8, Math.max(8, x + 14));
  tipEl.style.left = `${left}px`;
  tipEl.style.top = `${Math.max(8, y - tipEl.offsetHeight - 12)}px`;
}

function hide(): void {
  tipEl.hidden = true;
  guide?.remove();
  guide = null;
}

function showLines(svg: SVGSVGElement, h: Hover, e: PointerEvent): void {
  const box = svg.getBoundingClientRect();
  const vb = svg.viewBox.baseVal;
  const vx = ((e.clientX - box.left) * vb.width) / box.width;
  if (vx < h.x0 || vx > h.x1) return hide();
  const at = ((vx - h.x0) / (h.x1 - h.x0)) * h.t1;
  const rows: string[] = [];
  let shownT = at;
  for (const l of h.lines) {
    if (!l.t.length) continue;
    const i = nearest(l.t, at);
    shownT = l.t[i];
    rows.push(`${h.lines.length > 1 ? `${l.name}: ` : ''}${formatValue(h.fmt, l.v[i])}`);
  }
  if (!rows.length) return hide();
  const gx = h.x0 + ((h.x1 - h.x0) * shownT) / h.t1;
  if (!guide || guide.ownerSVGElement !== svg) {
    guide?.remove();
    guide = document.createElementNS(SVG, 'line');
    guide.setAttribute('class', 'guide');
    svg.append(guide);
  }
  guide.setAttribute('x1', String(gx));
  guide.setAttribute('x2', String(gx));
  guide.setAttribute('y1', String(h.y0));
  guide.setAttribute('y2', String(h.y1));
  tipEl.textContent = '';
  const head = document.createElement('strong');
  head.textContent = `${whole(shownT)} s`;
  tipEl.append(head);
  for (const r of rows) {
    const line = document.createElement('span');
    line.textContent = r;
    tipEl.append(line);
  }
  place(e.clientX, e.clientY);
}

document.addEventListener('pointermove', (e) => {
  const target = e.target as Element | null;
  const point = target?.closest?.('[data-tip]');
  if (point) {
    guide?.remove();
    guide = null;
    tipEl.textContent = point.getAttribute('data-tip') ?? '';
    place(e.clientX, e.clientY);
    return;
  }
  const svg = target?.closest?.('svg[data-hover]') as SVGSVGElement | null;
  const h = svg && hoverOf(svg);
  if (svg && h) showLines(svg, h, e);
  else if (!tipEl.hidden) hide();
});
document.addEventListener('pointerleave', hide);
window.addEventListener('scroll', hide, { passive: true, capture: true });
window.addEventListener('wheel', hide, { passive: true });
