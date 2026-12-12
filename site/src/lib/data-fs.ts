// Build-time data source: reads the data folder from disk. Never imported by
// a browser script (it uses node:fs).

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DataSource } from './data';

/** site/public/data (astro and vitest run from site/), or SITE_DATA when
 * set. The bundled build moves this module, so no import.meta.url. */
export const DATA_DIR = process.env.SITE_DATA ?? join(process.cwd(), 'public', 'data');

/** Reads each file once per build: every framework page shares the run. */
export function fsSource(dir: string = DATA_DIR): DataSource {
  const cache = new Map<string, Promise<unknown>>();
  return {
    read(path) {
      let p = cache.get(path);
      if (!p) {
        p = readFile(join(dir, path), 'utf8').then((s) => JSON.parse(s) as unknown);
        cache.set(path, p);
      }
      return p;
    },
  };
}

let shared: DataSource | null = null;

/** The one build-time source the pages share. */
export function buildSource(): DataSource {
  shared ??= fsSource();
  return shared;
}
