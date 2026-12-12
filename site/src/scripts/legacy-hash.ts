// Links to the old Flutter dashboard used hash routes (#/one/gin?s=db_read).
// They all land on the start page; this sends each to the page that now
// shows the same thing. Routes: benchmark-app/lib/app_router.dart.

import { href } from '../lib/href';

const SAFE = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
const safe = (s: string | null | undefined): s is string => !!s && SAFE.test(s) && !s.includes('..');

/** The path (under the site's base) an old hash link means, or null when
 * it is not one or means the start page itself.
 * '#/one/gin?s=db_read' -> 'backend/gin/', '#/compare/gin,axum' -> 'compare/?k=gin,axum'. */
export function legacyPath(hash: string): string | null {
  if (!hash.startsWith('#/')) return null;
  const [path, query = ''] = hash.slice(1).split('?', 2);
  const q = new URLSearchParams(query);
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  const s = q.get('s');
  const run = q.get('run');
  // Old links name the run shown when it was not the newest.
  const withRun = (p: string) => (safe(run) ? `${p}${p.includes('?') ? '&' : '?'}run=${encodeURIComponent(run)}` : p);
  const [first = '', rest] = parts;
  switch (first) {
    case 'one':
    case 'f':
      return withRun(safe(rest) ? `backend/${rest}/` : 'all/');
    case 'all':
      return withRun('all/');
    case 'compare': {
      const keys = (rest ?? '').split(',').filter(safe);
      return withRun(keys.length ? `compare/?k=${keys.join(',')}` : 'compare/');
    }
    case 'history':
      // History always shows every run.
      return safe(s) ? `history/?test=${s}` : 'history/';
    case 'method':
      return withRun('method/');
    case 'contributions':
      return 'contributions/';
    case '':
      if (safe(s)) return withRun(`test/${s}/`);
      return safe(run) ? withRun('') : null;
    default:
      return null;
  }
}

/** On the start page: replaces an old hash link with its page. */
export function redirectLegacyHash(): void {
  const to = legacyPath(location.hash);
  if (to !== null) location.replace(href(to));
}
