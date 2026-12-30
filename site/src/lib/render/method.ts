// How we test (/method/): key facts, the setup drawn, one real try, then
// numbered sections that open on select (the first one open). Ported from
// benchmark-app/lib/screens/method_screen.dart and widgets/setup_diagram.dart.
// Almost all of it is text, so the whole page is in the HTML; another run
// (?run=) is drawn by scripts/method.ts with these same functions.

import {
  REPO_URL,
  capFirst,
  errorPhrase,
  inSentence,
  joinAnd,

  loadTool,
  longDate,
  methodName,
  methodNumber,
  msText,
  numberWord,
  passedLoad,
  peakWhere,
  plainMetricLabel,
  runDetail,
  runLabel,
  testInfo,
  unitFor,
  whole,
} from '../copy';
import { href } from '../href';
import { esc } from '../html';
import { icon, type IconName } from '../icons';
import { METRICS, appCoreCount, headlineValue, isLegacy, isQuick, searchesLimit, sloOf, testsOf, toolLimit } from '../metrics';
import { resultsIn, topGroup } from '../compare';
import type { BackendResult, LoadStep, RunIndexEntry, RunSummary } from '../types';
import { testIcon } from './common';
import { phaseChart } from './phase';
import { c } from './svg';
import { stepChart } from './steps';
import { entryOf, isNewest, type RunContext } from './runs';

/** 0.01 -> "1%", 0.95 -> "95%". */
export function pct(share: number): string {
  const v = share * 100;
  return `${v === Math.round(v) ? Math.round(v) : v.toFixed(1)}%`;
}

