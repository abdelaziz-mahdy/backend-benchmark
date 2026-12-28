// What happened in each phase of a quick run, ported from
// benchmark-app/lib/widgets/phase_chart.dart: one column per phase, a bar
// for what it answered, a dashed outline for what was asked, the 99-in-100
// reply time and the outcome under it. Two drawings: every column for wide
// screens, and one where the search tries share a "Search" column for
// phones; CSS shows one.

import { capFirst, joinAnd, msText, recoverySentence, shortReason, whole } from '../copy';
import { esc } from '../html';
import { param, searchesLimit, sloOf } from '../metrics';
import type { Phase, RunSummary, ScenarioResult } from '../types';
import { c, numbersTable, svgOpen } from './svg';

export type PhaseKind = 'peak' | 'hold' | 'tryStep' | 'confirm' | 'burst';

export interface PhaseBar {
  kind: PhaseKind;
  /** "Peak", "Hold 80%", "Try 3", "Confirm", "Burst 2×". */
  label: string;
  achieved: number;
  /** What was asked for; null for the peak (sent as fast as it replied). */
  asked: number | null;
  p99Ms: number;
  /** Within the limits (holds, tries, confirm); null for peak and burst. */
  pass: boolean | null;
  /** "held 60 s", "too slow", "16% failed". */
  outcome: string;
  /** Share of requests that failed, 0..1. */
  errorRate: number;
}

const isProbe = (p: Phase) => p.name.startsWith('probe');
const isHold = (p: Phase) => p.name === 'sustained' || p.name === 'fallback';

/** The phases of [r] in time order; empty for runs that are not quick. */
export function phaseBars(run: RunSummary, r: ScenarioResult): PhaseBar[] {
  const q = r.quick;
  if (!q) return [];
  const peak = q.peakRps ?? 0;
  const holdS = param(run, 'sustain_seconds');
  const fallbackS = param(run, 'fallback_seconds');
  const confirmS = param(run, 'confirm_seconds');
  const factor = param(run, 'burst_factor') ?? 2;
  const share = (target: number) => (peak <= 0 ? 'Hold' : `Hold ${Math.round((target / peak) * 20) * 5}%`);
  const outcome = (p: { pass: boolean; achievedRps: number; targetRps: number; p99Ms: number; errorRate: number }, s: number | null) =>
    p.pass ? (s === null ? 'held' : `held ${whole(s)} s`) : shortReason(run, p.achievedRps, p.targetRps, p.p99Ms, p.errorRate);
  const burstLabel = `Burst ${Number.isInteger(factor) ? factor : factor.toFixed(1)}×`;
  const burstOutcome = (e: number) => (e >= 0.005 ? `${Math.round(e * 100)}% failed` : 'none failed');
  const fixed = (kind: PhaseKind, label: string, p: Phase, s: number | null): PhaseBar => ({
    kind,
    label,
    achieved: p.achievedRps,
    asked: p.targetRps,
    p99Ms: p.p99Ms,
    pass: p.pass,
    outcome: outcome(p, s),
    errorRate: p.errorRate,
  });

  if (r.phases.length) {
    const probes = r.phases.filter(isProbe);
    const best = probes.length ? probes.reduce((a, b) => (b.achievedRps > a.achievedRps ? b : a)) : null;
    let tries = 0;
    let confirms = 0;
    const out: PhaseBar[] = [];
    for (const p of r.phases) {
      if (isProbe(p)) {
        if (p === best)
          out.push({ kind: 'peak', label: 'Peak', achieved: p.achievedRps, asked: null, p99Ms: p.p99Ms, pass: null, outcome: 'the most it answered', errorRate: p.errorRate });
      } else if (isHold(p)) out.push(fixed('hold', share(p.targetRps), p, p.name === 'sustained' ? holdS : fallbackS));
      else if (p.name === 'search') out.push(fixed('tryStep', `Try ${++tries}`, p, null));
      else if (p.name === 'confirm') out.push(fixed('confirm', ++confirms === 1 ? 'Confirm' : 'Confirm again', p, confirmS));
      else if (p.name === 'burst')
        out.push({ kind: 'burst', label: burstLabel, achieved: p.achievedRps, asked: p.targetRps, p99Ms: p.p99Ms, pass: null, outcome: burstOutcome(p.errorRate), errorRate: p.errorRate });
    }
    return out;
  }
  // Older quick results: the holds are the recorded steps, busiest first.
  const holds = [...r.steps].sort((a, b) => b.targetRps - a.targetRps);
  const out: PhaseBar[] = [];
  if (q.peakRps !== null)
    out.push({ kind: 'peak', label: 'Peak', achieved: q.peakRps, asked: null, p99Ms: q.probeP99Ms ?? 0, pass: null, outcome: 'the most it answered', errorRate: 0 });
  for (const s of holds)
    out.push({
      kind: 'hold',
      label: share(s.targetRps),
      achieved: s.achievedRps,
      asked: s.targetRps,
      p99Ms: s.p99,
      pass: s.pass,
      outcome: outcome({ pass: s.pass, achievedRps: s.achievedRps, targetRps: s.targetRps, p99Ms: s.p99, errorRate: s.errorRate }, null),
      errorRate: s.errorRate,
    });
  if (q.burstRps !== null && q.burstAchievedRps !== null) {
    const ok = q.burstAchievedRps * (1 - (q.burstErrorRate ?? 0));
    out.push({ kind: 'burst', label: burstLabel, achieved: ok, asked: q.burstRps, p99Ms: q.burstP99Ms ?? 0, pass: null, outcome: burstOutcome(q.burstErrorRate ?? 0), errorRate: q.burstErrorRate ?? 0 });
  }
  return out;
}

