// How we test: a link to a section opens it before the page jumps there,
// the contents rail marks the section in view, and ?run=<id> draws that
// run's method with the same renderer (loading its example framework's
// own file for the one real test).

import { longDate, methodName } from '../lib/copy';

const page = document.getElementById('page');
const title = document.title;

/** Opens the section [hash] names, if it is one. */
function openSection(hash: string): void {
  if (!hash.startsWith('#m-')) return;
  const el = document.getElementById(hash.slice(1));
  if (el instanceof HTMLDetailsElement) el.open = true;
}

let observer: IntersectionObserver | null = null;

/** Marks the section nearest the top in the rail. */
function track(root: HTMLElement): void {
  observer?.disconnect();
  const links = new Map<string, HTMLAnchorElement>();
  for (const a of root.querySelectorAll<HTMLAnchorElement>('.m-rail a')) links.set(a.hash.slice(1), a);
  if (!links.size || !('IntersectionObserver' in window)) return;
  observer = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        for (const [id, a] of links) a.toggleAttribute('aria-current', id === e.target.id);
      }
    },
    { rootMargin: '-80px 0px -70% 0px' },
  );
  for (const s of root.querySelectorAll('.m-section')) observer.observe(s);
}

function wire(root: HTMLElement): void {
  root.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href^="#m-"]');
    if (a) openSection(a.hash);
  });
  addEventListener('hashchange', () => openSection(location.hash));
  openSection(location.hash);
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}

async function start(root: HTMLElement): Promise<void> {
  wire(root);
  track(root);
  const runId = new URLSearchParams(location.search).get('run');
  if (!runId || runId === root.dataset.newest) return;
  const [{ showRun }, { methodPage, exampleOf }, { loadBackend, withDetail }] = await Promise.all([
    import('./run-view'),
    import('../lib/render/method'),
    import('../lib/data'),
  ]);
  await showRun({
    page: root,
    runId,
    render: async (ctx) => {
      const pick = exampleOf(ctx.run);
      let example = null;
      if (pick) {
        const b = ctx.run.backends.find((x) => x.key === pick.key)!;
        // The page reads fine without the example; a failed load drops it.
        const detail = await loadBackend(ctx.run.id, pick.key).catch(() => null);
        if (detail) example = { backend: withDetail(b, detail, ctx.run.methodology), test: pick.test };
      }
      return methodPage(ctx, example);
    },
    done: (ctx) => {
      document.title = `${methodName(ctx.run.methodology)}, ${longDate(ctx.run.date)} · ${title}`;
      track(root);
      openSection(location.hash);
    },
  });
}

if (page) void start(page);
