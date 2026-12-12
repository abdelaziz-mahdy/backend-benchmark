// The ranking's speed bar (widgets/calm.dart SpeedBar): a track, the
// framework's colour for its share of the best, and a striped end when the
// result hit the testing tool's limit. Plain HTML and CSS, no script.

import { backendColor, towardBlack } from '../colors';

/** Bar length as a share (0..1) of [best]; never NaN. */
export function barShare(value: number | null, best: number): number {
  if (value === null || !(best > 0) || !(value > 0)) return 0;
  return Math.min(1, value / best);
}

/** A bar for [share] of the track in [key]'s colour. Decorative: the
 * number is always printed beside it. */
export function speedBar(key: string, share: number, capped: boolean, color?: string): string {
  const c = color ?? backendColor(key);
  const pct = (Math.max(0, Math.min(1, share)) * 100).toFixed(1);
  return `<span class="bar${capped ? ' capped' : ''}" aria-hidden="true" style="--c:${c};--ce:${towardBlack(c, 0.22)};--w:${pct}%"><span class="bar-fill"></span></span>`;
}