/** Why a step missed, as the rest of a sentence: "99 in 100 replies took
 * 2.2 s, over the 100 ms limit". */
function missText(run: RunSummary, b: PhaseBar): string {
  const slo = sloOf(run);
  if (b.p99Ms >= slo.p99Ms) return `99 in 100 replies took ${msText(b.p99Ms)}, over the ${msText(slo.p99Ms)} limit`;
  if (b.errorRate >= slo.errorRate) return `${percent(b.errorRate)} of requests failed`;
  if (b.asked !== null && b.asked > 0 && b.achieved < b.asked * slo.servedRatio)
    return `it answered only ${Math.floor((b.achieved / b.asked) * 100)}% of what was asked`;
  return 'it missed a limit';
}

const percent = (x: number) => `${x < 0.01 ? (x * 100).toFixed(1) : Math.round(x * 100)}%`;

/** One plain sentence or two per phase: what it asked for, what it got,
 * and what that meant for the next phase. */
export function phaseDetails(run: RunSummary, bars: PhaseBar[]): string[] {
  const n = (k: string, d: number) => param(run, k) ?? d;
  const workers = run.params.probe_workers;
  const inFlight = Array.isArray(workers) && workers.length ? joinAnd(workers.map(String)) : '256';
  const best = bars.filter((b) => (b.kind === 'tryStep' || b.kind === 'hold') && b.pass).reduce((m, b) => Math.max(m, b.achieved), 0);
  return bars.map((b, i) => {
    const next = bars[i + 1];
    const asked = b.asked === null ? '' : `asked for ${whole(b.asked)} a second`;
    const within = `99 in 100 replies came back within ${msText(b.p99Ms)}`;
    switch (b.kind) {
      case 'peak':
        return `We sent requests as fast as it answered them, ${inFlight} at once. The most it answered was ${whole(b.achieved)} a second. The search starts from here.`;
      case 'tryStep': {
        const said = b.pass
          ? `${capFirst(asked)} for ${whole(n('search_step_seconds', 15))} s and got ${whole(b.achieved)}; ${within}. It held.`
          : `${capFirst(asked)} and got ${whole(b.achieved)}, but ${missText(run, b)}.`;
        if (next?.kind === 'tryStep') return `${said} ${b.pass ? 'So the next try asks for more.' : next.asked === b.asked ? 'That was only its start, so it runs once more.' : 'So the next try asks for less.'}`;
        return `${said} The search ends here${best > 0 ? `: the best rate that held was ${whole(best)} a second` : ''}.`;
      }
      case 'hold':
        return b.pass
          ? `${capFirst(asked)} and got ${whole(b.achieved)}; ${within}. It held, so this is the result.`
          : `${capFirst(asked)} and got ${whole(b.achieved)}, but ${missText(run, b)}. ${next?.kind === 'hold' ? 'So the next hold asks for less.' : ''}`.trim();
      case 'confirm':
        return b.pass
          ? `The best rate the search found, held for ${whole(n('confirm_seconds', 30))} s: ${whole(b.achieved)} a second; ${within}. This is the result.`
          : `${capFirst(asked)} and got ${whole(b.achieved)}, but ${missText(run, b)}. ${next?.kind === 'confirm' ? (next.asked === b.asked ? 'It gets a second try.' : 'So it confirms a lower rate next.') : 'Nothing held for the whole confirm.'}`;
      case 'burst':
        return `${capFirst(asked)}, ${n('burst_factor', 2)}× the peak, for ${whole(n('burst_seconds', 10))} s, to see what gets through. It answered ${whole(b.achieved)} a second and ${b.errorRate >= 0.005 ? `${percent(b.errorRate)} failed` : 'none failed'}.`;
    }
  });
}


