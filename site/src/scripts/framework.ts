// A framework's page in the browser: Copy a link, the picker's search,
// the chart tips, and ?run=<id> (that run's page, drawn from its files
// with the same renderer as the build). Listeners sit on the page
// container, so a redraw wires nothing twice.

import './chart-hover';

const page = document.getElementById('page');

function wire(root: HTMLElement): void {
  root.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-copy-link]');
    if (!b) return;
    const label = b.querySelector('span');
    const was = 'Copy a link';
    try {
      await navigator.clipboard.writeText(location.href);
      if (label) label.textContent = 'Link copied';
    } catch {
      if (label) label.textContent = 'Could not copy: use the address bar';
    }
    window.setTimeout(() => {
      if (label) label.textContent = was;
    }, 2500);
  });
  root.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (!t.matches('[data-fw-find]')) return;
    const words = t.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    for (const group of root.querySelectorAll<HTMLElement>('.lang-group')) {
      let any = false;
      for (const li of group.querySelectorAll<HTMLElement>('li[data-q]')) {
        const ok = words.every((w) => (li.dataset.q ?? '').includes(w));
        li.hidden = !ok;
        any ||= ok;
      }
      group.hidden = !any;
    }
  });
  // Enter in the search opens the first framework shown.
  root.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (e.key !== 'Enter' || !t.matches('[data-fw-find]')) return;
    const first = [...root.querySelectorAll<HTMLAnchorElement>('.fw-list li[data-q] a')].find((a) => !a.closest('[hidden]'));
    if (first) {
      e.preventDefault();
      first.click();
    }
  });
}

async function start(root: HTMLElement): Promise<void> {
  wire(root);
  const runId = new URLSearchParams(location.search).get('run');
  if (!runId || runId === root.dataset.newest) return;
  const key = root.dataset.key!;
  const name = root.dataset.name ?? key;
  const [{ showRun }, { frameworkPage, notInRunPage }, { loadBackend, loadHistory, withDetail }] = await Promise.all([
    import('./run-view'),
    import('../lib/render/framework'),
    import('../lib/data'),
  ]);
  await showRun({
    page: root,
    runId,
    render: async (ctx) => {
      const b = ctx.run.backends.find((x) => x.key === key);
      if (!b) return notInRunPage(key, name, ctx);
      const [detail, history] = await Promise.all([loadBackend(ctx.run.id, key), loadHistory()]);
      return frameworkPage({ ...ctx, backend: withDetail(b, detail, ctx.run.methodology), history });
    },
  });
}

if (page) void start(page);
