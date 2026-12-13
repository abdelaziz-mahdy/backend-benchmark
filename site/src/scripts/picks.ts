// The frameworks picked to compare (at most four), kept for the visit in
// sessionStorage so they follow the reader from page to page, and the bar
// at the bottom that gathers them (widgets/compare_tray.dart).

import { capFirst, joinAnd, numberWord } from '../lib/copy';
import { href } from '../lib/href';
import { esc } from '../lib/html';

export { MAX_COMPARE } from '../lib/compare';
import { MAX_COMPARE } from '../lib/compare';
const KEY = 'bb-compare';

export interface Pick {
  key: string;
  name: string;
}

type Listener = (picks: Pick[]) => void;
const listeners = new Set<Listener>();

export function getPicks(): Pick[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as unknown;
    if (!Array.isArray(v)) return [];
    return v
      .filter((p): p is Pick => typeof p?.key === 'string' && typeof p?.name === 'string')
      .slice(0, MAX_COMPARE);
  } catch {
    return [];
  }
}

export function setPicks(picks: Pick[]): void {
  const next = picks.slice(0, MAX_COMPARE);
  try {
    sessionStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage off (private mode): the picks last for this page only.
  }
  memory = next;
  for (const l of listeners) l(next);
}

let memory: Pick[] | null = null;
const current = () => memory ?? (memory = getPicks());

/** Adds [p], or takes it out when it is picked; false when Compare is full. */
export function togglePick(p: Pick): boolean {
  const picks = current();
  if (picks.some((x) => x.key === p.key)) {
    setPicks(picks.filter((x) => x.key !== p.key));
    return true;
  }
  if (picks.length >= MAX_COMPARE) return false;
  setPicks([...picks, p]);
  return true;
}

export const isPicked = (key: string) => current().some((p) => p.key === key);
export const picksFull = () => current().length >= MAX_COMPARE;

export function onPicks(l: Listener): void {
  listeners.add(l);
  l(current());
}

/** How long "Cleared ... Undo" stays up before the bar closes on its own. */
export const UNDO_MS = 10_000;

/** The bar at the bottom: "Compare A and B" · Clear · Compare (n). Clear
 * acts at once and offers Undo for [UNDO_MS]; the time stops while the
 * pointer is over the bar or the keyboard focus is in it. [runQuery]
 * keeps an older run. */
export function mountTray(runQuery: () => string): void {
  const tray = document.createElement('div');
  tray.className = 'tray';
  tray.setAttribute('role', 'region');
  tray.setAttribute('aria-label', 'Picked to compare');
  tray.hidden = true;
  document.body.append(tray);
  let undo: Pick[] | null = null;
  let timer: number | undefined;
  let hovered = false;
  const stopTimer = () => window.clearTimeout(timer);
  // Keyboard focus only: a mouse click on Clear also moves focus to Undo,
  // and that must not keep the bar up for good.
  const keyboardInside = () => {
    const a = document.activeElement;
    return !!a && tray.contains(a) && a.matches(':focus-visible');
  };
  const startTimer = () => {
    stopTimer();
    if (!undo || hovered || keyboardInside()) return;
    timer = window.setTimeout(() => {
      const hadFocus = tray.contains(document.activeElement);
      undo = null;
      draw(current());
      // Undo is gone: keep keyboard users on the page, not on <body>.
      const main = document.querySelector<HTMLElement>('main');
      if (hadFocus && main) {
        if (!main.hasAttribute('tabindex')) main.tabIndex = -1;
        main.focus({ preventScroll: true });
      }
    }, UNDO_MS);
  };
  tray.addEventListener('pointerenter', () => {
    hovered = true;
    stopTimer();
  });
  tray.addEventListener('pointerleave', () => {
    hovered = false;
    startTimer();
  });
  tray.addEventListener('focusin', () => {
    if (keyboardInside()) stopTimer();
  });
  tray.addEventListener('focusout', () => window.setTimeout(startTimer));

  const draw = (picks: Pick[]) => {
    if (!picks.length && !undo) {
      tray.hidden = true;
      document.body.classList.remove('has-tray');
      return;
    }
    tray.hidden = false;
    document.body.classList.add('has-tray');
    if (!picks.length && undo) {
      const n = undo.length;
      tray.innerHTML = `<div class="tray-inner"><p role="status">Cleared ${numberWord(n)} ${n === 1 ? 'pick' : 'picks'} from compare.</p><button type="button" class="tray-button" data-undo>Undo</button></div>`;
      return;
    }
    const names = picks.map((p) => p.name);
    const n = picks.length;
    const wide = n === 1 ? `${capFirst(names[0])} picked. Pick one more to compare.` : `Compare ${joinAnd(names)}`;
    const narrow = n === 1 ? '1 picked. Pick one more.' : `${n} picked`;
    const q = runQuery();
    const link = `${href('compare/')}?k=${picks.map((p) => encodeURIComponent(p.key)).join(',')}${q ? `&${q.slice(1)}` : ''}`;
    tray.innerHTML = `<div class="tray-inner"><p><span class="wide">${esc(wide)}</span><span class="narrow">${esc(narrow)}</span></p><button type="button" class="tray-button" data-clear-picks>Clear</button><a class="tray-button primary" href="${esc(link)}">Compare (${n})</a></div>`;
  };

  tray.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest('button');
    if (!t) return;
    if (t.hasAttribute('data-clear-picks')) {
      undo = current();
      setPicks([]);
      tray.querySelector<HTMLButtonElement>('[data-undo]')?.focus();
      startTimer();
    } else if (t.hasAttribute('data-undo') && undo) {
      const back = undo;
      undo = null;
      stopTimer();
      setPicks(back);
    }
  });
  // A new pick also ends the Undo offer.
  listeners.add((picks) => {
    if (picks.length) {
      undo = null;
      stopTimer();
    }
  });
  onPicks(draw);
  // An older run drawn after load (?run=): its link keeps the run.
  document.addEventListener('bb:run', () => draw(current()));
}

/** The compare toggles in [root]'s table rows ([data-cmp], the row's
 * data-name): pressed when picked, blocked when Compare is full. */
export function drawCompareToggles(root: HTMLElement): void {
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

/** A click on a compare toggle in a table row; true when it was one. */
export function clickCompareToggle(target: HTMLElement): boolean {
  const cmp = target.closest<HTMLButtonElement>('[data-cmp]');
  if (!cmp) return false;
  if (cmp.getAttribute('aria-disabled') !== 'true') {
    const name = cmp.closest<HTMLElement>('tr')?.dataset.name ?? cmp.dataset.cmp!;
    togglePick({ key: cmp.dataset.cmp!, name });
  }
  return true;
}
