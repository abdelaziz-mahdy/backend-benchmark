// Compare in the browser: reads ?k= (or the picks kept for this visit),
// loads the run and each picked framework's file, and draws them with the
// same renderers as the framework pages. Picking is a searchable list,
// chips that remove, Clear all with Undo, Copy a link, and a note for
// picks that are set aside. The URL and the visit's picks follow every
// change, so a copied link shows the same page.

import './chart-hover';
import { joinAnd, numberWord } from '../lib/copy';
import { MAX_COMPARE, parseKeys } from '../lib/compare';
import { loadBackend, loadIndex, loadSummary, withDetail } from '../lib/data';
import { href } from '../lib/href';
import { esc } from '../lib/html';
import { chipsHtml, compareColors, compareResults, pickList, setAsideNote } from '../lib/render/compare';
import { runLineHtml, type RunContext } from '../lib/render/runs';
import type { BackendResult, RunIndexEntry } from '../lib/types';
import { getPicks, setPicks } from './picks';

const page = document.getElementById('page');

interface State {
  picked: string[];
  setAside: string[];
  /** Keys this run does not have, kept so another run can show them. */
  elsewhere: string[];
  /** Keys no run has: said once, then dropped. */
  nowhere: string[];
}

const $ = <T extends HTMLElement>(root: HTMLElement, sel: string) => root.querySelector<T>(sel)!;

