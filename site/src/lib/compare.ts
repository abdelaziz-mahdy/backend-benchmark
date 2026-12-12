// Compare's words and rules, with no page in them: which keys of ?k= are
// picked, who leads each test and by how much, and the one-line verdict.
// The tie rule (topGroup) and the verdict are ported from
// benchmark-app/lib/models/plain.dart (Result.overlaps, topGroup,
// compareVerdict), so Compare never calls two frameworks "about the same"
// that the ranking tells apart.

import { LIMIT_SENTENCE, capFirst, joinAnd, numberWord, sustainedText, testInfo } from './copy';
import { cmpName, headlineValue } from './metrics';
import type { RunSummary } from './types';

/** The most frameworks Compare shows at once. */
export const MAX_COMPARE = 4;

export interface ParsedKeys {
  /** The first four keys the run has, in the order given. */
  keys: string[];
  /** Keys the run has, past the first four. */
  setAside: string[];
  /** Keys the run does not have. */
  unknown: string[];
}

/** Splits ?k= ("gin,zzz,axum") into what Compare shows, what it sets aside
 * because it is full, and what this run does not have. Blank and repeated
 * keys are dropped. */
export function parseKeys(q: string | null | undefined, known: Set<string>): ParsedKeys {
  const seen = new Set<string>();
  const out: ParsedKeys = { keys: [], setAside: [], unknown: [] };
  for (const raw of (q ?? '').split(',')) {
    const k = raw.trim();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    if (!known.has(k)) out.unknown.push(k);
    else if (out.keys.length < MAX_COMPARE) out.keys.push(k);
    else out.setAside.push(k);
  }
  return out;
}

/** One framework's main number in one test, with its lowest and highest
 * tries (plain.dart Result). */
export interface CmpResult {
  key: string;
  name: string;
  value: number;
  low: number;
  high: number;
  /** It reached the most our load tool could send. */
  capped: boolean;
}

/** About the same: each one's middle number falls within the other's
 * lowest-to-highest tries. */
export const overlaps = (a: CmpResult, b: CmpResult) =>
  b.low <= a.value && a.value <= b.high && a.low <= b.value && b.value <= a.high;

/** Highest first; name order among equals. */
export const sortResults = (rs: Iterable<CmpResult>) =>
  [...rs].sort((a, b) => (b.value !== a.value ? b.value - a.value : cmpName(a.name, b.name)));

/** Every framework of [run] with a main number in [test] (only [keys]
 * when given), highest first. */
export function resultsIn(run: RunSummary, test: string, keys?: string[]): CmpResult[] {
  const out: CmpResult[] = [];
  for (const b of run.backends) {
    if (keys && !keys.includes(b.key)) continue;
    const r = b.scenarios[test];
    if (!r) continue;
    const v = headlineValue(r);
    if (v === null) continue;
    const s = r.stats.sustainable_rps ?? r.stats.avg_rps;
    out.push({ key: b.key, name: b.name, value: v, low: s?.min ?? v, high: s?.max ?? v, capped: r.loadgenBound });
  }
  return sortResults(out);
}

function topGroupOf(results: CmpResult[]): CmpResult[] {
  const sorted = sortResults(results);
  if (!sorted.length) return [];
  const leader = sorted[0];
  const joins = (r: CmpResult) => r.value === leader.value || overlaps(r, leader) || (leader.capped && r.capped);
  // Blocks of equal numbers join together or not at all.
  const out: CmpResult[] = [];
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j < sorted.length && sorted[j].value === sorted[i].value) j++;
    const block = sorted.slice(i, j);
    if (i > 0 && !block.every(joins)) break;
    out.push(...block);
    i = j;
  }
  return out;
}

/** The frameworks at the top that cannot be told apart, fastest first.
 * With [all] (every framework in the test), the tie is the whole test's. */
export function topGroup(results: CmpResult[], all?: CmpResult[]): CmpResult[] {
  const own = topGroupOf(results);
  if (!all || !own.length) return own;
  const full = new Set(topGroupOf(all).map((r) => r.key));
  if (!full.has(own[0].key)) return own;
  return sortResults(results).filter((r) => full.has(r.key));
}

/** How far ahead [lead] is of [other], in plain words: "2.1× Gin",
 * "8% more than Gin", "14× Rails". */
export function gapText(lead: number, other: number, name: string): string {
  const r = lead / other;
  if (r < 1.095) {
    const pct = Math.round((r - 1) * 100);
    return pct <= 0 ? `a little more than ${name}` : `${pct}% more than ${name}`;
  }
  return `${r < 10 ? r.toFixed(1) : Math.round(r)}× ${name}`;
}

export interface LeaderOptions {
  /** The whole test's results, for the tie rule. */
  all?: CmpResult[];
  /** Names of picked frameworks not measured in this test. */
  missing?: string[];
  /** The old method: averages, not a held rate. */
  average?: boolean;
}

/** One test of a comparison in one or two sentences, numbers included:
 * "In Read + save, Drogon handles 50,950 a second, 2.1× Gin." */
