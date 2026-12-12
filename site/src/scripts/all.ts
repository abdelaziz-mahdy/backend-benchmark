// All results' behaviour on top of the built table: sort by a column head
// (or "Sort by" on phones), filter by kind and language, search, the
// compare toggles, and "What to show", which draws the table again for
// another measure with the same renderer. Listeners sit on the page
// container and the choices are kept here, so a redraw (?run=, another
// measure) keeps them and wires nothing twice.

import { longDate, methodName } from '../lib/copy';
import type { RunContext } from '../lib/render/runs';
import { clickCompareToggle, drawCompareToggles, onPicks } from './picks';

interface State {
  query: string;
  lang: string;
  kind: string;
  /** A test id, "overall" or "name". */
  col: string;
  /** Best first (or A to Z for names). */
  best: boolean;
  measure: string;
  range: boolean;
}

const page = document.getElementById('page');
const title = document.title;
const params = new URLSearchParams(location.search);
const state: State = { query: '', lang: '', kind: '', col: '', best: true, measure: params.get('m') ?? 'load', range: false };

/** The run's data, loaded the first time a measure needs drawing. */
let ctx: RunContext | null = null;
let generation = 0;

const num = (s: string | undefined) => (s === undefined || s === '' ? null : Number(s));
const table = (root: HTMLElement) => root.querySelector<HTMLTableElement>('.all-table');
const higher = (root: HTMLElement) => table(root)?.dataset.higher !== 'false';

function rowOrder(root: HTMLElement) {
  const col = state.col;
  // Higher numbers first when they are better and best first is asked.
  const desc = col === 'overall' || higher(root) ? state.best : !state.best;
  return (a: HTMLElement, b: HTMLElement) => {
    const an = a.dataset.name ?? '';
    const bn = b.dataset.name ?? '';
    const byName = an < bn ? -1 : an > bn ? 1 : 0;
    if (col === 'name') return state.best ? byName : -byName;
    const x = num(a.getAttribute(`data-s-${col}`) ?? undefined);
    const y = num(b.getAttribute(`data-s-${col}`) ?? undefined);
    if (x === null || y === null) {
      if (x !== null) return -1;
      if (y !== null) return 1;
      return byName;
    }
    if (x !== y) return desc ? y - x : x - y;
    return byName;
  };
}

function apply(root: HTMLElement): void {
  const t = table(root);
  const body = t?.tBodies[0];
  if (!t || !body) return;
  const heads = [...(t.tHead?.rows[0].cells ?? [])];
  const cols = heads.map((th) => th.querySelector<HTMLElement>('[data-sort]')?.dataset.sort).filter(Boolean) as string[];
  if (!cols.includes(state.col)) {
    state.col = cols[1] ?? 'name';
    state.best = true;
  }
  const rows = [...body.rows];
  body.append(...rows.sort(rowOrder(root)));

  const words = state.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let shown = 0;
  for (const r of rows) {
    const hay = r.dataset.q ?? '';
    const ok =
      words.every((w) => hay.includes(w)) &&
      (!state.lang || r.dataset.lang === state.lang) &&
      (!state.kind || r.dataset.kind === state.kind);
    r.hidden = !ok;
    if (ok) shown++;
  }
  const none = root.querySelector<HTMLElement>('.no-match');
  if (none) {
    none.hidden = shown > 0;
    const q = state.query.trim();
    const p = none.querySelector('p');
    if (p) p.textContent = q ? `No framework matches "${q}".` : 'No framework matches these filters.';
  }

  const up = higher(root);
  for (const th of heads) {
    const c = th.querySelector<HTMLElement>('[data-sort]')?.dataset.sort;
    if (!c) continue;
    if (c !== state.col) {
      th.removeAttribute('aria-sort');
      continue;
    }
    const desc = c === 'name' ? !state.best : c === 'overall' || up ? state.best : !state.best;
    th.setAttribute('aria-sort', desc ? 'descending' : 'ascending');
  }
  t.classList.toggle('show-range', state.range);
  for (const td of body.querySelectorAll<HTMLElement>('td[data-col]')) td.classList.toggle('on', td.dataset.col === state.col);

  const sortBy = root.querySelector<HTMLSelectElement>('[data-sort-by]');
  if (sortBy) sortBy.value = state.col;
  const find = root.querySelector<HTMLInputElement>('[data-find]');
  if (find && find.value !== state.query) find.value = state.query;
  const lang = root.querySelector<HTMLSelectElement>('[data-language]');
  if (lang) lang.value = [...lang.options].some((o) => o.value === state.lang) ? state.lang : '';
  for (const radio of root.querySelectorAll<HTMLInputElement>('input[name="kind"]')) radio.checked = radio.value === state.kind;
  const measure = root.querySelector<HTMLSelectElement>('[data-measure]');
  if (measure && [...measure.options].some((o) => o.value === state.measure)) measure.value = state.measure;
  const rangeBox = root.querySelector<HTMLElement>('[data-range-box]');
  if (rangeBox) rangeBox.hidden = state.measure !== 'load';
  const range = root.querySelector<HTMLInputElement>('[data-range]');
  if (range) range.checked = state.range;
  drawCompareToggles(root);
}

