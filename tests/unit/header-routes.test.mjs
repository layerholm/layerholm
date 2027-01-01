// Header comments name routes that exist: no old German path words behind GET, POST, PUT or DELETE.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const APP = new URL('../../layerholm/', import.meta.url);
/** A route in a comment with a word the routes had before they became English. */
const OLD_WORDS = 'auftrag|sorte|termin|diagnose|kaufbeleg|datei(?:en)?|foto|stockplus\\/(?:reste|vergleich|aufraeumen|preise|verliehen)';
const OLD_ROUTE = new RegExp(`^\\s*(?:\\/\\/|\\*|\\/\\*\\*).*(?:GET|POST|PUT|DELETE|\\/api\\/)[^\\n]*[ /](?:${OLD_WORDS})(?![\\w-])`);
/** The routes the stock tools really handle. */
const actions = (/** @type {string} */ source) => [...source.matchAll(/action === '([a-z]+)'/g)].map((m) => m[1]);

/** The lines of one folder of the app that name an old route. @param {string} dir @returns {string[]} */
function oldRoutes(dir) {
  const root = new URL(`${dir}/`, APP);
  const files = fs.readdirSync(root, { recursive: true, encoding: 'utf8' }).map((f) => f.replaceAll('\\', '/'))
    .filter((f) => f.endsWith('.js') && !/(^|\/)(legacy|node_modules)\//.test(f));
  return files.flatMap((file) => fs.readFileSync(new URL(file, root), 'utf8').split('\n')
    .flatMap((line, i) => (OLD_ROUTE.test(line) ? [`${dir}/${file}:${i + 1}`] : [])));
}

test('no comment names a route by its old name', () => {
  assert.deepEqual(['lib', 'public', 'gateway', 'shared'].flatMap(oldRoutes), []);
});

test('the header of the stock tools lists exactly its routes', () => {
  const source = fs.readFileSync(new URL('lib/inventory/stock-tools.js', APP), 'utf8');
  const listed = [...source.matchAll(/^\/\/ {3}(?:GET|DELETE) stockplus\/([a-z]+)/gm)].map((m) => m[1]);
  // source guard: a header comment is text, nothing runs it
  assert.deepEqual(listed.sort(), actions(source).sort());
});
