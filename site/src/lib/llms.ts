// llms.txt: what the site is, how to read the numbers, the leaders of each
// test in words, and a link to every page and data file, so an AI agent
// can answer from plain text without running any script.

import { QUESTION, errorPhrase, keptUp, languageLabel, methodName, msText, runLabel, sloPhrase, testInfo, unitFor } from './copy';
import { leaderSentence, resultsIn, topGroup } from './compare';
import { safeName } from './data';
import { href } from './href';
import { appCoreCount, hasSustained, isLegacy, isQuick, testsOf } from './metrics';
import type { RunIndexEntry } from './types';
import type { RunContext } from './render/runs';

export interface LlmsInput extends RunContext {
  /** Every framework any run measured, with its newest name. */
  frameworks: { key: string; name: string }[];
  /** "https://abdelaziz-mahdy.github.io" */
  origin: string;
}

/** Every page of the site, as paths under the base. */
export function sitePages(ctx: RunContext, frameworks: { key: string }[]): [string, string][] {
  const tests = testsOf(ctx.run);
  return [
    ['', `Who's fastest: the ranking in ${testInfo(tests[0] ?? 'db_mixed').short}`],
    ...tests.map((t): [string, string] => [`test/${t}/`, `The ranking in ${testInfo(t).short}`]),
    ['all/', 'All results: every framework in every test, with the overall score'],
    ['compare/', 'Compare up to four frameworks side by side (?k=key1,key2)'],
    ['history/', 'How the results changed from run to run'],
    ['method/', "How it's measured: the method, the limits, the computer"],
    ['storage/', 'The same app on different data stores (Postgres, PgBouncer, pgrust, SQLite, FOAM journal)'],
    ['contributions/', 'Fixes this benchmark led to in other projects'],
    ...frameworks.map((f): [string, string] => [`backend/${f.key}/`, f.key]),
  ];
}

/** Every data file, as paths under the base. */
export function dataFiles(index: RunIndexEntry[]): string[] {
  const out = ['data/index.json', 'data/history.json', 'data/contributions.json'];
  for (const e of index) {
    out.push(`data/${safeName(e.id)}/summary.json`);
    for (const k of e.backends) out.push(`data/${safeName(e.id)}/${safeName(k)}.json`);
  }
  return out;
}

export function llmsText(o: LlmsInput): string {
  const run = o.run;
  const url = (p: string) => `${o.origin}${href(p)}`;
  const tests = testsOf(run);
  const names = new Map(o.frameworks.map((f) => [f.key, f.name]));
  for (const b of run.backends) names.set(b.key, b.name);
  const cores = appCoreCount(run);
  const unit = unitFor(run, hasSustained(run));
  const newest = o.index[0];
  const leaders = tests.map((t) => {
    const all = resultsIn(run, t);
    const top = all.slice(0, Math.max(2, topGroup(all).length + 1));
    return `- ${leaderSentence(top, t, { all, average: isLegacy(run) })} (${all.length} frameworks measured; full ranking: ${url(t === tests[0] ? '' : `test/${t}/`)})`;
  });
  const how = isLegacy(run)
    ? 'The newest results use the old method: the average requests a second while simulated users were added, with no limit on reply time.'
    : `The main number for each framework and test is ${unit}: the most requests a second it ${
        isQuick(run) ? 'held steadily' : 'handled at a steady rate'
      } while 99 of every 100 replies came back ${sloPhrase(run)}, ${errorPhrase(run)} and it answered at least ${keptUp(run)} of what was sent. Higher is better. A "+" after a number (for example "84,750+") means our testing tool could send no more, so the framework may be faster; frameworks that tie there cannot be told apart. "Peak" is the most it answered however slow the replies got. "Burst" is what got through while twice the peak was sent for a short time, and "Recovery" is how many seconds it took to answer normally again. Reply times, processor and memory were measured at each framework's own result, so they describe it rather than rank it. Every framework gets ${cores} processor cores of its own on the same computer. Two results within the measuring step of each other are about the same.`;
  return [
    '# Backend Bench',
    '',
    `> ${QUESTION} The same small app, built in ${run.backends.length} backend frameworks across ${new Set(run.backends.map((b) => b.language)).size} languages, tested the same way on one computer. Open source; every result is kept as history.`,
    '',
    `Newest results: ${newest ? runLabel(newest, newest) : run.id} (${methodName(run.methodology)}, ${run.machine.cpu}, ${cores} cores for each app, reply limit ${msText(
      (run.params.slo as { p99_ms?: number } | undefined)?.p99_ms ?? 100,
    )}). Every page is plain HTML with the numbers as text and tables; no script is needed to read them.`,
    '',
    '## How to read the numbers',
    '',
    how,
    '',
    'Tests:',
    ...tests.map((t) => `- ${testInfo(t).short} (${testInfo(t).title}): ${testInfo(t).what}`),
    '',
    '## Fastest in each test',
    '',
    ...leaders,
    '',
    '## Pages',
    '',
    ...sitePages(o, o.frameworks)
      .filter(([p]) => !p.startsWith('backend/'))
      .map(([p, what]) => `- [${what}](${url(p)})`),
    '',
    '### Frameworks',
    '',
    ...o.frameworks.map((f) => {
      const b = run.backends.find((x) => x.key === f.key);
      return `- [${names.get(f.key) ?? f.name}${b ? ` (${languageLabel(b.language)})` : ''}](${url(`backend/${f.key}/`)})${b ? '' : ': not in the newest results'}`;
    }),
    '',
    '## Data',
    '',
    'JSON written by bench/report/report.py. index.json lists every run; <run>/summary.json has every framework\'s numbers in that run; <run>/<framework>.json adds the steps, phases and time series; history.json has each run\'s main numbers; contributions.json lists the fixes. Older runs are also shown on every page with ?run=<run id>.',
    '',
    ...dataFiles(o.index).map((p) => `- ${url(p)}`),
    '',
  ].join('\n');
}
