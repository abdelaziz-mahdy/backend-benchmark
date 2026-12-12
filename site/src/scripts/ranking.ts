// The ranking's behaviour on top of the built table: sort by a column head
// (or "Rank by" on phones), filter by kind and language, search, and the
// compare toggles. Listeners sit on the page container, and the choices are
// kept here, so a redraw (?run=) keeps them and wires nothing twice.

import { longDate, methodName, numberWord } from '../lib/copy';
import { MAX_COMPARE, isPicked, onPicks, picksFull, togglePick } from './picks';

type Measure = 'load' | 'peak' | 'burst' | 'recovery';

const state = { by: 'load' as Measure, query: '', lang: '', kind: '' };

const page = document.getElementById('page');
const title = document.title;

const num = (s: string | undefined) => (s === undefined || s === '' ? null : Number(s));

function compareRows(by: Measure) {
  const desc = by !== 'recovery';
  return (a: HTMLElement, b: HTMLElement) => {
    const x = num(a.dataset[by]);
    const y = num(b.dataset[by]);
    if (x === null || y === null) {
      if (x !== null) return -1;
      if (y !== null) return 1;
    } else if (x !== y) {
      return desc ? y - x : x - y;
    }
    const s = (num(b.dataset.load) ?? 0) - (num(a.dataset.load) ?? 0);
    if (s !== 0) return s;
    const an = a.dataset.name ?? '';
    const bn = b.dataset.name ?? '';
    return an < bn ? -1 : an > bn ? 1 : 0;
  };
}

function apply(root: HTMLElement): void {
  const table = root.querySelector<HTMLTableElement>('.rank-table');
  const body = table?.tBodies[0];
  if (!table || !body) return;
  const rows = [...body.rows];
  const tested = rows.filter((r) => !r.classList.contains('untested')).sort(compareRows(state.by));
  const untested = rows.filter((r) => r.classList.contains('untested'));
  tested.forEach((r, i) => {
    const cell = r.querySelector('.rank');
    if (cell) cell.textContent = String(i + 1);
  });
  body.append(...tested, ...untested);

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
    if (p) p.textContent = q ? `No framework here matches "${q}".` : 'No framework here matches these filters.';
  }

  table.dataset.by = state.by;
  for (const th of table.tHead?.rows[0].cells ?? []) {
    const m = th.querySelector<HTMLElement>('[data-sort]')?.dataset.sort;
    if (!m) continue;
    if (m === state.by) th.setAttribute('aria-sort', state.by === 'recovery' ? 'ascending' : 'descending');
    else th.removeAttribute('aria-sort');
  }
  const label = table.querySelector(`[data-sort="${state.by}"]`)?.textContent?.trim();
  const caption = table.caption;
  if (caption && label) caption.textContent = caption.textContent!.replace(/best first by .*$/, `best first by ${label}`);

  const select = root.querySelector<HTMLSelectElement>('[data-rank-by]');
  if (select) select.value = state.by;
  const find = root.querySelector<HTMLInputElement>('[data-find]');
  if (find && find.value !== state.query) find.value = state.query;
  const lang = root.querySelector<HTMLSelectElement>('[data-language]');
  if (lang) lang.value = [...lang.options].some((o) => o.value === state.lang) ? state.lang : '';
  for (const radio of root.querySelectorAll<HTMLInputElement>('input[name="kind"]')) {
    radio.checked = radio.value === state.kind;
  }
  drawToggles(root);
}

function drawToggles(root: HTMLElement): void {
  const full = picksFull();
  for (const b of root.querySelectorAll<HTMLButtonElement>('[data-cmp]')) {
    const key = b.dataset.cmp!;
    const name = b.closest<HTMLElement>('tr')?.dataset.name ?? key;
    const picked = isPicked(key);
    b.setAttribute('aria-pressed', String(picked));
    const blocked = !picked && full;
    b.setAttribute('aria-disabled', String(blocked));
    const label = picked
      ? `Remove ${name} from compare`
      : blocked
        ? `Compare holds ${numberWord(MAX_COMPARE)}. Remove one to add ${name}.`
        : `Compare ${name} with others`;
    b.setAttribute('aria-label', label);
    b.title = label;
  }
}

function wire(root: HTMLElement): void {
  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const sort = t.closest<HTMLElement>('[data-sort]');
    if (sort) {
      state.by = sort.dataset.sort as Measure;
      apply(root);
      return;
    }
    const cmp = t.closest<HTMLButtonElement>('[data-cmp]');
    if (cmp) {
      if (cmp.getAttribute('aria-disabled') === 'true') return;
      const name = cmp.closest<HTMLElement>('tr')?.dataset.name ?? cmp.dataset.cmp!;
      togglePick({ key: cmp.dataset.cmp!, name });
      return;
    }
    if (t.closest('[data-clear]')) {
      Object.assign(state, { query: '', lang: '', kind: '' });
      apply(root);
      root.querySelector<HTMLInputElement>('[data-find]')?.focus();
    }
  });
  root.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.matches('[data-find]')) state.query = t.value;
    else return;
    apply(root);
  });
  root.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement | HTMLSelectElement;
    if (t.matches('[data-rank-by]')) state.by = t.value as Measure;
    else if (t.matches('[data-language]')) state.lang = t.value;
    else if (t.matches('input[name="kind"]')) state.kind = t.value;
    else return;
    apply(root);
  });
  onPicks(() => drawToggles(root));
}

async function start(root: HTMLElement): Promise<void> {
  wire(root);
  apply(root);
  const params = new URLSearchParams(location.search);
  const runId = params.get('run');
  if (!runId || runId === root.dataset.newest) return;
  const [{ showRun }, { rankingPage }, { testsOf, closestTest }] = await Promise.all([
    import('./run-view'),
    import('../lib/render/ranking'),
    import('../lib/metrics'),
  ]);
  await showRun({
    page: root,
    runId,
    render: (ctx) => {
      const test = closestTest(params.get('test') ?? root.dataset.test ?? null, testsOf(ctx.run));
      if (test) root.dataset.test = test;
      return test ? rankingPage(ctx, test) : '<p>This run has no results.</p>';
    },
    done: (ctx) => {
      document.title = `${methodName(ctx.run.methodology)}, ${longDate(ctx.run.date)} · ${title}`;
      apply(root);
    },
  });
}

if (page) void start(page);
