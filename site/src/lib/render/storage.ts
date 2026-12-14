// Storage (/storage/): the same app with only its data store swapped, so the
// store sets the limit. Rows are the newest run's storage variants (group
// "storage") plus the ranking's rows of the same app on a database server,
// which have the same total cores. Design:
// docs/superpowers/specs/2026-12-13-storage-tab-design.md

import { capFirst, sustainedText, testInfo } from '../copy';
import { esc } from '../html';
import { icon } from '../icons';
import { appCoreCount, headlineValue, orderTests } from '../metrics';
import type { BackendResult, RunSummary } from '../types';
import { langBadge } from './common';
import { backendHref, type RunContext } from './runs';

const SERVER_DBS = ['postgres', 'pgrust'];

/** Cores of the database container: from the cpuset ("2-4" is three), else 3. */
function dbCores(run: RunSummary): number {
  const db = (run.params.cpusets as Record<string, unknown> | undefined)?.db;
  const m = typeof db === 'string' ? /^(\d+)-(\d+)$/.exec(db) : null;
  return m ? Number(m[2]) - Number(m[1]) + 1 : 3;
}

/** What the row's store is, in plain words. */
export function storeName(b: BackendResult): string {
  if (b.db === 'pgrust') return 'pgrust';
  if (b.db === 'postgres') return b.pgbouncer ? 'Postgres + PgBouncer' : 'Postgres';
  return capFirst(b.label ?? 'Embedded');
}

/** How a save reaches the disk before the reply. */
export function saveText(b: BackendResult): string | null {
  const d = b.durability ?? (b.db && SERVER_DBS.includes(b.db) ? 'synced' : null);
  if (d === 'synced') return 'Each save is on disk before the reply';
  if (d === 'written') return 'Each save is written to a file but not synced to disk';
  return null;
}

/** Where its cores go: "5 cores: 2 for the app, 3 for the database". */
export function coresText(b: BackendResult, run: RunSummary): string {
  const app = b.appCores ?? appCoreCount(run);
  if (b.embeddedStore) return `${app} cores, store inside the app`;
  if (b.db && SERVER_DBS.includes(b.db)) {
    const db = dbCores(run);
    return `${app + db} cores: ${app} for the app, ${db} for the database`;
  }
  return `${app} cores`;
}

/** Apps with storage rows, each with its rows: the ranking's rows on a
 * database server first, then the storage variants in manifest order. */
export function storageGroups(run: RunSummary): { path: string; rows: BackendResult[] }[] {
  const paths = [...new Set(run.storage.map((b) => b.path ?? b.key))];
  return paths.map((path) => ({
    path,
    rows: [
      ...run.backends.filter((b) => (b.path ?? b.key) === path && b.db !== null && SERVER_DBS.includes(b.db)),
      ...run.storage.filter((b) => (b.path ?? b.key) === path),
    ],
  }));
}

function table(rows: BackendResult[], ctx: RunContext): string {
  const tests = orderTests(rows.flatMap((b) => Object.keys(b.scenarios))).filter((t) => t !== 'no_db');
  const top = new Map(tests.map((t) => [t, Math.max(0, ...rows.map((b) => (b.scenarios[t] ? headlineValue(b.scenarios[t]) ?? 0 : 0)))]));
  const head = tests.map((t) => `<th scope="col" class="num">${esc(testInfo(t).short)}</th>`).join('');
  const body = rows
    .map((b) => {
      const save = saveText(b);
      const cells = tests
        .map((t) => {
          const r = b.scenarios[t];
          const v = r ? headlineValue(r) : null;
          if (v === null) return `<td class="num st-none" data-label="${esc(testInfo(t).short)}">—</td>`;
          const share = top.get(t) ? Math.round((v / top.get(t)!) * 100) : 0;
          const best = v === top.get(t) ? ' st-best' : '';
          return `<td class="num${best}" data-label="${esc(testInfo(t).short)}"><span class="v">${esc(sustainedText(v, r!.loadgenBound))}</span><span class="st-bar" aria-hidden="true"><span style="width:${share}%"></span></span></td>`;
        })
        .join('');
      return `<tr><th scope="row"><a class="st-store" href="${esc(backendHref(b.key, ctx))}">${esc(storeName(b))}</a><span class="st-meta">${esc(coresText(b, ctx.run))}</span>${save ? `<span class="st-meta">${esc(save)}</span>` : ''}</th>${cells}</tr>`;
    })
    .join('');
  return `<div class="table-wrap"><table class="st-table"><thead><tr><th scope="col">Store</th>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

export function storagePage(ctx: RunContext): string {
  const groups = storageGroups(ctx.run);
  const intro = `<h1>Does the data store matter?</h1>
<p class="lead">The same app, with only its data store swapped. The app is fast enough that the store sets the limit.</p>
<ul class="st-keys">
<li>${icon('check', 18)}<span><strong>Requests a second</strong> each store kept up with for 30 seconds, 99 in 100 replies within 100 ms.</span></li>
<li>${icon('check', 18)}<span><strong>Same cores in all.</strong> A store inside the app gets the database's cores added to the app's.</span></li>
<li>${icon('check', 18)}<span><strong>Saves differ.</strong> A store that syncs each save to disk before replying is safer and slower.</span></li>
</ul>`;
  if (!groups.length) return `${intro}<p>This run has no storage results yet.</p>`;
  const capped = groups.some(({ rows }) => rows.some((b) => Object.entries(b.scenarios).some(([t, r]) => t !== 'no_db' && r.loadgenBound)));
  const note = capped
    ? '<p class="st-note">A <strong>+</strong> means the load tool could not send more: the store kept up with everything sent, so its real limit is higher.</p>'
    : '';
  const sections = groups
    .map(({ rows }) => {
      const b = rows[0];
      return `<section class="st-app"><h2>${langBadge(b.key, b.language, 26)}<span>${esc(b.baseName)}</span></h2>${table(rows, ctx)}</section>`;
    })
    .join('');
  return intro + note + sections;
}

export function storageMeta(ctx: RunContext): { title: string; description: string } {
  const names = storageGroups(ctx.run).map(({ rows }) => rows[0].baseName);
  return {
    title: 'Does the data store matter? · Backend Bench',
    description: names.length
      ? `${names.join(' and ')} on different data stores (Postgres, PgBouncer, pgrust, SQLite, FOAM's journal), with the same cores in all: requests a second each store kept up with.`
      : 'The same app on different data stores, with the same cores in all.',
  };
}
