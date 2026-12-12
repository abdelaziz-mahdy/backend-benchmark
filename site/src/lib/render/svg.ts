// What every chart shares: a nice axis step, coordinates without long
// decimals, the framework colour as CSS variables (lighter in dark mode,
// a little darker in light mode, as identityColor in the Flutter app), and
// the "numbers as a table" fold under each chart.

import { backendColor, towardBlack } from '../colors';
import { esc } from '../html';

/** A step for about five gridlines up to [max]: 1, 2, 2.5 or 5 × 10^n. */
export function niceInterval(max: number): number {
  if (!(max > 0) || !Number.isFinite(max)) return 1;
  const raw = max / 5;
  const mag = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 2.5, 5, 10]) if (raw <= m * mag) return m * mag;
  return 10 * mag;
}

/** A coordinate with at most one decimal; never NaN. */
export function c(v: number): string {
  if (!Number.isFinite(v)) return '0';
  return String(Math.round(v * 10) / 10);
}

/** style="--c:…;--cl:…" for a framework's line or bar. */
/** [color] overrides the identity colour: Compare gives two frameworks of
 * one language different colours. */
export function colorVars(key: string, color?: string): string {
  const c = color ?? backendColor(key);
  return `--c:${c};--cl:${towardBlack(c, 0.25)}`;
}

/** The opening of a chart's <svg>: sized by its viewBox, labelled by its
 * own <title> and <desc>. */
export function svgOpen(id: string, w: number, h: number, title: string, desc: string, cls = 'chart'): string {
  return `<svg class="${cls}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-labelledby="${id}-t ${id}-d" preserveAspectRatio="xMidYMid meet"><title id="${id}-t">${esc(title)}</title><desc id="${id}-d">${esc(desc)}</desc>`;
}

/** The numbers behind a chart, as a real table in a fold under it. */
export function numbersTable(caption: string, head: string[], rows: string[][], numeric: boolean[] = []): string {
  if (!rows.length) return '';
  const th = head.map((h, i) => `<th scope="col"${numeric[i] ? ' class="num"' : ''}>${esc(h)}</th>`).join('');
  const body = rows
    .map(
      (r) =>
        `<tr>${r
          .map((v, i) => (i === 0 ? `<th scope="row">${esc(v)}</th>` : `<td${numeric[i] ? ' class="num"' : ''}>${esc(v)}</td>`))
          .join('')}</tr>`,
    )
    .join('');
  return `<details class="chart-numbers"><summary>The numbers</summary><div class="table-scroll"><table><caption>${esc(caption)}</caption><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table></div></details>`;
}

/** Unique ids for charts on one page. */
export function idMaker(prefix: string): () => string {
  let n = 0;
  return () => `${prefix}-${++n}`;
}
