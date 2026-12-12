// History's behaviour: the test and number pickers draw every box again
// with the same renderer (index.json and history.json load the first time),
// and a name under "Latest numbers" highlights its line in that box. The
// picks stay in the URL, so Back, a reload or a shared link shows the same.

import type { HistoryData } from '../lib/render/history-page';

const page = document.getElementById('page');
let data: Promise<HistoryData> | null = null;
let generation = 0;

function words(): Pick<HistoryData, 'names' | 'cores' | 'labels' | 'meanings'> {
  return JSON.parse(document.getElementById('history-words')?.textContent ?? '{}');
}

function load(): Promise<HistoryData> {
  data ??= (async () => {
    const { loadHistory, loadIndex } = await import('../lib/data');
    const [index, history] = await Promise.all([loadIndex(), loadHistory()]);
    return { index, history, ...words() };
  })();
  // A failed load is tried again next time.
  data.catch(() => (data = null));
  return data;
}

const picked = (root: HTMLElement, name: string) =>
  root.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)?.value;

async function draw(root: HTMLElement, test: string, number: string): Promise<void> {
  const body = root.querySelector<HTMLElement>('.hist-body');
  if (!body) return;
  const mine = ++generation;
  body.setAttribute('aria-busy', 'true');
  root.querySelector('.hist-error')?.remove();
  try {
    const [d, { historyBody, historyTests, HISTORY_METRICS }] = await Promise.all([load(), import('../lib/render/history-page')]);
    if (mine !== generation) return;
    const t = historyTests(d.index).includes(test) ? test : (historyTests(d.index)[0] ?? test);
    const n = HISTORY_METRICS.includes(number) ? number : 'sustainable_rps';
    body.innerHTML = historyBody(d, t, n);
    root.dataset.test = t;
    root.dataset.number = n;
    for (const r of root.querySelectorAll<HTMLInputElement>('input[name="hist-test"]')) r.checked = r.value === t;
    for (const r of root.querySelectorAll<HTMLInputElement>('input[name="hist-number"]')) r.checked = r.value === n;
    keepInUrl(root);
  } catch {
    if (mine !== generation) return;
    body.insertAdjacentHTML(
      'afterbegin',
      '<p class="hist-error"><span class="error">Could not load the history.</span> <button type="button" class="text-link" data-retry>Try again</button></p>',
    );
  } finally {
    if (mine === generation) body.removeAttribute('aria-busy');
  }
}

function keepInUrl(root: HTMLElement): void {
  const q = new URLSearchParams(location.search);
  const first = root.querySelector<HTMLInputElement>('input[name="hist-test"]')?.value;
  if (root.dataset.test === first) q.delete('test');
  else q.set('test', root.dataset.test ?? '');
  if (root.dataset.number === 'sustainable_rps') q.delete('number');
  else q.set('number', root.dataset.number ?? '');
  const s = q.toString();
  history.replaceState(history.state, '', `${location.pathname}${s ? `?${s}` : ''}${location.hash}`);
}

/** Highlights [key]'s line in [card] (or none), drawing it on top. */
function focus(card: HTMLElement, key: string | null): void {
  for (const b of card.querySelectorAll<HTMLButtonElement>('[data-focus]')) {
    const on = b.dataset.focus === key;
    b.setAttribute('aria-pressed', String(on));
    b.classList.toggle('dim', key !== null && !on);
  }
  for (const el of card.querySelectorAll<SVGElement>('svg [data-key]')) {
    el.classList.toggle('dim', key !== null && el.dataset.key !== key);
    el.classList.toggle('on', el.dataset.key === key);
  }
  if (key) {
    for (const svg of card.querySelectorAll('svg')) {
      const mine = [...svg.querySelectorAll(`[data-key="${CSS.escape(key)}"]`)];
      svg.append(...mine);
    }
  }
}

function wire(root: HTMLElement): void {
  root.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.name !== 'hist-test' && t.name !== 'hist-number') return;
    void draw(root, picked(root, 'hist-test') ?? root.dataset.test ?? '', picked(root, 'hist-number') ?? 'sustainable_rps');
  });
  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const chip = t.closest<HTMLButtonElement>('[data-focus]');
    if (chip) {
      const card = chip.closest<HTMLElement>('.hist-card');
      if (!card) return;
      const on = chip.getAttribute('aria-pressed') === 'true';
      focus(card, on ? null : chip.dataset.focus!);
      // The chart is under the names: keep it in sight.
      card.querySelector('figure.history')?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      return;
    }
    if (t.closest('[data-retry]')) void draw(root, root.dataset.test ?? '', root.dataset.number ?? 'sustainable_rps');
  });
}

function start(root: HTMLElement): void {
  wire(root);
  const q = new URLSearchParams(location.search);
  const test = q.get('test');
  const number = q.get('number');
  if ((test && test !== root.dataset.test) || (number && number !== root.dataset.number)) {
    void draw(root, test ?? root.dataset.test ?? '', number ?? root.dataset.number ?? 'sustainable_rps');
  }
}

if (page) start(page);