async function runContext(root: HTMLElement): Promise<RunContext> {
  if (ctx && ctx.run.id === root.dataset.run) return ctx;
  const { loadIndex, loadSummary } = await import('../lib/data');
  const [index, run] = await Promise.all([loadIndex(), loadSummary(root.dataset.run ?? '')]);
  ctx = { index, run };
  return ctx;
}

/** Draws the table for state.measure; the newest call wins. */
async function drawMeasure(root: HTMLElement): Promise<void> {
  const body = root.querySelector<HTMLElement>('.all-body');
  if (!body) return;
  const mine = ++generation;
  body.setAttribute('aria-busy', 'true');
  try {
    const [c, { allTable, allMeasures }] = await Promise.all([runContext(root), import('../lib/render/all')]);
    if (mine !== generation) return;
    const m = allMeasures(c.run).find((x) => x === state.measure) ?? 'load';
    state.measure = m;
    body.innerHTML = allTable(c, m);
    keepInUrl();
    apply(root);
  } catch {
    if (mine !== generation) return;
    body.insertAdjacentHTML(
      'afterbegin',
      '<p class="all-error"><span class="error">Could not load these numbers.</span> <button type="button" class="text-link" data-retry-measure>Try again</button></p>',
    );
  } finally {
    if (mine === generation) body.removeAttribute('aria-busy');
  }
}

function keepInUrl(): void {
  const q = new URLSearchParams(location.search);
  if (state.measure === 'load') q.delete('m');
  else q.set('m', state.measure);
  const s = q.toString();
  history.replaceState(history.state, '', `${location.pathname}${s ? `?${s}` : ''}${location.hash}`);
}

function wire(root: HTMLElement): void {
  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const sort = t.closest<HTMLElement>('[data-sort]');
    if (sort) {
      const col = sort.dataset.sort!;
      state.best = col === state.col ? !state.best : true;
      state.col = col;
      apply(root);
      return;
    }
    if (clickCompareToggle(t)) return;
    if (t.closest('[data-clear]')) {
      Object.assign(state, { query: '', lang: '', kind: '' });
      apply(root);
      root.querySelector<HTMLInputElement>('[data-find]')?.focus();
      return;
    }
    if (t.closest('[data-retry-measure]')) void drawMeasure(root);
  });
  root.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (!t.matches('[data-find]')) return;
    state.query = t.value;
    apply(root);
  });
  root.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement | HTMLSelectElement;
    if (t.matches('[data-language]')) state.lang = t.value;
    else if (t.matches('input[name="kind"]')) state.kind = t.value;
    else if (t.matches('[data-sort-by]')) {
      state.col = t.value;
      state.best = true;
    } else if (t.matches('[data-range]')) state.range = (t as HTMLInputElement).checked;
    else if (t.matches('[data-measure]')) {
      state.measure = t.value;
      void drawMeasure(root);
      return;
    } else return;
    apply(root);
  });
  onPicks(() => drawCompareToggles(root));
}

async function start(root: HTMLElement): Promise<void> {
  wire(root);
  apply(root);
  const runId = params.get('run');
  if (runId && runId !== root.dataset.newest) {
    const [{ showRun }, { allPage, allMeasures }] = await Promise.all([import('./run-view'), import('../lib/render/all')]);
    await showRun({
      page: root,
      runId,
      render: (c) => {
        ctx = c;
        const m = allMeasures(c.run).find((x) => x === state.measure) ?? 'load';
        state.measure = m;
        return allPage(c, m);
      },
      done: (c) => {
        document.title = `${methodName(c.run.methodology)}, ${longDate(c.run.date)} · ${title}`;
        apply(root);
      },
    });
    return;
  }
  if (state.measure !== 'load') await drawMeasure(root);
}

if (page) void start(page);