const num = (run: RunSummary, key: string, fallback: number): number => {
  const v = run.params[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
};
const reps = (run: RunSummary) => Math.round(num(run, 'reps', 3));
const coresText = (n: number) => `${numberWord(n)} ${n === 1 ? 'core' : 'cores'}`;

/** A list of points, each a bold term and its words (prose.dart Points). */
function points(items: [string | null, string][], numbered = false): string {
  const tag = numbered ? 'ol' : 'ul';
  return `<${tag} class="m-points">${items.map(([t, s]) => `<li>${t ? `<strong>${esc(t)}</strong> ` : ''}${esc(s)}</li>`).join('')}</${tag}>`;
}
const lead = (s: string) => `<p class="m-lead">${esc(s)}</p>`;

interface Fact {
  icon: IconName;
  label: string;
  value: string;
  detail: string;
}
function facts(items: Fact[]): string {
  return `<ul class="m-facts" aria-label="Key facts">${items
    .map((f) => `<li>${icon(f.icon, 22)}<span class="small">${esc(f.label)}</span><strong>${esc(f.value)}</strong><span class="small">${esc(f.detail)}</span></li>`)
    .join('')}</ul>`;
}

const probeWorkers = (run: RunSummary) => {
  const w = run.params.probe_workers;
  return Array.isArray(w) && w.length ? joinAnd(w.map(String)) : '64 and 256';
};

/** The facts at the top, for the run's method. */
function keyFacts(run: RunSummary): string {
  const cores = appCoreCount(run);
  const slo = sloOf(run);
  const appCores: Fact = {
    icon: 'memory',
    label: 'Each app gets',
    value: capFirst(coresText(cores)),
    detail: 'Processor cores kept for it alone. Nothing else runs on them.',
  };
  const burst = num(run, 'burst_factor', 2);
  if (searchesLimit(run)) {
    return facts([
      { ...appCores, detail: 'Kept for it alone. Nothing else runs on them.' },
      { icon: 'speed', label: 'First', value: 'Find the peak', detail: `Two tries, ${probeWorkers(run)} requests at once, ${num(run, 'probe_seconds', 10)} s each.` },
      {
        icon: 'search',
        label: 'Then',
        value: 'Search for the limit',
        detail: `Steady ${num(run, 'search_step_seconds', 15)} s steps, until it is known within ${pct(num(run, 'search_precision_share', 0.04))}.`,
      },
      { icon: 'check', label: 'Then', value: 'Confirm it', detail: `${num(run, 'confirm_seconds', 30)} s at the best rate. That is the result.` },
      { icon: 'bolt', label: 'Last', value: `A ${whole(burst)}× burst`, detail: `${whole(burst)} times the peak for ${num(run, 'burst_seconds', 10)} s, then how fast it recovers.` },
    ]);
  }
  if (isQuick(run)) {
    return facts([
      appCores,
      { icon: 'speed', label: 'First', value: 'Find the peak', detail: `As many requests as it can answer, for ${num(run, 'probe_seconds', 20)} seconds.` },
      {
        icon: 'check',
        label: 'Then',
        value: `Hold ${pct(num(run, 'sustain_share', 0.8))} of it`,
        detail: `Steady for ${num(run, 'sustain_seconds', 60)} seconds: 99 of every 100 replies within ${msText(slo.p99Ms)}, ${errorPhrase(run)}. If not, lower.`,
      },
      { icon: 'bolt', label: 'Last', value: `A ${whole(burst)}× burst`, detail: `${whole(burst)} times the peak for ${num(run, 'burst_seconds', 10)} seconds, then how fast it recovers.` },
    ]);
  }
  const steps = (Array.isArray(run.params.steps) ? run.params.steps : []).filter((s): s is number => typeof s === 'number');
  const range = steps.length ? `from ${whole(steps[0])} to ${whole(steps[steps.length - 1])} requests a second` : 'from 250 requests a second';
  const n = reps(run);
  return facts([
    appCores,
    {
      icon: 'check',
      label: 'To pass a step',
      value: 'Fast, few errors, keeping up',
      detail: `99 of every 100 replies within ${msText(slo.p99Ms)}, ${errorPhrase(run)}, and at least ${pct(slo.servedRatio)} of requests answered.`,
    },
    { icon: 'stairs', label: 'The traffic', value: 'Steps up', detail: `${capFirst(range)}.` },
    { icon: 'repeat', label: 'Every result is', value: n === 1 ? 'One try' : `Middle of ${n} tries`, detail: n === 1 ? 'Every test is tried once.' : `Every test is tried ${numberWord(n)} times.` },
  ]);
}

// ---------------------------------------------------------- setup diagram

/** Cores in a cpuset such as "0-1" or "5,6,7". */
export function cpusetCores(set: unknown): number | null {
  if (typeof set !== 'string' || !set) return null;
  let n = 0;
  for (const part of set.split(',')) {
    const ends = part.split('-').map((x) => Number.parseInt(x, 10));
    if (ends.some((e) => Number.isNaN(e))) return null;
    n += ends.length === 2 ? ends[1] - ends[0] + 1 : 1;
  }
  return n;
}

/** "2g" -> "2 GB". */
export const sizeText = (v: unknown) =>
  typeof v === 'string' ? v.replace(/^(\d+)\s*([gm])b?$/i, (_, n: string, u: string) => `${n} ${u.toUpperCase()}B`) : null;

/** The testing tool sends requests to the framework's app, which reads and
 * saves in the database, each on its own cores: across on wide screens,
 * down on phones. */
export function setupDiagram(run: RunSummary): string {
  const sets = (run.params.cpusets ?? {}) as Record<string, unknown>;
  const mem = (run.params.memory ?? {}) as Record<string, unknown>;
  const tool = typeof sets.k6_cores === 'number' ? sets.k6_cores : cpusetCores(sets.k6);
  const app = cpusetCores(sets.app) ?? appCoreCount(run);
  const db = cpusetCores(sets.db);
  const spec = (cores: number | null, m: unknown) =>
    [cores !== null ? `${cores} ${cores === 1 ? 'core' : 'cores'}` : null, sizeText(m)].filter(Boolean).join(' · ');
  const boxes: [string, string][] = [
    ['Testing tool', spec(tool, null)],
    ["The framework's app", spec(app, mem.app)],
    ['PostgreSQL database', spec(db, mem.db)],
  ];
  const arrows = [
    ['requests at', 'a set rate'],
    ['reads and', 'saves'],
  ];
  const title = 'How a test is set up';
  const desc = `${boxes.map(([t, s]) => `${t}${s ? ` (${s})` : ''}`).join(', then ')}. The testing tool sends requests at a set rate to the app, which reads and saves in the database.`;
  const box = (x: number, y: number, w: number, h: number, [t, s]: [string, string]) =>
    `<rect class="m-box" x="${x}" y="${y}" width="${w}" height="${h}" rx="10"/><text class="m-box-title" x="${c(x + w / 2)}" y="${c(y + h / 2 - (s ? 4 : -5))}" text-anchor="middle">${esc(t)}</text>${
      s ? `<text class="m-box-spec" x="${c(x + w / 2)}" y="${c(y + h / 2 + 16)}" text-anchor="middle">${esc(s)}</text>` : ''
    }`;
  const arrowHead = (x: number, y: number, down: boolean) =>
    down ? `<path class="m-arrowhead" d="M${x - 6} ${y - 8}L${x} ${y}L${x + 6} ${y - 8}Z"/>` : `<path class="m-arrowhead" d="M${x - 8} ${y - 6}L${x} ${y}L${x - 8} ${y + 6}Z"/>`;
  // Wide: 3 boxes of 180 with 90 between.
  const W = 720;
  const H = 104;
  const bw = 180;
  const gap = (W - 3 * bw) / 2;
  const wide = [
    ...boxes.map((b, i) => box(i * (bw + gap) + 0.5, 0.5, bw - 1, H - 1, b)),
    ...arrows.map((a, i) => {
      const x0 = (i + 1) * bw + i * gap + 6;
      const x1 = x0 + gap - 12;
      const y = H / 2 + 12;
      return `<line class="m-arrow" x1="${x0}" x2="${x1 - 6}" y1="${y}" y2="${y}"/>${arrowHead(x1, y, false)}<text class="m-arrow-label" x="${c((x0 + x1) / 2)}" y="${y - 30}" text-anchor="middle">${esc(a[0])}</text><text class="m-arrow-label" x="${c((x0 + x1) / 2)}" y="${y - 14}" text-anchor="middle">${esc(a[1])}</text>`;
    }),
  ].join('');
  // Narrow: stacked, the arrow's words beside it.
  const NW = 340;
  const bh = 64;
  const ag = 52;
  const NH = 3 * bh + 2 * ag;
  const narrow = [
    ...boxes.map((b, i) => box(0.5, i * (bh + ag) + 0.5, NW - 1, bh - 1, b)),
    ...arrows.map((a, i) => {
      const y0 = (i + 1) * bh + i * ag + 6;
      const y1 = y0 + ag - 12;
      const x = 60;
      return `<line class="m-arrow" x1="${x}" x2="${x}" y1="${y0}" y2="${y1 - 6}"/>${arrowHead(x, y1, true)}<text class="m-arrow-label" x="${x + 16}" y="${c((y0 + y1) / 2 + 5)}">${esc(`${a[0]} ${a[1]}`)}</text>`;
    }),
  ].join('');
  const open = (id: string, w: number, h: number) =>
    `<svg class="chart m-setup" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-labelledby="${id}-t ${id}-d"><title id="${id}-t">${esc(title)}</title><desc id="${id}-d">${esc(desc)}</desc>`;
  return `<figure class="m-diagram"><div class="only-wide">${open('setup-w', W, H)}${wide}</svg></div><div class="only-narrow">${open('setup-n', NW, NH)}${narrow}</svg></div></figure>`;
}

// ------------------------------------------------------------ one real try

/** The framework whose test the example draws: in quick runs the fastest
 * in the first test; in deep runs the fastest our testing tool did not
 * limit, when there is one. Picked from the summary; its own file is
 * loaded to draw it. */
export function exampleOf(run: RunSummary): { key: string; test: string } | null {
  if (isLegacy(run)) return null;
  const test = testsOf(run)[0];
  if (!test) return null;
  const tested = run.backends
    .filter((b) => b.scenarios[test] && headlineValue(b.scenarios[test]) !== null)
    .sort((a, b) => headlineValue(b.scenarios[test])! - headlineValue(a.scenarios[test])!);
  if (!tested.length) return null;
  if (isQuick(run)) {
    const q = [...tested].sort((a, b) => (b.scenarios[test].quick?.sustainedRps ?? -1) - (a.scenarios[test].quick?.sustainedRps ?? -1));
    return { key: q[0].key, test };
  }
  const b = tested.find((x) => !x.scenarios[test].loadgenBound) ?? tested[0];
  return { key: b.key, test };
}

/** Why a step failed, as a sentence. */
function whySentence(s: LoadStep, run: RunSummary): string {
  const slo = sloOf(run);
  if (s.k6Bound) return "our testing tool could not send more, so the app wasn't the limit here";
  const parts = [
    s.p99 >= slo.p99Ms ? `99 in 100 replies took up to ${msText(s.p99)}, over the ${msText(slo.p99Ms)} limit` : null,
    s.errorRate >= slo.errorRate ? `${(s.errorRate * 100).toFixed(1)}% of requests failed` : null,
    s.targetRps > 0 && s.achievedRps / s.targetRps < slo.servedRatio ? `it answered only ${Math.floor((s.achievedRps / s.targetRps) * 100)}% of the requests` : null,
  ].filter((x): x is string => x !== null);
  return parts.length ? joinAnd(parts) : 'it failed a limit';
}

/** "One real try": [b] must carry its own file (withDetail). */
export function exampleHtml(run: RunSummary, b: BackendResult, test: string): string {
  const r = b.scenarios[test];
  if (!r) return '';
  const info = testInfo(test);
  if (isQuick(run)) {
    if (!r.phases.length) return '';
    return `<section class="m-example" aria-labelledby="m-example-h"><h2 id="m-example-h">One real test, phase by phase</h2><p class="small">${esc(`${capFirst(b.name)}, ${inSentence(info)}.`)}</p>${phaseChart(run, r, {
      id: 'm-example',
      subject: `${b.name}, ${info.short}`,
      steps: 'auto',
    })}</section>`;
  }
  if (r.steps.length < 2) return '';
  const steps = [...r.steps].sort((x, y) => x.targetRps - y.targetRps);
  const lastPass = steps.map((s) => s.pass).lastIndexOf(true);
  const firstFail = steps.findIndex((s) => !s.pass);
  const results = resultsIn(run, test);
  const mine = results.find((x) => x.key === b.key);
  const top = new Set(topGroup(results).map((x) => x.key));
  const tied = results.filter((x) => mine && x.key !== b.key && (x.value === mine.value || (top.has(b.key) && top.has(x.key)))).map((x) => x.name);
  const tieNote = tied.length ? ` (about the same as ${joinAnd(tied)})` : '';
  const leader = results[0]?.key === b.key;
  const pick = leader
    ? `${tied.length ? 'one of the fastest frameworks' : 'the fastest framework'} in this test${tieNote}`
    : `the fastest framework that did not hit our testing tool's limit${tieNote}`;
  const sustainable = r.stats.sustainable_rps?.median ?? null;
  const n = reps(run);
  const lines: [string | null, string][] = [];
  if (lastPass >= 0) lines.push([`Passed ${whole(steps[lastPass].targetRps)} requests a second.`, `99 of every 100 replies came back within ${msText(steps[lastPass].p99)}.`]);
  if (firstFail >= 0) lines.push([`Failed at ${whole(steps[firstFail].targetRps)}:`, `${whySentence(steps[firstFail], run)}.`]);
  if (sustainable !== null)
    lines.push([
      `The result: ${whole(sustainable)} ${unitFor(run, true)}.`,
      n > 1 ? `That is the middle of the ${numberWord(n)} tries, so it can differ a little from this one.` : 'That is the step it passed with the most requests.',
    ]);
  const chart = stepChart([{ key: b.key, name: b.name, steps: r.steps, capped: r.loadgenBound }], {
    id: 'm-example',
    mode: 'throughput',
    limitMs: sloOf(run).p99Ms,
    sustainable,
    capped: r.loadgenBound,
  });
  return `<section class="m-example" aria-labelledby="m-example-h"><p class="small">How one try works</p><h2 id="m-example-h">One real try, step by step</h2>${lead(
    `This is what our testing tool did to ${b.name} in the “${info.title}” test. ${capFirst(b.name)} is ${pick}.`,
  )}${chart}${points(lines)}<h3>How to read it</h3>${points([
    ['The dashed line', 'is "handled everything it was asked". Where the line drops below it, the framework stopped keeping up.'],
    ['Hollow points', 'missed a limit: too slow, too many errors, or it could not keep up.'],
    ['Left to right,', 'each step sends more requests.'],
  ])}</section>`;
}

// --------------------------------------------------------------- sections

interface Section {
  id: string;
  title: string;
  summary: string;
  icon: IconName;
  body: string;
}

function growText(run: RunSummary): string {
  const g = run.params.search_grow;
  return typeof g === 'number' ? ` While steps hold, each next one is ${pct(Math.round((g - 1) * 100) / 100)} higher.` : '';
}

function againText(run: RunSummary): string {
  const { search_start_seconds: start, search_again_under_share: under } = run.params;
  if (typeof under === 'number') return ` A step that misses under ${pct(under)} of the peak runs once more, as one short pause of the machine can cause that.`;
  return typeof start === 'number' ? ` If that is in its first ${start} seconds, it runs once more.` : '';
}

function confirmText(run: RunSummary): string {
  const seconds = num(run, 'confirm_seconds', 30);
  const step = run.params.confirm_step_share;
  if (typeof step === 'number') {
    return `after a short pause, ${seconds} seconds at the best rate. If it does not hold${run.params.confirm_tries === 2 ? ' twice' : ''}, again ${pct(step)} lower, or just under what it answered if that is lower, until one holds. The rate that holds is the result.`;
  }
  const backoffs = (Array.isArray(run.params.confirm_backoffs) ? run.params.confirm_backoffs : []).filter((x): x is number => typeof x === 'number').map(pct);
  if (!backoffs.length) return `${seconds} seconds at the best rate. That rate is the result.`;
  return `after a short pause, ${seconds} seconds at the best rate. If it does not hold, again at ${joinAnd(backoffs)} of it until one does. The highest that holds is the result.`;
}

function searchLoad(run: RunSummary): string {
  const slo = sloOf(run);
  const burst = num(run, 'burst_factor', 2);
  return `${lead('Every test runs these phases, in this order.')}${points(
    [
      ['Warm-up:', `${num(run, 'warmup_seconds', 10)} seconds of traffic. Not counted.`],
      [
        'Find the peak:',
        `two tries, with ${probeWorkers(run)} requests at once, ${num(run, 'probe_seconds', 10)} seconds each. Each next request goes out as soon as a reply comes back. The better try is the peak.`,
      ],
      [
        'Search for the limit:',
        `steady steps of ${num(run, 'search_step_seconds', 15)} seconds, each at one rate, starting at ${pct(num(run, 'search_start_share', 0.8))} of the peak. A step holds when 99 of every 100 replies come back within ${msText(slo.p99Ms)}, ${errorPhrase(run)}, and it answers at least ${pct(slo.servedRatio)} of what was sent.${run.params.give_up_early === true ? ' A step that can no longer hold ends early.' : ''}${againText(run)}${growText(run)}`,
      ],
      [
        'Narrow it down:',
        `each next step goes halfway between the best rate that held and the lowest that did not, until the two are within ${pct(num(run, 'search_precision_share', 0.04))} of the peak.${
          run.params.retest_early_miss === true
            ? ' A rate that failed before any step held gets one more try at the end: an app that is still warming up can fail a rate it handles later.'
            : ''
        }`,
      ],
      ['Confirm it:', confirmText(run)],
      ['Burst:', `${whole(burst)} times the peak for ${num(run, 'burst_seconds', 10)} seconds, like a sudden rush of visitors. Then we time how long until replies are fast again.`],
    ],
    true,
  )}${points([['One try', 'per test, about three minutes each.']])}`;
}

function quickLoad(run: RunSummary): string {
  const slo = sloOf(run);
  const fallbacks = (Array.isArray(run.params.fallback_shares) ? run.params.fallback_shares : []).filter((x): x is number => typeof x === 'number').map(pct);
  const burst = num(run, 'burst_factor', 2);
  const items: [string, string][] = [
    ['Warm-up:', `${num(run, 'warmup_seconds', 10)} seconds of light traffic. Not counted.`],
    [
      'Finding the peak:',
      `${whole(num(run, 'probe_workers', 256))} simulated clients send the next request as soon as a reply comes back, for ${num(run, 'probe_seconds', 20)} seconds. The most it answered is its peak.`,
    ],
    [
      'Hold:',
      `a steady ${pct(num(run, 'sustain_share', 0.8))} of the peak for ${num(run, 'sustain_seconds', 60)} seconds. It passes when 99 of every 100 replies come back within ${msText(slo.p99Ms)}, ${errorPhrase(run)}, and it answers at least ${pct(slo.servedRatio)} of what was sent.`,
    ],
  ];
  if (fallbacks.length) items.push(['If the hold fails:', `it tries ${joinAnd(fallbacks)} of the peak, ${num(run, 'fallback_seconds', 30)} seconds each, and stops at the first that passes.`]);
  items.push(
    ['Burst:', `${whole(burst)} times the peak for ${num(run, 'burst_seconds', 10)} seconds, like a sudden rush of visitors.`],
    ['Recovery:', `then light traffic again, timing how long until replies are fast again (up to ${whole(num(run, 'recovery_timeout_s', 30))} seconds).`],
  );
  return `${lead('Four short phases per test, about two minutes per framework and test.')}${points(items, true)}${points([['One try', 'per test, so a full run takes an hour, not a day.']])}`;
}

function quickMeaning(run: RunSummary): string {
  const limit = toolLimit(run);
  return `${lead('Sustained is the headline: the load it can carry all day.')}${points([
    [
      'Sustained:',
      searchesLimit(run)
        ? `requests a second it held for ${num(run, 'confirm_seconds', 30)} seconds in the confirm. The ranking uses it.`
        : 'requests a second in the highest hold that passed. The ranking uses it.',
    ],
    ['Peak:', searchesLimit(run) ? 'the most it answered in the better of the two peak tries, however slow the replies.' : 'the most it answered while finding the peak, however slow the replies.'],
    ['Burst:', 'requests a second it answered during the burst, and the share that failed.'],
    ['Recovery:', 'seconds after the burst until replies were fast again.'],
    ['A "+" after a number:', `our testing tool could send no more${limit === null ? '' : ` (about ${whole(Math.round(limit / 1000) * 1000)} a second)`}; the framework may go higher.`],
  ])}`;
}

const deepSection = () =>
  `${lead('Deep mode finds the busiest steady rate more precisely, but takes a day. Its runs are listed under Change run.')}${points([
    ['Steps:', 'a fixed rate, 30 seconds each, from 250 requests a second up, doubling.'],
    ['Result:', 'the busiest step that passed the same limits as a hold here.'],
    ['Extra steps:', 'between the last pass and the first fail, halving the gap.'],
    ['Three tries', 'per test; the result is the middle one, with the lowest and highest shown.'],
  ])}`;

function overview(run: RunSummary): string {
  const users = run.params.users;
  return `${lead('This run used our first, simpler method.')}${points([
    ['How:', `an older testing tool (Locust) added simulated users, up to ${typeof users === 'number' ? whole(users) : '10,000'}, and recorded the average requests a second.`],
    ['No limit', 'on how slow replies could get.'],
    ['Kept for history.', 'These numbers cannot be compared with the current method.'],
  ])}`;
}

function stepsText(run: RunSummary): string {
  const steps = (Array.isArray(run.params.steps) ? run.params.steps : []).filter((s): s is number => typeof s === 'number');
  if (!steps.length) return 'from 250 to 64,000 requests a second';
  return `${numberWord(steps.length)} steps, from ${whole(steps[0])} to ${whole(steps[steps.length - 1])} requests a second, doubling each time`;
}

function deepLoad(run: RunSummary): string {
  const refine = run.params.refine_steps;
  const tolerance = Math.round(num(run, 'refine_tolerance', 0.06) * 100);
  const refineText =
    refine === undefined || refine === null || refine === 1
      ? 'it tries one extra step halfway between the last pass and the first fail.'
      : refine === 0
        ? 'it stops there.'
        : `it tries extra steps between the last pass and the first fail, halving the gap up to ${String(refine)} times, until the two are within ${tolerance}% of each other.`;
  const nearMiss = run.params.near_miss_p90_ratio;
  const items: [string, string][] = [
    ['Steps:', `${stepsText(run)}.`],
    ['Each step lasts', `${num(run, 'step_seconds', 30)} seconds.`],
    ['Warm-up:', `${num(run, 'warmup_seconds', 30)} seconds before the first step. Not counted.`],
    ['Steady rate:', 'the tool keeps sending at the set rate even when replies are slow, the way real visitors keep arriving.'],
    ['Stop rule:', 'the test stops at the first step that fails a limit.'],
  ];
  if (typeof nearMiss === 'number')
    items.push([
      'Second try:',
      `a step that fails only because its slowest 1% of replies were late, while 9 in 10 came back within ${Math.round(nearMiss * sloOf(run).p99Ms)} ms, is run once more. The app kept up; a short pause, not the load, made it late.`,
    ]);
  items.push(['Extra steps:', `after that, ${refineText}`], ['Cool-down:', 'after every failed step it waits until the app answers quickly again, so the backlog does not spoil the next step.']);
  return `${lead('Our testing tool sends a fixed number of requests a second, then steps up.')}${points(items)}`;
}

function sustainable(run: RunSummary): string {
  if (isLegacy(run)) {
    return `${lead('The old method measured an average, with no limits.')}${points([
      ['The result:', 'the average requests a second while simulated users were added.'],
      ['Reply times, processor and memory', 'are averages over the whole test.'],
      ['One run,', 'one processor core per app, and no limit on reply time or errors.'],
    ])}`;
  }
  const slo = sloOf(run);
  return `${lead('A step passes when all three limits hold. The result is the busiest step that passed.')}<ul class="m-points m-checks">${[
    ['Fast enough:', `99 of every 100 replies came back within ${msText(slo.p99Ms)}.`],
    ['Errors:', `${errorPhrase(run)}.`],
    ['Kept up:', `the app answered at least ${pct(slo.servedRatio)} of the requests we sent.`],
  ]
    .map(([t, s]) => `<li>${icon('check', 18)}<span><strong>${esc(t)}</strong> ${esc(s)}</span></li>`)
    .join('')}</ul><h3>Also reported</h3>${points([
    ['Most replies a second, at any speed:', 'however slow the replies were.'],
    ['Reply times, processor and memory', 'at the busiest step that passed.'],
  ])}`;
}

function scenarios(run: RunSummary): string {
  const tests = testsOf(run);
  return `${lead(`Every framework ran the same ${numberWord(tests.length)} ${tests.length === 1 ? 'test' : 'tests'}.`)}<ul class="m-points m-tests">${tests
    .map((t) => `<li>${icon(testIcon(t), 20)}<span><strong>${esc(`${testInfo(t).title}:`)}</strong> ${esc(testInfo(t).what)}</span></li>`)
    .join('')}</ul>`;
}

function fairness(run: RunSummary): string {
  const has = (key: string) => run.backends.some((b) => b.key === key);
  const sets = (run.params.cpusets ?? {}) as Record<string, unknown>;
  const mem = (run.params.memory ?? {}) as Record<string, unknown>;
  const cores = appCoreCount(run);
  const n = reps(run);
  const pooled = run.backends.filter((b) => b.pgbouncer);
  const noDb = run.backends.filter((b) => b.db === 'none');
  const rpc = [...new Set(run.backends.filter((b) => b.apiStyle !== 'rest').map((b) => b.framework ?? b.name))];
  const items: [string, string][] = [
    [
      'Processor:',
      `${numberWord(cores)} cores per app, kept for it alone. The database runs on ${sets.db ? `cores ${String(sets.db)}` : 'cores of its own'}, our testing tool on ${sets.k6 ? `cores ${String(sets.k6)}` : 'cores of its own'}.`,
    ],
  ];
  if (mem.app) items.push(['Memory:', `each app may use up to ${sizeText(mem.app)}.`]);
  items.push(
    [
      'Settings:',
      `each app runs the way it would for real visitors, not in a test or debug mode. Most frameworks whose language uses one processor core at a time start one copy per core${has('dart-server-pod') ? '; serverpod runs a single copy (see its page)' : ''}.`,
    ],
    [
      'Database connections:',
      `about 20 kept open by each app.${pooled.length ? ` ${capFirst(joinAnd(pooled.map((b) => b.name)))} instead ${pooled.length === 1 ? 'goes' : 'go'} through a connection sharer (PgBouncer) with 50.` : ''}${
        noDb.length ? ` ${capFirst(joinAnd(noDb.map((b) => b.name)))} ${noDb.length === 1 ? 'has' : 'have'} no database at all.` : ''
      } Each one's page lists its own.`,
    ],
    ['Data:', `before each database test the table is emptied and filled with ${whole(num(run, 'seed_rows', 10000))} rows by sending them to the app, the same way visitors would.`],
    ['Reads', 'ask for rows near the start of the table, so the database is not what slows things down.'],
  );
  if (rpc.length)
    items.push([
      joinAnd(rpc),
      `${rpc.length === 1 ? 'has its' : 'have their'} own way of calling the server (RPC) instead of plain web addresses. We call ${rpc.length === 1 ? 'it' : 'them'} that way, with the same four operations.`,
    ]);
  items.push(['Repeats:', n === 1 ? 'every test is tried once.' : `every test is tried ${numberWord(n)} times. We show the middle try; All results can show the lowest and highest next to it.`]);
  return `${lead('Every framework gets the same conditions.')}${points(items)}`;
}

/** When the shown numbers were measured: one date for a single run; for a
 * combined view, "up to 5 October 2026, combined from 2 runs". */
function when(run: RunSummary, e: RunIndexEntry | undefined): string {
  const date = longDate(e?.date ?? run.date);
  if (!e || e.kind !== 'latest') return date;
  return [`up to ${date}`, e.runs.length > 1 ? `combined from ${numberWord(e.runs.length)} runs` : null].filter(Boolean).join(', ');
}

function image(key: string, img: string, images: Record<string, unknown>): [string, string] {
  const version = img.includes(':') ? img.split(':').pop()! : img;
  switch (key) {
    case 'db':
      return ['Database', `PostgreSQL ${version}`];
    case 'k6':
      return 'vegeta' in images || 'loadpump' in images ? ['Database filled by', `k6 ${version} (it adds the starting rows before the test)`] : ['Testing tool version', `k6 ${version}`];
    case 'vegeta':
    case 'loadpump':
      return ['Testing tool version', `${key} ${version}`];
    case 'pgbouncer':
      return ['Database connection sharer', `PgBouncer ${version} (it lets many requests share a few database connections)`];
    default:
      return [capFirst(key), img];
  }
}

export const methodHref = (e: RunIndexEntry, ctx: RunContext) => (e.id === ctx.index[0]?.id ? href('method/') : `${href('method/')}?run=${encodeURIComponent(e.id)}`);

function thisRun(ctx: RunContext): string {
  const run = ctx.run;
  const e = entryOf(ctx);
  const images = (run.params.images ?? {}) as Record<string, unknown>;
  const current = ctx.index[0]?.methodology ?? null;
  const method = isLegacy(run)
    ? 'the old method (version 1)'
    : `version ${methodNumber(run.methodology)}${current === null ? '' : run.methodology === current ? ' (the current one)' : ' (an older one)'}`;
  const docker = run.docker;
  const picker = `<p class="m-pick-label"><strong>Pick a run to see how it was made:</strong></p><ul class="m-runs">${ctx.index
    .map((x) => {
      const on = x.id === run.id;
      return `<li><a href="${esc(methodHref(x, ctx))}"${on ? ' aria-current="true"' : ''}>${icon(x.kind === 'latest' ? 'speed' : 'history', 17)}<span><span class="run-name">${esc(runLabel(x, ctx.index[0]))}</span><span class="run-detail">${esc(runDetail(x))}${
        x.dirty ? ' · made from code with changes not yet saved' : ''
      }</span></span>${on ? icon('check', 18, 'icon run-on') : ''}</a></li>`;
    })
    .join('')}</ul>`;
  const items: [string, string][] = [];
  if (run.date) items.push(['Date:', `${capFirst(when(run, e))}.`]);
  items.push(['Computer:', `${run.machine.cpu}, ${run.machine.cores} cores, ${run.machine.ramGb} GB memory.`]);
  if (docker.cpus != null)
    items.push([
      'Shared by the apps, database and testing tool:',
      `${String(docker.cpus)} processor cores and ${docker.mem_gb != null ? String(docker.mem_gb) : '?'} GB of memory. Each part runs in its own sealed-off box (a Docker container)${
        docker.version != null ? `, Docker version ${String(docker.version)}` : ''
      }.`,
    ]);
  items.push(['Method:', `${method}.`], ['Load sent by:', `${loadTool(run.methodology)}.`]);
  if (run.contributor) items.push(['Run by:', run.contributor]);
  for (const [k, v] of Object.entries(images)) {
    const [t, s] = image(k, String(v), images);
    items.push([`${t}:`, s]);
  }
  let code = '';
  if (run.gitSha) {
    code = run.dirty
      ? points([['Code:', 'made from code with changes not yet saved, so there is no link to the exact code (see the "modified" mark).']])
      : `<p><a class="text-link" href="${esc(`${REPO_URL}/tree/${run.gitSha}`)}" target="_blank" rel="noopener">${icon('code', 18)}See the exact code used for this run</a></p>`;
  } else if (e?.kind === 'latest' && e.runs.length) {
    code = `<p class="small">${esc(`These results combine ${numberWord(e.runs.length)} ${e.runs.length === 1 ? 'run' : 'runs'}; pick one above for the exact code it used.`)}</p>`;
  }
  return `${lead('Results can only be compared on the same computer with the same method.')}${picker}${points(items)}${code}`;
}

function flags(): string {
  const row = (mark: string, term: string, text: string) => `<li><span class="m-mark">${mark}</span><span><strong>${esc(term)}</strong> ${esc(text)}</span></li>`;
  const tag = (t: string, i?: IconName) => `<span class="tag">${i ? icon(i, 13) : ''}${esc(t)}</span>`;
  return `${lead('Some results carry a mark. Here is what each one means.')}<ul class="m-marks">${[
    row(
      `${icon('speed', 18)}<span class="m-plus">+</span>`,
      "Hit our testing tool's limit:",
      'our testing tool used most of its own processor at the top steps, so the app may be faster than measured. Several frameworks tie at this limit in No database.',
    ),
    row(tag('±15%'), 'Noisy runs:', 'the runs differed by more than 10% on the main number. Treat small differences with care.'),
    row(
      tag('restarted'),
      'Restarted when overloaded:',
      'the app stopped answering and did not recover by itself. We restarted it (keeping its data) and kept measuring. This says something about how it copes, not just its speed.',
    ),
    row('<span class="muted">—</span>', 'Not measured', 'in that test.'),
    row(tag('note'), 'A note from its author.', "It is printed in full on the framework's own page."),
    row(tag('modified'), 'Unsaved code changes:', 'the run was made from code with changes not yet saved, so the linked code is not exactly what ran.'),
    row(tag('v1 method'), 'Old method:', 'a run made with the older method. Cannot be compared with newer runs.'),
  ].join('')}</ul>`;
}

function meaningText(id: string, run: RunSummary): string {
  const slo = sloOf(run);
  const cores = appCoreCount(run);
  const n = reps(run);
  switch (id) {
    case 'sustainable_rps':
      return `${passedLoad(run)}: 99 of every 100 replies within ${msText(slo.p99Ms)}, ${errorPhrase(run)}, and at least ${pct(slo.servedRatio)} of requests answered.${n > 1 ? ` The middle of the ${numberWord(n)} tries.` : ''}`;
    case 'peak_rps':
      return `the most replies a second it gave ${peakWhere(run)}, however slow they were. The result only counts load where replies stayed fast, so the two can differ.`;
    case 'avg_rps':
      return 'old method: the average requests a second while simulated users were added.';
    case 'p50_ms':
      return `half of all replies came back faster than this, ${isLegacy(run) ? 'averaged over the whole test' : `at ${passedLoad(run)}`}.`;
    case 'p90_ms':
      return '9 in 10 replies came back faster than this.';
    case 'p99_ms':
      return '99 of every 100 replies came back within this.';
    case 'p999_ms':
      return '999 of every 1,000 replies came back within this.';
    case 'error_rate':
      return `the share of requests that failed, ${isLegacy(run) ? 'over the whole test' : `at ${passedLoad(run)}`}.`;
    case 'app_cpu':
      return `how much of its ${numberWord(cores)} processor ${cores === 1 ? 'core' : 'cores'} the app used. 100% is ${cores === 1 ? 'that core' : 'all of them'}.`;
    case 'app_mem_mb':
      return `how much memory the app used, at ${passedLoad(run)}.`;
    case 'db_cpu':
      return 'how much processor the database used while serving this framework. 100% is one full core.';
    case 'rps_per_core':
      return 'requests a second divided by the processor cores it really used.';
    case 'rps_per_100mb':
      return 'requests a second for every 100 MB of memory it used.';
    case 'bytes_in':
      return 'how many bytes each reply took on the wire: status line, headers and body.';
    case 'bytes_out':
      return 'how many bytes each request took on the wire: request line, headers and body.';
    case 'burst_achieved_rps':
      return 'requests a second answered without an error when twice its peak was sent for 10 seconds. Answers that came after those 10 seconds count too, so a slow framework can look faster here than it is.';
    case 'burst_error_rate':
      return 'the share of requests that failed during the burst.';
    case 'burst_p99_ms':
      return '99 of every 100 replies during the burst came back within this.';
    case 'recovery_s':
      return 'seconds after the burst until replies were fast again.';
    default:
      return plainMetricLabel(id, run);
  }
}

function glossary(run: RunSummary): string {
  const results = run.backends.flatMap((b) => Object.values(b.scenarios));
  const metrics = METRICS.filter((m) => results.some((r) => m.value(r) !== null));
  const items: [string, string][] = metrics.map((m) => [`${plainMetricLabel(m.id, run)}:`, capFirst(meaningText(m.id, run))]);
  if (!isLegacy(run)) {
    items.push(
      [
        'Asked for and answered:',
        'our testing tool asks for a fixed number of requests a second. "Answered" is what the app really replied to. Where the step chart leaves the dashed diagonal, the app stopped keeping up.',
      ],
      ['Limits:', 'the three limits a step must meet to pass: slow replies, errors and keeping up. Engineers call these an SLO (service level objective).'],
    );
  }
  return `${lead('Every number on this site, in plain words.')}${points(items)}`;
}

/** One caution: the takeaway, one short line of why, and where to look. */
interface Takeaway {
  head: string;
  why: string;
  look?: string;
}

/** Cautions to skim: the bold line is the whole point, the rest backs it up. */
function takeaways(items: Takeaway[]): string {
  return `<ul class="m-takeaways">${items
    .map(
      (t) =>
        `<li><strong>${esc(t.head)}</strong><span>${esc(t.why)}</span>${t.look ? `<span class="m-look">Look for: ${esc(t.look)}</span>` : ''}</li>`,
    )
    .join('')}</ul>`;
}

function limits(run: RunSummary): string {
  const limit = toolLimit(run);
  const around = limit === null ? '48,000' : whole(limit < 1000 ? limit : Math.round(limit / 1000) * 1000);
  const items: Takeaway[] = [];
  if (!isLegacy(run) && limit !== null)
    items.push({
      head: 'The fastest may be faster than shown',
      why: `Our testing tool tops out near ${around} requests a second on this computer, and lower in the database tests.`,
      look: 'a striped bar end.',
    });
  items.push({
    head: 'Compare runs from the same computer only',
    why: 'The numbers belong to this computer and how it was set up.',
    look: 'History, which never mixes computers or methods.',
  });
  if (run.backends.some((b) => b.db === 'none'))
    items.push({
      head: 'Storage choice only shows where storage is the limit',
      why: "foam3 with its own store or with PostgreSQL: similar numbers where handling requests is what slows it down.",
    });
  items.push({
    head: 'Slower frameworks can show quicker replies',
    why: isLegacy(run)
      ? 'Reply times are averages over the whole old test, which sent every framework the same traffic.'
      : "Reply times are taken at each framework's own top rate, so less traffic can mean quicker replies.",
  });
  if (!isLegacy(run) && run.backends.some((b) => b.scenarios.db_write))
    items.push({
      head: 'Save only swings between runs',
      why: 'The same app and setup measured from 11,000 to 22,000 a second across repeat runs. Treat a save-only gap under 2× as noise.',
    });
  items.push({
    head: "Older runs use today's build notes",
    why: 'How-it-is-built details for runs made before we recorded them come from today\'s code.',
    look: 'the note on those pages.',
  });
  return takeaways(items);
}

/** Every section for [ctx]'s run, in order. */
export function methodSections(ctx: RunContext): Section[] {
  const run = ctx.run;
  const e = entryOf(ctx);
  const out: Section[] = [];
  if (isLegacy(run)) out.push({ id: 'overview', title: 'Overview', summary: 'An old method, kept for history. Not comparable with newer runs.', icon: 'history', body: overview(run) });
  if (isQuick(run)) {
    out.push(
      {
        id: 'load',
        title: 'How the traffic is sent',
        summary: searchesLimit(run)
          ? 'Two short floods find the peak, a search finds the highest steady rate, then a burst.'
          : 'A short flood finds the peak, then steady holds below it, then a burst.',
        icon: 'speed',
        body: searchesLimit(run) ? searchLoad(run) : quickLoad(run),
      },
      { id: 'sustainable', title: 'What the numbers mean', summary: 'Sustained, peak, burst and recovery, each in one line.', icon: 'flag', body: quickMeaning(run) },
    );
  } else if (!isLegacy(run)) {
    out.push({ id: 'load', title: 'How the traffic is sent', summary: 'Our testing tool sends more and more requests until the app falls behind.', icon: 'stairs', body: deepLoad(run) });
  }
  if (!isQuick(run)) {
    out.push({
      id: 'sustainable',
      title: isLegacy(run) ? 'What the old numbers are' : 'What the result means',
      summary: isLegacy(run) ? 'The average requests a second while users were added.' : 'The busiest step it handled while replies stayed fast, few failed and it kept up.',
      icon: 'flag',
      body: sustainable(run),
    });
  }
  out.push({ id: 'scenarios', title: 'The tests', summary: capFirst(joinAnd(testsOf(run).map((t) => inSentence(testInfo(t))))), icon: 'checklist', body: scenarios(run) });
  if (!isLegacy(run)) out.push({ id: 'fairness', title: 'Fairness rules', summary: 'Same processor, memory and data for every framework.', icon: 'balance', body: fairness(run) });
  if (isQuick(run))
    out.push({ id: 'deep', title: 'Deep mode: the step search', summary: 'Our slower, older method: steps up the rate until the app fails, three tries each.', icon: 'stairs', body: deepSection() });
  out.push(
    { id: 'run', title: 'This run and the computer', summary: `${run.machine.cpu} · ${when(run, e)} · change the run here.`, icon: 'computer', body: thisRun(ctx) },
    { id: 'flags', title: 'Marks next to results', summary: 'What the limit, noisy, restarted and other marks mean.', icon: 'label', body: flags() },
    { id: 'glossary', title: 'Words we use', summary: 'Every number explained in one line.', icon: 'book', body: glossary(run) },
    { id: 'limits', title: "What these numbers can't tell you", summary: 'Where to be careful when reading them.', icon: 'warning', body: limits(run) },
  );
  return out;
}

/** The whole page for [ctx]'s run; [example] is the example framework with
 * its own file merged in, when the run has one. */
export function methodPage(ctx: RunContext, example: { backend: BackendResult; test: string } | null): string {
  const run = ctx.run;
  const sections = methodSections(ctx);
  const ledeText = isLegacy(run)
    ? 'This is an old run, made with an older method. Its numbers cannot be compared with newer runs.'
    : 'The short version first. Open any section below for the details.';
  const older = isNewest(ctx)
    ? ''
    : `<p class="older-note"><strong>${esc(`This is how an older run was made (${methodName(run.methodology).toLowerCase()}).`)}</strong> <a class="text-link" href="${href('method/')}">How the latest results were made</a></p>`;
  const top = isLegacy(run) ? '' : `${setupDiagram(run)}${keyFacts(run)}${example ? exampleHtml(run, example.backend, example.test) : ''}`;
  const toc = sections.map((s, i) => `<li><a href="#m-${s.id}">${i + 1}. ${esc(s.title)}</a></li>`).join('');
  const body = sections
    .map(
      (s, i) =>
        `<details class="m-section" id="m-${s.id}"${i === 0 ? ' open' : ''}><summary><span class="m-icon">${icon(s.icon, 19)}</span><span class="m-head"><span class="m-title">${i + 1}. ${esc(
          s.title,
        )}</span><span class="small">${esc(s.summary)}</span></span>${icon('expand', 22, 'icon m-chev')}</summary><div class="m-body">${s.body}</div></details>`,
    )
    .join('');
  return `<div class="m-layout"><div class="m-main"><h1>How it's measured</h1><p class="lede muted">${esc(ledeText)}</p><p class="run-status" role="status" aria-live="polite"></p>${older}${top}
<details class="m-toc"><summary>Contents${icon('expand', 22, 'icon m-chev')}</summary><ol>${toc}</ol></details>
<div class="m-sections">${body}</div></div>
<nav class="m-rail" aria-label="Sections"><p class="small">On this page</p><ol>${toc}</ol></nav></div>`;
}

/** Title and description for the newest run's page. */
export function methodMeta(ctx: RunContext): { title: string; description: string } {
  const run = ctx.run;
  const slo = sloOf(run);
  const tests = testsOf(run).map((t) => testInfo(t).short);
  return {
    title: "How it's measured: the test method · Backend Bench",
    description: isQuick(run)
      ? `How every framework is tested: ${numberWord(appCoreCount(run))} cores each, the same ${tests.length} tests (${joinAnd(tests)}), and a result that counts only load where 99 of every 100 replies came back within ${msText(slo.p99Ms)} and ${errorPhrase(run)}.`
      : `How every framework is tested on ${run.machine.cpu}: the same tests, the same cores and memory, and what each number means.`,
  };
}

