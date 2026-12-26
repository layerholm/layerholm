// german-all: allow legacy names (the old saved choice and the old words of the period are test data)
// Unit test: the heading for "month"/"last month" (public/period.js periodText) takes the month from the period of the server.
// Audit run 9, F9-07: with the device clock, shortly after midnight on the first of a month (device already in the new month, server still
// in the old one, or device in another time zone) another month stood above the numbers than the one the server had calculated.
// Also: a choice saved under the old key `zeitraum` with an old word moves to the key `period` with the new word (periodChosen).
// Control check: without the take-over in periodChosen the last test is red; without legacyValue('period') the old word is not understood.
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');
/** Device clock: it is already the 1st of December. */
class Clock extends Date {
  /** @param {...any} a */
  constructor(...a) { super(...(a.length ? a : ['2026-12-01T00:30:00'])); }
}
/** Empty callback for browser parts the test does not need. @returns {null} */
const nothing = () => null;

/**
 * The browser code of the period selection in a context with a fake store.
 * @param {Record<string, any>} saved saved values (key -> value)
 * @returns {{ run: (code: string) => any, saved: Record<string, any> }}
 */
function browser(saved = {}) {
  const store = {
    /** The saved value or the fallback. @param {string} k key @param {any} v fallback @returns {any} */
    get: (k, v) => (k in saved ? saved[k] : v),
    /** Save a value. @param {string} k key @param {any} v value @returns {void} */
    set: (k, v) => { saved[k] = v; },
  };
  const ctx = vm.createContext({ Date: Clock, Math, String, Number, Object, Array, RegExp, store,
    document: { addEventListener: nothing, querySelector: nothing }, window: { addEventListener: nothing } });
  vm.runInContext(fs.readFileSync(path.join(PUBLIC, 'legacy', 'old-names.js'), 'utf8'), ctx, { filename: 'old-names.js' });
  vm.runInContext(fs.readFileSync(path.join(PUBLIC, 'period.js'), 'utf8'), ctx, { filename: 'period.js' });
  return { run: (code) => vm.runInContext(code, ctx), saved };
}

test('F9-07: month from the period of the server, not from the device clock', () => {
  const { run } = browser();
  const periodText = run('periodText');
  assert.equal(periodText({ key: 'month', from: '2026-11-01' }), 'November 2026');
  assert.equal(periodText({ key: 'last_month', from: '2026-10-01' }), 'Oktober 2026');
});

test('an old word of the period gives the same heading', () => {
  const periodText = browser().run('periodText');
  assert.equal(periodText({ key: 'vormonat', from: '2026-10-01' }), 'Oktober 2026');
  assert.equal(periodText('alles'), 'gesamt');
});

test('a choice saved under the old key moves to the new key with the new word', () => {
  const { run, saved } = browser({ zeitraum: 'vormonat' });
  assert.equal(run("periodChosen('all')"), 'last_month');
  assert.equal(saved.period, 'last_month');
  assert.equal(saved.zeitraum, '');
  assert.equal(run("periodChosen('all')"), 'last_month', 'the second read uses the new key');
});

test('a saved choice with a wrong word is dropped and the default counts', () => {
  const { run } = browser({ zeitraum: 'nonsense' });
  assert.equal(run("periodChosen('6m')"), '6m');
});

test('the new key wins over the old one', () => {
  const { run } = browser({ period: '2026', zeitraum: 'alles' });
  assert.equal(run("periodChosen('all')"), '2026');
});
