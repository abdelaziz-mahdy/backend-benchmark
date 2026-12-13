// Every link in the site goes through href(), so the site's path is this
// one line. (It was /backend-benchmark/next/ while the Flutter dashboard
// still had the root; src/pages/404.astro sends those old links here.)
export const BASE = '/backend-benchmark/';

/** A path inside the site: href('backend/go-gin/') -> '/backend-benchmark/backend/go-gin/'. */
export function href(path = ''): string {
  return BASE + path.replace(/^\/+/, '');
}
