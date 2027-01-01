// "AMS / CFS" › "Live" for a printer without a multi-colour unit shows the app's slots instead of staying empty (public/ams-graphic.js).

import vm from 'node:vm';
import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

/** Source of a browser script. */
const read = (name) => fs.readFileSync(new URL(`../../layerholm/public/${name}`, import.meta.url), 'utf8');
/** Stand-ins for the names the card takes from other scripts. */
const ctx = vm.createContext({
  /** Only what the script touches while loading. */
  document: { addEventListener() {} }, esc: (s) => String(s), fmtNum: (n) => String(n), printerRefreshAmsK() {}, legacyValue: (_scope, v) => v,
  /** No link in the test. */
  jumpLinkHtml: () => '', terms: (s) => s, printerStatusHtml: () => '', amsSlotName: (u) => u.name, stockRemainingInfo: (s) => ({ g: s.remaining_g }),
  /** Title of a roll. */
  stockSpoolTitle: (s) => `${s.material} ${s.color}`,
});
vm.runInContext(read('ams-graphic.js'), ctx);
const units = [{ id: 3, name: 'Spule am Drucker', slots: 1, slot_list: [{ slot: 1, spool: { material: 'PLA', color: 'Rot', remaining_g: 800 } }] }];
const live = { enabled: true, configured: true, status: 'connected', ams: [], ext: [] };

test('a connected printer without a unit: says so and shows the roll, tappable like a slot of the drawing', () => {
  const html = ctx.lvLiveAmsHtml(live, units, null);
  assert.match(html, /meldet keine Einheit mit mehreren Fächern/);
  assert.match(html, /data-lu="3" data-ls="1"[^>]*>Spule am Drucker: PLA Rot · 800 g</);
});

test('an empty slot is named empty; a printer that is not reachable shows what the app has', () => {
  const empty = [{ ...units[0], slot_list: [{ slot: 1, spool: null }] }];
  assert.match(ctx.lvLiveAmsHtml(live, empty, null), />Spule am Drucker: leer</);
  const off = ctx.lvLiveAmsHtml({ ...live, status: 'off' }, units, null);
  assert.match(off, /erreicht den Drucker gerade nicht\. In der App steht:/);
  assert.match(off, /data-lu="3" data-ls="1"/);
});

test('beside a unit, the empty "Spule am Drucker" keeps its place in the drawing', () => {
  /** Only what the assignment of units needs. */
  const full = vm.createContext({ document: { addEventListener() {} }, termsStandardUnit: (type) => type === 'AMS' });
  vm.runInContext(read('ams-graphic.js'), full);
  const own = [{ id: 3, name: 'Spule am Drucker', type: 'Extern', slots: 1, slot_list: [{ slot: 1, spool: null }] }];
  const report = { ams: [{ id: 0, trays: [] }], ext: [{ slot: 1, empty: true }] };
  assert.deepEqual(full.lvBlocksWithAppUnits(report, own).map((b) => [b.id, b.appU?.id]), [[0, undefined], ['ext', 3]]);
  assert.deepEqual(full.lvBlocksWithAppUnits(report, []).map((b) => b.id), [0], 'no such slot in the app: nothing to show');
  assert.deepEqual(full.lvBlocksWithAppUnits({ ...report, ext: [] }, own).map((b) => b.id), [0], 'the printer reports no holder');
});