const fillClass = (pass: boolean | null) => (pass === true ? 'ok' : pass === false ? 'bad' : 'none');

/** "Peak: 26,000 a second, 99 in 100 within 8.8 ms, the most it answered." */
export function phaseSentence(bars: PhaseBar[]): string {
  return bars
    .map(
      (b) =>
        `${b.label}: ${whole(b.achieved)} a second${b.asked === null ? '' : ` of ${whole(b.asked)} asked`}, 99 in 100 within ${msText(b.p99Ms)}, ${b.outcome}`,
    )
    .join('. ');
}

const H = 150; // bar area
const TOP = 26; // room for the value over the tallest bar

type Column = { kind: 'bar'; bar: PhaseBar; i: number } | { kind: 'search'; label: string; tries: PhaseBar[]; first: number };

/** Words broken into lines of at most [max] characters. */
export function wrapWords(text: string, max: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const w of text.split(' ')) {
    if (line && (line + ' ' + w).length > max) {
      out.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) out.push(line);
  return out;
}

const LINE = 16.5;

/** The words under one column: its name, the reply time, the outcome. */
function captions(col: Column): { cls: string; text: string }[] {
  if (col.kind === 'search') {
    const held = col.tries.filter((t) => t.pass === true).length;
    return [
      { cls: 'phase-label', text: col.label },
      { cls: 'phase-sub', text: `${col.tries.length} tries` },
      { cls: 'phase-sub ok', text: `${held} held` },
    ];
  }
  const b = col.bar;
  return [
    { cls: 'phase-label', text: b.label },
    // No-break spaces: "99% in" and "9.7 ms" each stay on one line.
    { cls: 'phase-sub', text: `99% in ${msText(b.p99Ms).replace(' ', ' ')}` },
    { cls: `phase-sub${b.pass === false ? ' bad' : b.pass === true ? ' ok' : ''}`, text: b.outcome },
  ];
}

/** Columns of bars with their captions; returns the drawing and its height. */
function drawColumns(cols: Column[], colW: number, max: number, font: number): { svg: string; height: number } {
  const out: string[] = [];
  const base = TOP + H;
  const y = (v: number) => base - Math.max(2, Math.min(H, (H * v) / max));
  // About 6.6 units a character at the caption size; names are bolder.
  const subMax = Math.max(6, Math.floor((colW * 0.96) / 6.6));
  const labelMax = Math.max(5, Math.floor((colW * 0.96) / (font * 0.6)));
  const lines = cols.map((col) => captions(col).flatMap((cap) => wrapWords(cap.text, cap.cls === 'phase-label' ? labelMax : subMax).map((text) => ({ cls: cap.cls, text }))));
  const most = Math.max(...lines.map((l) => l.length));
  cols.forEach((col, i) => {
    const x0 = i * colW;
    const cx = x0 + colW / 2;
    if (col.kind === 'bar') {
      out.push(`<g class="phase-col" data-phase-i="${col.i}">`);
      const b = col.bar;
      const w = colW * 0.66;
      const top = y(b.achieved);
      // Rounded at the top only: the radius never exceeds the bar.
      const r = Math.min(4, (base - top) / 2);
      out.push(
        `<path class="phase-bar ${fillClass(b.pass)}" d="M${c(cx - w / 2)} ${base}V${c(top + r)}Q${c(cx - w / 2)} ${c(top)} ${c(cx - w / 2 + r)} ${c(top)}H${c(cx + w / 2 - r)}Q${c(cx + w / 2)} ${c(top)} ${c(cx + w / 2)} ${c(top + r)}V${base}Z"/>`,
      );
      let labelY = top - 6;
      if (b.asked !== null) {
        const askTop = base - Math.min(H, (H * b.asked) / max);
        if (askTop < top - 1) {
          out.push(`<path class="phase-ask" d="M${c(cx - w / 2)} ${base}V${c(askTop)}H${c(cx + w / 2)}V${base}"/>`);
          if (top - askTop < 20) labelY = askTop - 6;
        }
      }
      out.push(`<text class="phase-value" x="${c(cx)}" y="${c(Math.max(12, labelY))}">${whole(b.achieved)}</text>`);
    } else {
      out.push(`<g class="phase-col">`);
      const n = col.tries.length;
      const inner = colW * 0.86;
      const gap = 2;
      const w = (inner - gap * (n - 1)) / n;
      col.tries.forEach((t, j) => {
        const bx = x0 + (colW - inner) / 2 + j * (w + gap);
        const top = y(t.achieved);
        out.push(
          `<rect class="phase-bar ${fillClass(t.pass)}" data-phase-i="${col.first + j}" x="${c(bx)}" y="${c(top)}" width="${c(w)}" height="${c(base - top)}" rx="1.5"/>`,
        );
      });
    }
    lines[i].forEach((l, k) => {
      const size = l.cls === 'phase-label' ? ` font-size="${font}"` : '';
      out.push(`<text class="${l.cls}" x="${c(cx)}" y="${c(base + 20 + k * LINE)}"${size}>${esc(l.text)}</text>`);
    });
    out.push('</g>');
  });
  out.push(`<line class="phase-base" x1="0" x2="${cols.length * colW}" y1="${base + 0.5}" y2="${base + 0.5}"/>`);
  return { svg: out.join(''), height: Math.ceil(base + 20 + (most - 1) * LINE + 8) };
}

