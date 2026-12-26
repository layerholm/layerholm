// The export file of Spoolman (spoolman/export.py): flat columns sorted by name, so the filament's price and weight stand before the ones
// of the spool, no remaining weight, numbers with a point. Built by hand after that source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readTable, toSpools, guessMapping } from '../../layerholm/lib/util/importer.js';

const RECORDS = [
  { archived: 'False', 'filament.color_hex': '000000', 'filament.material': 'PLA', 'filament.name': 'PLA Schwarz', 'filament.price': '25.0', 'filament.vendor.name': 'A',
    'filament.weight': '750.0', initial_weight: '1000.0', price: '30.5', used_weight: '187.655' },
  { archived: 'False', 'filament.color_hex': '', 'filament.material': 'PETG', 'filament.name': 'Rot', 'filament.price': '25.0', 'filament.vendor.name': 'B',
    'filament.weight': '750.0', initial_weight: '', price: '', used_weight: '0.0' },
  { archived: 'True', 'filament.color_hex': '', 'filament.material': 'ABS', 'filament.name': 'Grau', 'filament.price': '', 'filament.vendor.name': 'C',
    'filament.weight': '', initial_weight: '', price: '', used_weight: '1000.0' },
];
/** Spools read from a file. */
const spools = (text, name) => {
  const [header, ...rows] = readTable(Buffer.from(text), name);
  return toSpools(rows, guessMapping(header), { today: () => '2026-12-25' });
};
const HEADER = Object.keys(RECORDS[0]);
const CSV = [HEADER.join(','), ...RECORDS.map((r) => HEADER.map((h) => r[h]).join(','))].join('\r\n');

for (const [name, text] of [['CSV', CSV], ['JSON', JSON.stringify(RECORDS)]]) {
  test(`Spoolman ${name} export: the spool's price and weight before the filament's, the rest from the used weight`, () => {
    const { spools: [own, plain], skipped } = spools(text, `x.${name.toLowerCase()}`);
    assert.deepEqual([own.price, own.weight_g, own.remaining_g, own.status, own.color_hex], [30.5, 1000, 812, 'opened', '#000000']);
    assert.deepEqual([plain.price, plain.weight_g, plain.status], [25, 750, 'new']);
    assert.deepEqual(skipped.map((x) => /verbraucht/.test(x.why)), [true]);
  });
}

// sec21a: a column name of a foreign file wrote into the object all others inherit from
test('column names like __proto__ do not reach the built-in objects', () => {
  const evil = { ...RECORDS[0], 'constructor.prototype.planted': 'x', 'filament.constructor.prototype.planted': 'x' };
  const json = JSON.stringify([evil]).replace('{', '{"__proto__.planted":"x","filament.__proto__.planted":"x","archived.toString.planted":"x",');
  const names = [...HEADER, '__proto__.planted', 'constructor.prototype.planted'];
  const csv = [names.join(','), names.map((h) => RECORDS[0][h] ?? 'x').join(',')].join('\r\n');
  try {
    for (const [text, name] of [[json, 'x.json'], [csv, 'x.csv']]) {
      assert.equal(spools(text, name).spools.length, 1, name);
      assert.equal(/** @type {any} */ ({}).planted, undefined, name);
      assert.equal(/** @type {any} */ (Object).planted, undefined, name);
    }
  } finally { delete /** @type {any} */ (Object.prototype).planted; }
});
