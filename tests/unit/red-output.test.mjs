// A red check chain names every finding: all failed tests, file and line of type errors and code violations.
// Usage: node --test tests/unit/red-output.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { check } from '../../tools/check.mjs';
import { reports, risenPlaces } from '../../tools/type-check.mjs';
import { tempDir } from '../../tools/temp-run.mjs';
import { failingList } from '../failing-list.mjs';

/** @param {() => unknown} fn @returns {Promise<string>} what was printed meanwhile */
async function printed(fn) {
  const lines = [], log = console.log;
  /** @param {...unknown} parts */
  console.log = (...parts) => { lines.push(parts.join(' ')); };
  try { await fn(); } finally { console.log = log; }
  return lines.join('\n');
}

test('every failed test of a file is listed, also beyond the lines of the details', () => {
  const dir = tempDir('red-output-');
  const file = path.join(dir, 'many.test.mjs');
  const names = Array.from({ length: 12 }, (_, i) => `broken number ${i + 1}`);
  fs.writeFileSync(file, `import test from 'node:test';\nimport assert from 'node:assert';\n${names.map((n) => `test('${n}', () => assert.equal(1, 2));`).join('\n')}\n`);
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT; // a nested runner reports for itself
  const out = spawnSync(process.execPath, ['--test', '--test-reporter=spec', file], { encoding: 'utf8', env, timeout: 60000 }).stdout;
  const shown = failingList(out.slice(out.search(/^✖ failing tests:/m)), 20).join('\n');
  for (const name of names) assert.match(shown, new RegExp(`✖ ${name} .*many\\.test\\.mjs`), name);
});

test('a red step shows the findings with file and line first, however long the rest is', async () => {
  const out = ['lib/a.js:7  tooLong – 30 lines, depth 1', ...Array.from({ length: 60 }, (_, i) => `  folder ${i}`), 'public/b.js:3 TS2345 wrong'].join('\n');
  const text = await printed(() => check({ only: ['code'], quick: async () => ({ code: 1, out, ms: 1 }) }));
  /** @param {string} part */
  const at = (part) => text.indexOf(part);
  assert.ok(at('lib/a.js:7') > 0 && at('public/b.js:3') > at('lib/a.js:7') && at('folder 59') > at('public/b.js:3'), text);
});

test('the type check names file and line without --list, also for a risen state', async () => {
  const message = { file: 'lib/a.js', line: '12', code: 'TS2345', text: 'not assignable' };
  assert.match(await printed(() => reports('server', [message], { list: false, code: '', filter: [] })), /lib\/a\.js:12 TS2345 not assignable/);
  assert.deepEqual(risenPlaces(['noImplicitAny: 1 → 2 (more in: lib/a.js)'], [message, { ...message, file: 'lib/b.js' }]), ['lib/a.js:12 TS2345 not assignable']);
});
