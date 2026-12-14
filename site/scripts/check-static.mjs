#!/usr/bin/env node
// Checks the built site (dist/) the way an AI agent or a search engine sees
// it: plain HTML, no JavaScript.
//
//   every page: a <title>, a meta description and exactly one <h1>.
//
// Run after `npm run build`: node scripts/check-static.mjs

import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

const DIST = join(process.cwd(), 'dist');

async function htmlFiles(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await htmlFiles(p)));
    else if (e.name.endsWith('.html')) out.push(p);
  }
  return out;
}

const problems = [];
const pages = new Map();
for (const file of await htmlFiles(DIST)) {
  const html = await readFile(file, 'utf8');
  const page = relative(DIST, file);
  pages.set(page, html);
  const title = /<title>([^<]+)<\/title>/.exec(html)?.[1]?.trim();
  if (!title) problems.push(`${page}: no <title>`);
  const desc = /<meta name="description" content="([^"]*)"/.exec(html)?.[1]?.trim();
  if (!desc) problems.push(`${page}: no meta description`);
  const h1 = html.match(/<h1[\s>]/g)?.length ?? 0;
  if (h1 !== 1) problems.push(`${page}: ${h1} <h1> elements, want 1`);
}

if (pages.size === 0) problems.push('no pages in dist/: run npm run build first');

// ------------------------------------------------- numbers in the HTML

const DATA = join(process.cwd(), 'public', 'data');
const index = JSON.parse(await readFile(join(DATA, 'index.json'), 'utf8')).runs;
const run = JSON.parse(await readFile(join(DATA, index[0].file), 'utf8'));
const ORDER = ['db_mixed', 'app_mix', 'db_read', 'db_write', 'no_db', 'db_test', 'no_db_test'];
// Storage variants (group "storage") sit on the Storage page, not in the ranking.
const ranked = run.backends.filter((b) => b.group !== 'storage');
const stored = run.backends.filter((b) => b.group === 'storage');
const has = new Set(ranked.flatMap((b) => Object.keys(b.scenarios)));
const tests = [...ORDER.filter((t) => has.has(t)), ...[...has].filter((t) => !ORDER.includes(t)).sort()];

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const whole = (v) => {
  const n = Math.round(v);
  return (n < 0 ? '-' : '') + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
};
/** The Sustained number as the ranking prints it ("49,200", "84,750+"). */
const sustained = (sc) => {
  const v = sc.sustainable_rps?.median ?? sc.avg_rps?.median;
  if (v == null) return '—';
  if (v <= 0) return 'None';
  return whole(v) + (sc.loadgen_bound ? '+' : '');
};

function expectRanking(page, test) {
  const html = pages.get(page);
  if (!html) return problems.push(`${page}: missing`);
  for (const b of ranked) {
    if (!html.includes(esc(b.name))) problems.push(`${page}: no "${b.name}"`);
    const sc = b.scenarios[test];
    if (!sc) {
      if (!html.includes(`data-key="${b.key}"`) || !/Not tested/.test(html)) problems.push(`${page}: ${b.key} not marked not tested`);
      continue;
    }
    const v = sustained(sc);
    const rowRe = new RegExp(`data-key="${b.key.replace(/[.]/g, '\\.')}"[^]*?<span class="v">${v.replace('+', '\\+')}</span>`);
    if (!rowRe.test(html)) problems.push(`${page}: ${b.key} has no Sustained ${v} in ${test}`);
  }
}

expectRanking('index.html', tests[0]);
for (const t of tests.slice(1)) expectRanking(join('test', t, 'index.html'), t);

// Each framework's page: its name, and its Sustained number in each test
// in the "How it ranks" table.
for (const b of run.backends) {
  const page = join('backend', b.key, 'index.html');
  const html = pages.get(page);
  if (!html) {
    problems.push(`${page}: missing`);
    continue;
  }
  if (!html.includes(esc(b.name))) problems.push(`${page}: no "${b.name}"`);
  const ranks = html.slice(html.indexOf('class="fw-ranks"'), html.indexOf('</table>', html.indexOf('class="fw-ranks"')));
  for (const t of tests) {
    const sc = b.scenarios[t];
    if (!sc) continue;
    if (!ranks.includes(`<span class="v">${sustained(sc)}</span>`)) problems.push(`${page}: no Sustained ${sustained(sc)} for ${t}`);
  }
}
// Every framework any run measured has a page, so old links never 404.
for (const k of new Set(index.flatMap((e) => e.backends))) {
  if (!pages.has(join('backend', k, 'index.html'))) problems.push(`backend/${k}/: missing`);
}