async function start(root: HTMLElement): Promise<void> {
  const status = $(root, '.cmp-status');
  const params = new URLSearchParams(location.search);
  let index: RunIndexEntry[];
  let ctx: RunContext;
  let note = '';
  try {
    index = await loadIndex();
    const asked = params.get('run');
    const entry = (asked && index.find((e) => e.id === asked)) || index[0];
    if (!entry) throw new Error('no runs');
    if (asked && entry.id !== asked) note = `There is no run called “${esc(asked)}”. These are the latest results; pick another under Change run.`;
    ctx = { index, run: await loadSummary(entry.id) };
  } catch {
    status.innerHTML = `<span class="error">Could not load the results.</span> <button type="button" class="text-link" data-retry>Try again</button>`;
    status.querySelector('[data-retry]')?.addEventListener('click', () => void start(root), { once: true });
    return;
  }
  const run = ctx.run;
  root.dataset.run = run.id;
  const byKey = new Map(run.backends.map((b) => [b.key, b]));
  const everyName = new Map<string, string>();
  for (const e of [...index].reverse()) for (const [k, n] of Object.entries(e.names)) everyName.set(k, n);
  const nameOf = (k: string) => byKey.get(k)?.name ?? everyName.get(k) ?? k;

  const q = params.get('k') ?? getPicks().map((p) => p.key).join(',');
  const parsed = parseKeys(q, new Set(byKey.keys()));
  const state: State = {
    picked: parsed.keys,
    setAside: parsed.setAside,
    elsewhere: parsed.unknown.filter((k) => everyName.has(k)),
    nowhere: parsed.unknown.filter((k) => !everyName.has(k)),
  };
  let undo: State | null = null;
  let generation = 0;

  const picker = $(root, '.cmp-picker');
  const chips = $(root, '.cmp-chips');
  const notes = $(root, '.cmp-notes');
  const hint = $(root, '.cmp-hint');
  const undoEl = $(root, '.cmp-undo');
  const add = $<HTMLButtonElement>(root, '[data-add]');
  const panel = $(root, '.cmp-add');
  const list = $(root, '.cmp-list');
  const find = $<HTMLInputElement>(root, '[data-find]');
  const full = $(root, '.cmp-full');
  const none = $(root, '.cmp-none');
  const done = $(root, '.cmp-done');
  const results = $(root, '.cmp-results');
  const tools = $(root, '.cmp-tools');

  const runLink = (e: RunIndexEntry) => {
    const keys = [...state.picked, ...state.setAside, ...state.elsewhere];
    const k = keys.length ? `?k=${keys.map(encodeURIComponent).join(',')}` : '';
    const r = e.id === index[0].id ? '' : `${k ? '&' : '?'}run=${encodeURIComponent(e.id)}`;
    return `${href('compare/')}${k}${r}`;
  };
  const drawRunLine = () => {
    $(root, '.cmp-run').innerHTML = runLineHtml(ctx, runLink);
    const s = root.querySelector<HTMLElement>('.cmp-run .run-status');
    if (s && note) s.innerHTML = note;
  };

  list.innerHTML = pickList(run);
  status.textContent = '';
  // From here the status only tells screen readers what is compared.
  status.classList.add('visually-hidden');
  picker.hidden = false;

  /** Panel open: always while fewer than two are picked. */
  let panelOpen = state.picked.length < 2;

  function sync(): void {
    const keys = [...state.picked, ...state.setAside, ...state.elsewhere];
    const url = new URL(location.href);
    url.search = '';
    const parts: string[] = [];
    if (keys.length) parts.push(`k=${keys.map(encodeURIComponent).join(',')}`);
    if (run.id !== index[0].id) parts.push(`run=${encodeURIComponent(run.id)}`);
    url.search = parts.length ? `?${parts.join('&')}` : '';
    history.replaceState(history.state, '', url);
    setPicks(state.picked.map((k) => ({ key: k, name: nameOf(k) })));
    const names = state.picked.map(nameOf);
    document.title = names.length >= 2 ? `Compare ${joinAnd(names)} · Backend Bench` : 'Compare frameworks side by side · Backend Bench';
  }

  function drawPicker(focusKey?: string): void {
    const picked = state.picked.map((k) => byKey.get(k)!);
    const colors = compareColors(state.picked);
    chips.innerHTML = chipsHtml(picked, colors);
    chips.hidden = !picked.length;
    const n = state.picked.length;
    const isFull = n >= MAX_COMPARE;
    hint.textContent = n === 0 ? 'Select at least two names.' : n === 1 ? 'Select at least one more name.' : '';
    hint.hidden = n >= 2;
    notes.innerHTML = setAsideNote({ ...state, picked: n, nameOf });
    if (isFull && !state.setAside.length) {
      notes.insertAdjacentHTML('beforeend', `<p>That is the most you can compare at once (${MAX_COMPARE}). Remove one to add another.</p>`);
    }
    // The list: picked ones pressed; the rest off while Compare is full.
    for (const b of list.querySelectorAll<HTMLButtonElement>('[data-pick]')) {
      const on = state.picked.includes(b.dataset.pick!);
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-disabled', String(!on && isFull));
    }
    full.hidden = !isFull;
    full.textContent = `Compare holds ${numberWord(MAX_COMPARE)}. Remove one to add another.`;
    if (n < 2) panelOpen = true;
    panel.hidden = !panelOpen;
    add.hidden = n < 2 || isFull;
    add.setAttribute('aria-expanded', String(panelOpen && !add.hidden));
    done.hidden = n < 2;
    tools.hidden = n === 0 && !state.setAside.length && !state.elsewhere.length;
    $<HTMLButtonElement>(root, '[data-copy-link]').hidden = n < 2;
    if (focusKey !== undefined) {
      const target = chips.querySelector<HTMLElement>(`[data-remove="${CSS.escape(focusKey)}"]`) ?? chips.querySelector<HTMLElement>('[data-remove]') ?? (add.hidden ? find : add);
      target.focus();
    }
  }

  async function drawResults(): Promise<void> {
    const gen = ++generation;
    const keys = [...state.picked];
    if (keys.length < 2) {
      results.innerHTML = '';
      return;
    }
    results.setAttribute('aria-busy', 'true');
    // The first draw has nothing to dim: say what is loading.
    if (!results.querySelector('.cmp-answer')) results.innerHTML = `<p class="cmp-loading small">Loading ${esc(joinAnd(keys.map(nameOf)))}…</p>`;
    try {
      const details = await Promise.all(keys.map((k) => loadBackend(run.id, k)));
      if (gen !== generation) return;
      const picked: BackendResult[] = keys.map((k, i) => withDetail(byKey.get(k)!, details[i], run.methodology));
      results.innerHTML = compareResults(ctx, picked);
      $(root, '.cmp-status').textContent = `Comparing ${joinAnd(picked.map((b) => b.name))}.`;
    } catch {
      if (gen !== generation) return;
      results.innerHTML = `<p class="cmp-error"><span class="error">Could not load ${esc(joinAnd(keys.map(nameOf)))}.</span> <button type="button" class="text-link" data-retry-results>Try again</button></p>`;
    } finally {
      if (gen === generation) results.removeAttribute('aria-busy');
    }
  }

  function changed(focusKey?: string): void {
    if (state.picked.length) undo = null;
    if (!undo) undoEl.innerHTML = '';
    sync();
    drawPicker(focusKey);
    drawRunLine();
    void drawResults();
    // A name no run has is said once, then left out of the link.
    state.nowhere = [];
  }

  function toggle(key: string): void {
    if (state.picked.includes(key)) {
      const i = state.picked.indexOf(key);
      state.picked = state.picked.filter((k) => k !== key);
      changed(state.picked[Math.min(i, state.picked.length - 1)] ?? '');
      return;
    }
    if (state.picked.length >= MAX_COMPARE) return;
    state.picked = [...state.picked, key];
    state.setAside = state.setAside.filter((k) => k !== key);
    changed();
  }

  root.addEventListener('click', async (e) => {
    const t = e.target as HTMLElement;
    const pick = t.closest<HTMLButtonElement>('[data-pick]');
    if (pick) {
      if (pick.getAttribute('aria-disabled') === 'true') return;
      toggle(pick.dataset.pick!);
      return;
    }
    const remove = t.closest<HTMLButtonElement>('[data-remove]');
    if (remove) {
      toggle(remove.dataset.remove!);
      return;
    }
    if (t.closest('[data-add]')) {
      panelOpen = !panelOpen;
      drawPicker();
      if (panelOpen) find.focus();
      return;
    }
    if (t.closest('[data-done]')) {
      panelOpen = false;
      find.value = '';
      filter();
      drawPicker();
      (add.hidden ? chips.querySelector<HTMLElement>('[data-remove]') : add)?.focus();
      return;
    }
    if (t.closest('[data-bring-back]')) {
      const room = MAX_COMPARE - state.picked.length;
      state.picked = [...state.picked, ...state.setAside.slice(0, room)];
      state.setAside = state.setAside.slice(room);
      changed();
      return;
    }
    if (t.closest('[data-clear]')) {
      const n = state.picked.length + state.setAside.length + state.elsewhere.length;
      undo = { ...state };
      Object.assign(state, { picked: [], setAside: [], elsewhere: [], nowhere: [] });
      sync();
      drawPicker();
      drawRunLine();
      void drawResults();
      undoEl.innerHTML = `Cleared ${numberWord(n)} ${n === 1 ? 'framework' : 'frameworks'}. <button type="button" class="button" data-undo>Undo</button>`;
      undoEl.querySelector<HTMLElement>('[data-undo]')?.focus();
      return;
    }
    if (t.closest('[data-undo]') && undo) {
      Object.assign(state, undo, { nowhere: [] });
      undo = null;
      panelOpen = state.picked.length < 2;
      changed(state.picked[0] ?? '');
      return;
    }
    if (t.closest('[data-retry-results]')) {
      void drawResults();
      return;
    }
    const copy = t.closest<HTMLButtonElement>('[data-copy-link]');
    if (copy) {
      const label = copy.querySelector('span');
      try {
        await navigator.clipboard.writeText(location.href);
        if (label) label.textContent = 'Link copied';
      } catch {
        if (label) label.textContent = 'Could not copy: use the address bar';
      }
      window.setTimeout(() => {
        if (label) label.textContent = 'Copy a link';
      }, 2500);
      return;
    }
    const more = t.closest<HTMLButtonElement>('[data-show-same]');
    if (more) {
      const open = more.getAttribute('aria-expanded') !== 'true';
      more.setAttribute('aria-expanded', String(open));
      more.textContent = (open ? more.dataset.less : more.dataset.more) ?? '';
      for (const row of more.closest('section')?.querySelectorAll<HTMLElement>('tr.same') ?? []) row.hidden = !open;
    }
  });

  function filter(): void {
    const words = find.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const group of list.querySelectorAll<HTMLElement>('.lang-group')) {
      let any = false;
      for (const li of group.querySelectorAll<HTMLElement>('li[data-q]')) {
        const ok = words.every((w) => (li.dataset.q ?? '').includes(w));
        li.hidden = !ok;
        if (ok) shown++;
        any ||= ok;
      }
      group.hidden = !any;
    }
    none.hidden = shown > 0;
    none.textContent = `No framework matches "${find.value.trim()}".`;
  }

  find.addEventListener('input', filter);
  find.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      // Enter picks the first one shown that is not picked yet.
      const first = [...list.querySelectorAll<HTMLButtonElement>('[data-pick][aria-pressed="false"]')].find(
        (b) => !b.closest('[hidden]') && b.getAttribute('aria-disabled') !== 'true',
      );
      if (first) {
        e.preventDefault();
        toggle(first.dataset.pick!);
        find.value = '';
        filter();
        find.focus();
      }
    } else if (e.key === 'Escape' && state.picked.length >= 2) {
      panelOpen = false;
      drawPicker();
      add.focus();
    }
  });
  // "/" opens the list, then the frame's handler focuses its search box.
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || panelOpen || add.hidden) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      panelOpen = true;
      drawPicker();
    },
    { capture: true },
  );

  drawRunLine();
  // The first draw says what was set aside; later draws keep only what
  // still applies.
  sync();
  drawPicker();
  state.nowhere = [];
  void drawResults();
  if (state.picked.length < 2 && !matchMedia('(max-width: 719px)').matches) find.focus({ preventScroll: true });
}

if (page) void start(page);
