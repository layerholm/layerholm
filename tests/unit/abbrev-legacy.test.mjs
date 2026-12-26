// german-all: allow legacy names (old browser storage keys and jump field ids of earlier releases)
// Choices and jump links that earlier releases stored under abbreviated German names still work under the English names.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SOURCE = fs.readFileSync(new URL('../../layerholm/public/legacy/old-names.js', import.meta.url), 'utf8');
/** Old storage key -> key the pages read today. */
const KEYS = { reStatus: 'invoiceStatus', reYear: 'invoiceYear', etFormat: 'labelFormat', etLayout: 'labelLayout', dpPrinter: 'printStatsPrinter',
  dpGal: 'printStatsGal', dpPersYear: 'printStatsPersYear' };

/** The script of the old names, run with a browser storage holding the given entries. @param {Record<string, string>} entries */
function loaded(entries) {
  const data = new Map(Object.entries(entries));
  const localStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
  const ctx = vm.createContext({ localStorage, URLSearchParams });
  vm.runInContext(SOURCE, ctx);
  return { data, ctx };
}

// source guard: wiring of the names: the script above is run; here each new key must be one a page actually reads
test('choices stored under abbreviated keys move to the English keys and are read there', () => {
  const { data } = loaded(Object.fromEntries(Object.keys(KEYS).map((k) => [k, `value of ${k}`])));
  assert.deepEqual(Object.fromEntries(data), Object.fromEntries(Object.entries(KEYS).map(([old, key]) => [key, `value of ${old}`])));
  const pages = fs.readdirSync(new URL('../../layerholm/public/', import.meta.url)).filter((f) => f.endsWith('.js'))
    .map((f) => fs.readFileSync(new URL(`../../layerholm/public/${f}`, import.meta.url), 'utf8')).join('\n');
  for (const key of Object.values(KEYS)) assert.ok(pages.includes(`store.get('${key}'`), `${key} is read`);
});

// source guard: wiring of the names: the script above is run; here the renamed jump field must exist on the settings page
test('stored jump links to the backup fields reach the renamed fields', () => {
  const { ctx } = loaded({});
  const events = fs.readFileSync(new URL('../../layerholm/public/settings.js', import.meta.url), 'utf8')
    + fs.readFileSync(new URL('../../layerholm/public/settings-events.js', import.meta.url), 'utf8');
  for (const old of ['bk-check', 'bk-list', 'bk-now']) {
    const field = vm.runInContext(`legacyValue('jumpField', '${old}')`, ctx);
    assert.equal(field, old.replace('bk-', 'backup-'));
    assert.ok(events.includes(field), `${field} exists on the settings page`);
  }
  vm.runInContext(fs.readFileSync(new URL('../../layerholm/public/settings-jump.js', import.meta.url), 'utf8'), ctx);
  assert.equal(vm.runInContext("jumpRead(new URLSearchParams('g=backup&f=bk-now'))?.f", ctx), 'backup-now', 'an old link lands on the renamed field');
});
