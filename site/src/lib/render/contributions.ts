// Contributions (/contributions/): problems this benchmark found in other
// projects and the fixes they led to, newest first. Ported from
// benchmark-app/lib/screens/contributions_screen.dart and
// models/contributions.dart. All static: each card is a <details>.

import { esc } from '../html';
import { icon } from '../icons';

export interface ContributionLink {
  kind: string;
  number: number | string;
  url: string;
  state: 'open' | 'merged' | 'closed';
  by: string | null;
}

export interface BeforeAfter {
  label: string;
  before: number;
  after: number;
  unit: string;
}

export interface Contribution {
  title: string;
  repo: string;
  project: string;
  stars: number;
  date: string;
  summary: string;
  links: ContributionLink[];
  numbers: BeforeAfter[];
  note: string | null;
}

const isMap = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
const nr = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** contributions.json, newest first; anything malformed is left out. */
export function parseContributions(j: unknown): Contribution[] {
  const list = isMap(j) && Array.isArray(j.contributions) ? j.contributions : [];
  return list
    .filter(isMap)
    .map((c) => ({
      title: str(c.title),
      repo: str(c.repo),
      project: str(c.project, str(c.repo)),
      stars: nr(c.stars),
      date: str(c.date),
      summary: str(c.summary),
      links: (Array.isArray(c.links) ? c.links : []).filter(isMap).map((l) => ({
        kind: str(l.kind, 'pr'),
        number: typeof l.number === 'number' || typeof l.number === 'string' ? l.number : '',
        url: str(l.url),
        state: (['open', 'merged', 'closed'].includes(str(l.state)) ? str(l.state) : 'open') as ContributionLink['state'],
        by: typeof l.by === 'string' ? l.by : null,
      })),
      numbers: (Array.isArray(c.numbers) ? c.numbers : [])
        .filter(isMap)
        .map((n) => ({ label: str(n.label), before: nr(n.before), after: nr(n.after), unit: str(n.unit) }))
        .filter((n) => n.before > 0),
      note: typeof c.note === 'string' ? c.note : null,
    }))
    .filter((c) => c.title)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Nov 18, 2026". */
export function contributionDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : iso;
}

/** "1,600", "7,250", "1.57". */
export function amount(v: number): string {
  if (v !== Math.round(v)) return String(v);
  return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** "3,335", or "11.4k" from ten thousand up. */
export const starCount = (n: number) => (n >= 10000 ? `${(n / 1000).toFixed(1)}k` : amount(n));

/** "13.8× as many", "+27%" or "−23%". */
export function change(n: BeforeAfter): string {
  const ratio = n.after / n.before;
  if (ratio >= 2) return `${ratio >= 10 ? Math.round(ratio) : ratio.toFixed(1)}× as many`;
  const pct = Math.round((ratio - 1) * 100);
  return pct >= 0 ? `+${pct}%` : `−${-pct}%`;
}

const STATE_LABEL = { open: 'Open', merged: 'Merged', closed: 'Closed' } as const;
const linkLabel = (l: ContributionLink) => (l.kind === 'issue' ? `Issue #${l.number}` : l.kind === 'pr' ? `Pull request #${l.number}` : `Change ${l.number}`);

/** "Fixes: 2 merged, 1 closed": the fixes' states, or the issue's when
 * there is no fix yet. */
export function linkStates(c: Contribution): string {
  const fixes = c.links.filter((l) => l.kind !== 'issue');
  const shown = fixes.length ? fixes : c.links;
  const parts = (['open', 'merged', 'closed'] as const)
    .map((s) => [s, shown.filter((l) => l.state === s).length] as const)
    .filter(([, n]) => n > 0)
    .map(([s, n]) => `${n} ${STATE_LABEL[s].toLowerCase()}`);
  const what = fixes.length ? (fixes.length === 1 ? 'Fix' : 'Fixes') : shown.length === 1 ? 'Issue' : 'Issues';
  return `${what}: ${parts.join(', ')}`;
}

/** The closed card's one line: the first measured number, then the state
 * of the fixes. */
export function headline(c: Contribution): string {
  const n = c.numbers[0];
  return [n ? `${amount(n.before)} to ${amount(n.after)} ${n.unit}, ${change(n)}` : null, linkStates(c)].filter(Boolean).join(' · ');
}

function numbers(n: BeforeAfter): string {
  const top = Math.max(n.before, n.after);
  const bar = (label: string, v: number, cls: string) =>
    `<div class="c-bar ${cls}"><span class="small">${label}</span><span class="c-track"><span style="width:${Math.max(1, (v / top) * 100).toFixed(1)}%"></span></span><span class="c-v">${esc(amount(v))}</span></div>`;
  return `<div class="c-numbers"><p><strong>${esc(n.label)}</strong> <span class="c-change">${esc(`${n.unit} · ${change(n)}`)}</span></p>${bar('Before', n.before, 'before')}${bar('After', n.after, 'after')}</div>`;
}

function chip(l: ContributionLink): string {
  const who = l.by ? ` by ${l.by}` : '';
  const mark = l.state === 'merged' ? icon('check', 16) : l.state === 'closed' ? icon('close', 16) : '<span class="c-dot" aria-hidden="true"></span>';
  return `<a class="c-link ${l.state}" href="${esc(l.url)}" target="_blank" rel="noopener">${mark}<span>${esc(`${linkLabel(l)}${who}`)}</span><span class="c-state">${STATE_LABEL[l.state]}</span></a>`;
}

function card(c: Contribution): string {
  return `<li class="c-card"><p class="c-meta"><a class="c-repo" href="${esc(`https://github.com/${c.repo}`)}" target="_blank" rel="noopener">${esc(c.project)}</a><span class="c-stars" aria-label="${esc(`${starCount(c.stars)} GitHub stars`)}">★ ${esc(starCount(c.stars))}</span><span class="small">${esc(contributionDate(c.date))}</span></p>
<details><summary><span class="c-title">${esc(c.title)}</span><span class="small c-headline">${esc(headline(c))}</span>${icon('expand', 22, 'icon c-chev')}</summary>
<p class="c-summary">${esc(c.summary)}</p>${c.numbers.map(numbers).join('')}${c.note && c.numbers.length ? `<p class="small">${esc(c.note)}</p>` : ''}<p class="c-links">${c.links.map(chip).join('')}</p></details></li>`;
}

export function contributionsPage(list: Contribution[]): string {
  const links = list.flatMap((c) => c.links);
  const fixes = links.filter((l) => l.kind !== 'issue');
  const merged = fixes.filter((l) => l.state === 'merged').length;
  const open = links.filter((l) => l.state === 'open').length;
  const repos = new Map(list.map((c) => [c.repo, c]));
  const stars = [...repos.values()].reduce((s, c) => s + c.stars, 0);
  const head = `<h1>Contributions</h1><p class="lede muted">Problems this benchmark found in other projects, and the fixes it led to. Newest first.</p>`;
  if (!list.length) return `${head}<p>None yet.</p>`;
  return `${head}<p class="muted">${esc(`${merged} of ${fixes.length} fixes merged · ${open} still open · ${repos.size} projects, ${starCount(stars)} GitHub stars`)}</p><ul class="c-list">${list.map(card).join('')}</ul>`;
}

/** The page's description: the totals in one sentence. */
export function contributionsDescription(list: Contribution[]): string {
  const fixes = list.flatMap((c) => c.links).filter((l) => l.kind !== 'issue');
  const projects = [...new Set(list.map((c) => c.project))];
  return `Problems this backend benchmark found in other projects (${projects.join(', ')}) and the ${fixes.length} fixes they led to, with the numbers before and after.`;
}