export interface PhaseChartOptions {
  id: string;
  /** "Gin, Read + save": what the chart is of. */
  subject: string;
  /** The top of the scale, so charts side by side share it. */
  top?: number;
  /** Only the folded drawing, with narrow columns: Compare's side-by-side
   * columns, where the wide drawing would shrink its words too far. */
  compact?: boolean;
  /** The legend under the chart; Compare shows it once under them all. */
  legend?: boolean;
  /** A sentence per phase with Back/Next under the chart: 'auto' also plays
   * through them once the chart scrolls into view (How we test), 'tap'
   * waits for a click (a framework's page). Without script every sentence
   * shows as a list. */
  steps?: 'auto' | 'tap';
}

/** The phase chart, its legend and its numbers. Two drawings: one column
 * per phase for wide screens; for phones, narrower columns with wrapped
 * words and the search tries in one "Search" column. */
export function phaseChart(run: RunSummary, r: ScenarioResult, opts: PhaseChartOptions): string {
  const bars = phaseBars(run, r);
  if (!bars.length) return '<p class="small">No phases were recorded for this test.</p>';
  const max = opts.top ?? Math.max(1, ...bars.map((b) => b.achieved));
  const title = `What happened in each phase: ${opts.subject}`;
  const desc = phaseSentence(bars);
  const wideCols: Column[] = bars.map((bar, i) => ({ kind: 'bar', bar, i }));
  const colW = 112;
  const w = drawColumns(wideCols, colW, max, 14.5);
  const wide = `${svgOpen(`${opts.id}-w`, wideCols.length * colW, w.height, title, desc, 'chart phase-chart')}${w.svg}</svg>`;
  // Search tries share one column; in Compare's narrow columns repeated
  // confirms do too.
  const folds: [PhaseKind, string][] = opts.compact ? [['tryStep', 'Search'], ['confirm', 'Confirm']] : [['tryStep', 'Search']];
  const narrowCols: Column[] = [];
  const shown = new Set<PhaseKind>();
  bars.forEach((bar, i) => {
    const fold = folds.find(([k]) => k === bar.kind);
    const group = fold ? bars.filter((b) => b.kind === fold[0]) : [];
    if (!fold || group.length < 2) narrowCols.push({ kind: 'bar', bar, i });
    else if (!shown.has(fold[0])) {
      shown.add(fold[0]);
      // Folded phases are back to back, so the first one's index is enough.
      narrowCols.push({ kind: 'search', label: fold[1], tries: group, first: i });
    }
  });
  const nW = opts.compact ? 64 : 84;
  const n = drawColumns(narrowCols, nW, max, 13.5);
  const narrow = `${svgOpen(`${opts.id}-n`, narrowCols.length * nW, n.height, title, desc, 'chart phase-chart')}${n.svg}</svg>`;
  const svg = opts.compact ? narrow : `<div class="only-wide">${wide}</div><div class="only-narrow">${narrow}</div>`;
  const rows = bars.map((b) => [b.label, b.asked === null ? 'as fast as it replied' : whole(b.asked), whole(b.achieved), msText(b.p99Ms), b.outcome]);
  const table = numbersTable(
    `Each phase of ${opts.subject}`,
    ['Phase', 'Asked a second', 'Handled a second', '99 in 100 within', 'Outcome'],
    rows,
    [false, true, true, true, false],
  );
  const steps = opts.steps ? phaseSteps(opts.id, bars, phaseDetails(run, bars), opts.steps) : '';
  const attrs = opts.steps ? ` data-steps="${opts.steps}"` : '';
  return `<figure class="phase"${attrs}>${svg}${steps}${opts.legend === false ? '' : phaseLegend(run, bars)}${table}</figure>`;
}

