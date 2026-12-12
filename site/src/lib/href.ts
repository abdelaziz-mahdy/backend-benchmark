// Every link in the site goes through href(), so moving the site from
// /backend-benchmark/next/ to /backend-benchmark/ at cutover is this one
// line.
export const BASE = '/backend-benchmark/next/';

/** A path inside the site: href('backend/go-gin/') -> '/backend-benchmark/next/backend/go-gin/'. */
export function href(path = ''): string {
  return BASE + path.replace(/^\/+/, '');
}
