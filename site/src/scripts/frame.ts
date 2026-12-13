// Every page: the More menu closes on Escape or a click elsewhere, "/"
// focuses the page's search box, as in the Flutter app, and the compare
// picks gather in a bar at the bottom (everywhere but Compare itself).

import { mountTray } from './picks';
import './phase-steps';

const page = document.getElementById('page');
if (page && page.dataset.page !== 'compare') {
  mountTray(() => {
    const run = page.dataset.run;
    return run && run !== page.dataset.newest ? `?run=${encodeURIComponent(run)}` : '';
  });
}

const more = document.querySelector<HTMLDetailsElement>('details.more');

document.addEventListener('click', (e) => {
  if (more?.open && !more.contains(e.target as Node)) more.open = false;
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && more?.open) {
    more.open = false;
    more.querySelector('summary')?.focus();
    return;
  }
  if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.target as HTMLElement | null;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  const find = document.querySelector<HTMLInputElement>('[data-find]');
  if (!find) return;
  e.preventDefault();
  find.focus();
  find.select();
});
