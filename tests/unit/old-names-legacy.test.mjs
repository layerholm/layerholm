// german-all: allow legacy names (this test feeds the browser name tables with the old German names on purpose)
// What the interface still reads from addresses and from this browser's storage (layerholm/public/legacy/old-names.js). Answers of the server are not translated any more.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SOURCE = fs.readFileSync(new URL('../../layerholm/public/legacy/old-names.js', import.meta.url), 'utf8');
/**
 * Load the browser file into a fresh context and return its functions.
 * @returns {any} the functions of the file
 */
function load() {
  const ctx = vm.createContext({});
  const names = 'legacyValue, legacyStored, legacyParam, legacyPrinterParam, legacyHash, legacyOpenKeys, LEGACY_VALUES';
  vm.runInContext(`${SOURCE}\nthis.api = { ${names} };`, ctx);
  return /** @type {any} */ (ctx).api;
}
const o = load();

test('addresses of printed codes and bookmarks: old page names and parameters lead to the new ones', () => {
  assert.equal(o.legacyHash('#rolle?id=1'), '#spool?id=1');
  assert.equal(o.legacyParam(new URLSearchParams('jahr=2026'), 'year'), '2026');
  assert.equal(o.legacyPrinterParam(new URLSearchParams('drucker=2')), '2');
  assert.equal(o.legacyValue('invoiceState', 'ueberfaellig'), 'overdue');
});

test('choices saved in this browser in an earlier spelling are read', () => {
  assert.equal(o.legacyValue('stockStatus', 'da'), 'present');
  assert.equal(o.legacyValue('calendarView', 'woche'), 'week');
  assert.equal(o.legacyValue('period', 'vormonat'), 'last_month');
  assert.equal(o.legacyStored('qrUi', { seite: 'rechts' }, 'side'), 'rechts');
  assert.equal(o.legacyStored('qrUi', { side: 'left', seite: 'rechts' }, 'side'), 'left');
  assert.deepEqual(Object.keys(o.legacyOpenKeys({ 'drucker:2': true })), ['printer:2']);
});

test('values that only came from an older server are not translated any more', () => {
  for (const kind of ['printerStatus', 'bookReason', 'protection', 'usage', 'backupKind', 'vatSource', 'printResult', 'wishFileState', 'storageLevel']) {
    assert.equal(Object.hasOwn(o.LEGACY_VALUES, kind), false, kind);
  }
});
