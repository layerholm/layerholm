// Audit run 19 (p19l 2): a list the server could not deliver is not remembered as an empty one – the next call asks again. Also: the source scan for
// columns only the gateway adds (p19l 1) and the sentence about "Offen" on the customers page (p19f 2).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { source, cut } from './browser-source.mjs';

/** A page context whose api() fails once and then answers. @param {any} answer @param {object} globals @returns {any} */
function failingOnce(answer, globals) {
  let calls = 0;
  const ctx = vm.createContext({ ...globals, Promise, Array, fail() {}, feat: () => true,
    /** Fails the first time. */
    api: async () => { calls += 1; if (calls === 1) throw new Error('offline'); return answer; } });
  /** How often the server was asked. */
  ctx.calls = () => calls;
  return ctx;
}

/** file, function, state before, call, what the second call must deliver */
const LOADERS = [
  { file: 'sales.js', fn: 'async function salesLoadCustomers', before: 'var salesCustCache = null;', call: 'salesLoadCustomers()', answer: [{ id: 1 }], got: (r) => r },
  { file: 'label-printers.js', fn: 'async function labelPrinterList', before: 'var labelPrinterCache = null; var labelPrinterFeatureOn = () => true;',
    call: 'labelPrinterList()', answer: { printers: [{ id: 1 }] }, got: (r) => r },
  { file: 'extra-fields.js', fn: 'function xfLoad', before: 'var xfLoaded = null, xfDefs = []; var xfExtraFieldsOn = () => true;',
    call: 'xfLoad()', answer: [{ id: 1 }], got: (r) => r },
  { file: 'maintenance.js', fn: 'async function maintenanceLoadParts', before: 'var maintenancePartsCache = null;',
    call: 'maintenanceLoadParts().then(() => maintenancePartsCache || [])', answer: { items: [{ id: 1 }] }, got: (r) => r },
  { file: 'print-form.js', fn: 'async function pfLoadParts', before: 'var pfx = { partList: null };',
    call: 'pfLoadParts(pfx).then(() => pfx.partList || [])', answer: { items: [{ id: 1 }] }, got: (r) => r },
];

for (const loader of LOADERS) {
  test(`${loader.file}: a failed call is asked again`, async () => {
    const ctx = failingOnce(loader.answer, {});
    vm.runInContext(`${loader.before}\n${cut(source(loader.file), loader.fn)}`, ctx);
    const first = await vm.runInContext(loader.call, ctx);
    assert.equal(first.length, 0, 'the failed call shows an empty list');
    const second = await vm.runInContext(loader.call, ctx);
    assert.equal(ctx.calls(), 2, 'the second call asks the server again');
    assert.equal(loader.got(second).length, 1);
  });
}

// source guard: the list is loaded inside a long function of the storage page
test('the printer list of before stays when the server does not answer', () => {
  assert.match(source('stock-basics.js'), /api\('GET', 'printer\/list'\)\.catch\(\(\) => state\.printers \|\| \[\]\)/);
});

// source guard: a sentence of the page text
test('the customers page says that "Offen" also counts agreed prices without an invoice', () => {
  assert.match(source('sales.js'), /Offen = noch nicht\s+bezahlte Rechnungen und vereinbarte Preise ohne Rechnung\./);
});

const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'lib');
/** Columns of wishes that only lib/gateway adds, once a gateway is connected. */
const GATEWAY_COLUMN = /\b(gateway_(ref|rev|sent|msg_until|guest_msg_until)|ready_for_pickup|pickup_hint|appointment_(day|time|by|state)|finished_photo(_sent)?)\b/;
/** SQL on the table wishes, in any kind of quotes */
const WISH_SQL = /(['"`])(?:(?!\1)[^\n])*\b(FROM|JOIN|UPDATE|INTO)\s+wishes\b(?:(?!\1)[^\n])*\1/g;
/** Files that name such a column in SQL after they have looked whether it is there */
const GUARDED = ['db/delete-list.js', 'db/names-p2-step.js'];

test('outside lib/gateway no SQL names a column that only the gateway adds', () => {
  const found = [];
  for (const name of fs.readdirSync(LIB, { recursive: true }).map(String)) {
    const file = name.replaceAll('\\', '/');
    if (!file.endsWith('.js') || file.startsWith('gateway/') || GUARDED.includes(file)) continue;
    for (const sql of fs.readFileSync(path.join(LIB, file), 'utf8').match(WISH_SQL) || []) if (GATEWAY_COLUMN.test(sql)) found.push(`${file}: ${sql.slice(0, 120)}`);
  }
  assert.deepEqual(found, []);
});
