// Draws a page for a run other than the newest (?run=<id>): fetches that
// run's data and redraws the page with the same renderer the build used.
// While it loads, the newest run stays on screen; when it fails, the page
// says so with Try again (run_switcher.dart RunLoadFailedNote). Loaded only
// when a page has ?run=, so the start page does not carry the renderers.

import { loadIndex, loadSummary } from '../lib/data';
import { runLabel } from '../lib/copy';
import { esc } from '../lib/html';
import type { RunContext } from '../lib/render/runs';
import type { RunIndexEntry } from '../lib/types';

export interface RunView {
  page: HTMLElement;
  runId: string;
  /** Draws the page for the loaded run; may load more (a framework's file). */
  render: (ctx: RunContext) => string | Promise<string>;
  /** Called after each draw, to wire the new content. */
  done?: (ctx: RunContext) => void;
}

function status(page: HTMLElement, html: string): void {
  const el = page.querySelector<HTMLElement>('.run-status');
  if (el) el.innerHTML = html;
}

/** Shows [v.runId] in [v.page]; returns once drawn or failed. */
export async function showRun(v: RunView): Promise<void> {
  let index: RunIndexEntry[];
  let entry: RunIndexEntry | undefined;
  try {
    index = await loadIndex();
    entry = index.find((e) => e.id === v.runId);
  } catch {
    return failed(v, null);
  }
  if (!entry) {
    status(v.page, `There is no run called “${esc(v.runId)}”. These are the latest results; pick another under Change run.`);
    return;
  }
  status(v.page, `Loading ${esc(runLabel(entry, index[0]))}…`);
  v.page.setAttribute('aria-busy', 'true');
  try {
    const run = await loadSummary(entry.id);
    const ctx: RunContext = { index, run };
    v.page.innerHTML = await v.render(ctx);
    v.page.dataset.run = run.id;
    document.dispatchEvent(new Event('bb:run'));
    v.done?.(ctx);
  } catch {
    failed(v, runLabel(entry, index[0]));
  } finally {
    v.page.removeAttribute('aria-busy');
  }
}

function failed(v: RunView, label: string | null): void {
  status(
    v.page,
    `<span class="error">Could not load ${label ? esc(label) : 'the list of runs'}.</span> <button type="button" class="text-link" data-retry>Try again</button>`,
  );
  const retry = v.page.querySelector<HTMLButtonElement>('[data-retry]');
  retry?.addEventListener('click', () => void showRun(v), { once: true });
}