/** The sentence for each phase, then Back (or Pause) and Next. Without
 * script the controls stay hidden and every sentence shows. */
function phaseSteps(id: string, bars: PhaseBar[], details: string[], mode: 'auto' | 'tap'): string {
  const items = bars
    .map((b, i) => `<li data-phase-i="${i}"${i === 0 ? ' class="now"' : ''}><strong>${esc(b.label)}.</strong> ${esc(details[i])}</li>`)
    .join('');
  const left =
    mode === 'auto'
      ? `<button type="button" class="button" data-phase-act="play">Pause</button>`
      : `<button type="button" class="button" data-phase-act="back">Back</button>`;
  return `<div class="phase-steps"><ol class="phase-list" id="${id}-steps" aria-live="polite">${items}</ol><div class="phase-controls" hidden>${left}<span class="phase-count" aria-hidden="true">1 of ${bars.length}</span><button type="button" class="button primary" data-phase-act="next" aria-controls="${id}-steps">Next</button></div></div>`;
}

/** One plain line for each kind of phase shown, then the colours. */
export function phaseLegend(run: RunSummary, bars: PhaseBar[]): string {
  const kinds = new Set(bars.map((b) => b.kind));
  const n = (k: string, d: string) => {
    const v = param(run, k);
    return v === null ? d : whole(v);
  };
  const workers = run.params.probe_workers;
  const inFlight = Array.isArray(workers) && workers.length ? joinAnd(workers.map(String)) : '256';
  const burst = n('burst_factor', '2');
  const lines: [string, string][] = [];
  if (kinds.has('peak'))
    lines.push([
      'Peak',
      searchesLimit(run)
        ? `the most it answered with ${inFlight} requests at once, the better of the two tries.`
        : `the most it answered with ${inFlight} requests at once.`,
    ]);
  if (kinds.has('hold'))
    lines.push([
      'Hold',
      `a steady rate, a share of the peak, for ${n('sustain_seconds', '60')} s, then lower ones for ${n('fallback_seconds', '30')} s; the highest that held is the result.`,
    ]);
  if (kinds.has('tryStep'))
    lines.push(['Search', `steps of ${n('search_step_seconds', '15')} s at one rate each (Try 1, Try 2…), searching for the highest it can hold.`]);
  if (kinds.has('confirm')) lines.push(['Confirm', `the best rate found, held for ${n('confirm_seconds', '30')} s; this is the result.`]);
  if (kinds.has('burst')) lines.push(['Burst', `${burst}× the peak for ${n('burst_seconds', '10')} s, to see what gets through.`]);
  const limits = kinds.has('hold') || kinds.has('tryStep') || kinds.has('confirm');
  const sw = (cls: string, label: string) => `<span class="swatch"><span class="sw ${cls}" aria-hidden="true"></span>${esc(label)}</span>`;
  return `<div class="legend small">${lines.map(([k, v]) => `<p><strong>${k}:</strong> ${esc(v)}</p>`).join('')}<p class="swatches">${
    limits ? sw('ok', 'within the limits') + sw('bad', 'not within them') : ''
  }${sw('none', 'no limit applies')}${sw('ask', 'what we sent')}</p><p>Under each bar: 99 of every 100 replies came back within that time.</p></div>`;
}

/** The recovery after the burst, as a sentence (empty when unknown). */
export const recoveryLine = (r: ScenarioResult) => (r.quick ? recoverySentence(r.quick) : '');

/** Where each phase after the warm-up starts, for time axes: back-to-back
 * phases of one kind (the two peak tries, the search) share one mark. */
export function phaseMarks(r: ScenarioResult): [number, string][] {
  const out: [number, string][] = [];
  for (const p of r.phases) {
    if (p.name === 'warmup') continue;
    const name = isProbe(p) ? 'Peak' : p.name === 'search' ? 'Search' : p.name === 'confirm' ? 'Confirm' : p.name === 'burst' ? 'Burst' : 'Hold';
    if (out.length && out[out.length - 1][1] === name && name !== 'Hold') continue;
    out.push([p.startS, name]);
  }
  return out;
}
