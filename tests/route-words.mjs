// Every address the source of the app knows, for tests that read them all (view-leak-sweep-test.mjs, rights-leak-test.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { APP } from './helpers.mjs';

/** Text of every script under lib. @returns {string[]} */
function libSources() {
  return fs.readdirSync(path.join(APP, 'lib'), { recursive: true }).map(String).filter((f) => f.endsWith('.js'))
    .map((f) => fs.readFileSync(path.join(APP, 'lib', f), 'utf8'));
}

/** Add the path words of one source line. @param {string} line @param {Set<string>} words */
function addWords(line, words) {
  if (/(sub|action|resource|param|parts\[\d\]|p\[\d\]|second|third|what|area|kind)\s*[!=]==\s*'/.test(line)) {
    for (const m of line.matchAll(/'([a-z][\w.-]{0,30})'/g)) words.add(m[1]);
  }
  const key = /^\s{2,}'?([a-z][\w.-]{0,30})'?: (\{ ?(GET|'')|\{$|ok200|\[|async|\(\))/.exec(line);
  if (key) words.add(key[1]);
  const inline = /(?:GET|'GET) ([a-z][\w.-]*)/.exec(line);
  if (inline) words.add(inline[1]);
  for (const m of line.matchAll(/'?([a-z][\w.-]{0,30})'?: \{ ?'?\*?'?:? ?\{? ?GET\b/g)) words.add(m[1]);
}

/** Every word that the source compares a path part with, or uses as a route key. @returns {string[]} */
export function routeWords() {
  const words = new Set();
  for (const line of libSources().flatMap((t) => t.split('\n'))) addWords(line, words);
  return [...words];
}

/** First parts the source names: keys of the route tables and comparisons with the resource. @returns {string[]} */
export function routeHeads() {
  const table = fs.readFileSync(path.join(APP, 'lib', 'http', 'routes-table.js'), 'utf8');
  const heads = new Set([...table.matchAll(/^ {4}'?([a-z][\w-]*)'?:/gm)].map((m) => m[1]));
  for (const m of table.matchAll(/'?\b([a-z][a-z0-9_-]*)'?: [A-Z_]+_ROUTES\b/g)) heads.add(m[1]);
  const compared = libSources().flatMap((t) => [...t.matchAll(/(?:resource|parts\[0\]|p\[0\]) ?[!=]== '([a-z][\w-]*)'/g)]);
  for (const m of compared) heads.add(m[1]);
  return [...heads];
}

/** Run jobs a few at a time. */
export async function inParallel(jobs, width, run) {
  let next = 0;
  await Promise.all(Array.from({ length: width }, async () => { while (next < jobs.length) await run(jobs[next++]); }));
}