// All results: a row for every framework with its Sustained number in
// every test, and the Overall score column.
{
  const html = pages.get(join('all', 'index.html'));
  if (!html) problems.push('all/: missing');
  else {
    if (!html.includes('data-sort="overall"')) problems.push('all/: no Overall score column');
    for (const b of ranked) {
      const row = new RegExp(`<tr data-key="${b.key.replace(/[.]/g, '\\.')}"[^]*?</tr>`).exec(html)?.[0];
      if (!row) {
        problems.push(`all/: no row for ${b.key}`);
        continue;
      }
      for (const t of tests) {
        const sc = b.scenarios[t];
        if (!row.includes(`data-col="${t}"`)) problems.push(`all/: ${b.key} has no cell in ${t}`);
        else if (sc && !row.includes(`>${sustained(sc)}</span>`)) problems.push(`all/: ${b.key} has no ${sustained(sc)} in ${t}`);
      }
      if (!row.includes('data-col="overall"')) problems.push(`all/: ${b.key} has no overall score cell`);
    }
  }
}

// History: the default chart is drawn in the HTML.
{
  const html = pages.get(join('history', 'index.html'));
  if (!html) problems.push('history/: missing');
  else if (!/<svg class="chart line-chart"/.test(html)) problems.push('history/: no chart in the HTML');
}

// Storage: each storage variant links to its page and shows its Sustained
// number in every test but no_db.
{
  const html = pages.get(join('storage', 'index.html'));
  if (stored.length && !html) problems.push('storage/: missing');
  else if (html) {
    for (const b of stored) {
      if (!html.includes(`/backend/${b.key}/`)) problems.push(`storage/: no link to ${b.key}`);
      for (const [t, sc] of Object.entries(b.scenarios)) {
        if (t === 'no_db') continue;
        if (!html.includes(`<span class="v">${sustained(sc)}</span>`)) problems.push(`storage/: ${b.key} has no ${sustained(sc)} in ${t}`);
      }
    }
  }
}

// How it's measured: every section heading and the first one open.
{
  const html = pages.get(join('method', 'index.html'));
  if (!html) problems.push('method/: missing');
  else {
    const quick = String(run.methodology ?? '').endsWith('-quick');
    const want = [
      'How the traffic is sent',
      quick ? 'What the numbers mean' : 'What the result means',
      'The tests',
      'Fairness rules',
      ...(quick ? ['Deep mode: the step search'] : []),
      'This run and the computer',
      'Marks next to results',
      'Words we use',
      'What these numbers can&#39;t tell you',
    ];
    want.forEach((t, i) => {
      if (!html.includes(`${i + 1}. ${t}`)) problems.push(`method/: no section "${i + 1}. ${t}"`);
    });
    if (!/<details class="m-section" id="m-load" open>/.test(html)) problems.push('method/: first section not open');
    if (!html.includes('class="m-example"')) problems.push('method/: no example test');
  }
}

// Contributions: a card for every entry.
{
  const html = pages.get(join('contributions', 'index.html'));
  const list = JSON.parse(await readFile(join(DATA, 'contributions.json'), 'utf8')).contributions ?? [];
  if (!html) problems.push('contributions/: missing');
  else for (const c of list) if (!html.includes(esc(c.title))) problems.push(`contributions/: no "${c.title}"`);
}

// llms.txt: every page and data file.
{
  const text = await readFile(join(DIST, 'llms.txt'), 'utf8').catch(() => '');
  if (!text) problems.push('llms.txt: missing');
  else {
    if (!text.includes('## How to read the numbers')) problems.push('llms.txt: no "How to read the numbers"');
    for (const page of pages.keys()) {
      const path = page.replace(/index\.html$/, '');
      if (path.startsWith('404')) continue;
      if (!text.includes(`/backend-benchmark/${path})`)) problems.push(`llms.txt: no link to ${path || '/'}`);
    }
    for (const e of index) {
      if (!text.includes(`/data/${e.id}/summary.json`)) problems.push(`llms.txt: no ${e.id}/summary.json`);
      for (const k of e.backends) if (!text.includes(`/data/${e.id}/${k}.json`)) problems.push(`llms.txt: no ${e.id}/${k}.json`);
    }
  }
}

for (const p of problems) console.error(`problem: ${p}`);
console.log(`${pages.size} pages checked, ${problems.length} problems`);
process.exit(problems.length ? 1 : 0);
