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

for (const p of problems) console.error(`problem: ${p}`);
console.log(`${pages.size} pages checked, ${problems.length} problems`);
process.exit(problems.length ? 1 : 0);