export function leaderSentence(rows: CmpResult[], test: string, o: LeaderOptions = {}): string {
  const t = testInfo(test).short;
  const rs = sortResults(rows);
  const per = o.average ? 'a second on average' : 'a second';
  const num = (r: CmpResult) => sustainedText(r.value, r.capped);
  const out: string[] = [];
  const missing = o.missing ?? [];
  if (!rs.length) {
    out.push(`None of them was measured in ${t}.`);
  } else if (rs[0].value <= 0) {
    out.push(`In ${t}, none of them held a rate within the limits.`);
  } else if (rs.length === 1) {
    out.push(`In ${t}, only ${rs[0].name} was measured: ${num(rs[0])} ${per}.`);
    if (rs[0].capped) out.push(LIMIT_SENTENCE);
  } else {
    const top = new Set(topGroup(rs, o.all).map((r) => r.key));
    const tied = rs.filter((r) => top.has(r.key));
    const rest = rs.filter((r) => !top.has(r.key));
    const lead = tied[0];
    const held = rest.filter((r) => r.value > 0);
    const none = rest.filter((r) => r.value <= 0);
    const gaps = held.map((r) => gapText(lead.value, r.value, r.name));
    const atLeast = lead.capped && gaps.length ? 'at least ' : '';
    const tail = gaps.length ? `, ${atLeast}${joinAnd(gaps)}` : '';
    if (tied.length > 1) {
      const names = joinAnd(tied.map((r) => r.name));
      const nums = joinAnd(tied.map(num));
      out.push(
        tied.every((r) => r.capped)
          ? `In ${t}, ${names} tie at our testing tool's limit (${nums} ${per}), so we can't tell them apart${tail}.`
          : `In ${t}, ${names} are about the same (${nums} ${per})${tail}.`,
      );
    } else {
      out.push(`In ${t}, ${lead.name} handles ${num(lead)} ${per}${tail}.`);
      if (lead.capped) out.push(LIMIT_SENTENCE);
    }
    if (none.length) out.push(`${capFirst(joinAnd(none.map((r) => r.name)))} held no rate within the limits.`);
  }
  if (missing.length) out.push(`${capFirst(joinAnd(missing))} ${missing.length === 1 ? 'was' : 'were'} not measured here.`);
  return out.join(' ');
}

/** "one test", "three tests". */
export const kindsOfWork = (n: number) => `${numberWord(n)} ${n === 1 ? 'test' : 'tests'}`;

/** The comparison's answer in one plain sentence (or two): who handled the
 * most in how many tests, and where it was too close to call. [byTest]:
 * the picked frameworks' results per test, in test order; [full]: every
 * framework's, for the tie rule. */
export function compareVerdict(byTest: [string, CmpResult[]][], full?: Record<string, CmpResult[]>): string {
  const wins = new Map<string, string[]>();
  const names = new Map<string, string>();
  let contested = 0;
  const ties: CmpResult[][] = [];
  for (const [test, results] of byTest) {
    const rs = sortResults(results);
    if (rs.length < 2) continue;
    contested++;
    const top = topGroup(rs, full?.[test]);
    if (top.length > 1) {
      ties.push(top);
      continue;
    }
    wins.set(rs[0].key, [...(wins.get(rs[0].key) ?? []), test]);
    names.set(rs[0].key, rs[0].name);
  }
  if (contested === 0) return 'Pick frameworks that were measured in the same tests.';
  if (!wins.size) return contested === 1 ? 'They were about the same.' : 'They were about the same in every test.';
  const most = Math.max(...[...wins.values()].map((w) => w.length));
  const leaders = [...wins.keys()].filter((k) => wins.get(k)!.length === most);
  const tieWords = (t: CmpResult[]) =>
    t.every((r) => r.capped)
      ? `the top ${numberWord(t.length)} tie at our testing tool's limit`
      : `the top ${numberWord(t.length)} were about the same`;
  const closeNote =
    ties.length === 0 ? '' : ties.length === 1 ? ` In one test, ${tieWords(ties[0])}.` : ` In ${numberWord(ties.length)} tests, there was a tie at the top.`;
  if (leaders.length > 1) {
    return `${capFirst(joinAnd(leaders.map((k) => names.get(k)!)))} each were fastest in ${kindsOfWork(most)}.${closeNote}`;
  }
  const top = leaders[0];
  const name = capFirst(names.get(top)!);
  const head =
    most === contested
      ? contested === 1
        ? `${name} was fastest.`
        : contested === 2
          ? `${name} was fastest in both tests.`
          : `${name} was fastest in all ${kindsOfWork(contested)}.`
      : `${name} was fastest in ${numberWord(most)} of the ${kindsOfWork(contested)}.`;
  const others = [...wins.entries()]
    .filter(([k]) => k !== top)
    .map(([k, ts]) => `${capFirst(names.get(k)!)} led in the ${joinAnd(ts.map((t) => testInfo(t).short))} ${ts.length === 1 ? 'test' : 'tests'}.`);
  return [head, ...others].join(' ') + closeNote;
}
