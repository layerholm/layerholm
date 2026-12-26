// Every HTTP route of the app has a caller in the interface or a written reason (tools/route-callers.mjs). Finding m13-1: the button
// "Auskunft herunterladen" was removed with the app guests, the route stayed, and help and setup guide kept describing the button.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { tempDir } from '../helpers.mjs';
import { routeFindings, serverRoutes, EXCEPTIONS } from '../../tools/route-callers.mjs';

test('no route without a caller in the interface, no reason that is no longer needed', () => {
  assert.deepEqual(routeFindings(), { uncalled: [], stale: [] });
});

test('the disclosure of a guest is one of the routes and needs its link', () => {
  assert.ok(serverRoutes().has('data-info'), 'the route is seen');
  assert.ok(!EXCEPTIONS['data-info'], 'and it is no exception');
});

/** A small app folder with the given files. @param {Record<string, string>} files @returns {string} */
function appWith(files) {
  const dir = tempDir('lh-routes-');
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

test('tables and comparisons without a caller are reported, called ones and comments are not', () => {
  const app = appWith({
    'lib/a.js': `const PRINTER_ROUTES = {\n  live: { GET: f },\n  gone: { POST: f }, // ghost: { GET: f }\n};\n` +
      `function g() {\n  if (action === 'data-info') return 1;\n  if (action === 'shown') return 2;\n}\n`,
    'public/a.js': "api('GET', `printer/live?id=${id}`); const h = `${on ? `<a href=\"/api/x/shown\">` : ''}`;\n",
  });
  assert.deepEqual(routeFindings(app, {}).uncalled.map((u) => u.split(' ')[0]), ['data-info', 'printer/gone']);
  assert.deepEqual(routeFindings(app, { 'printer/gone': 'r', 'data-info': 'r', 'printer/live': 'r' }).stale, ['printer/live']);
});
