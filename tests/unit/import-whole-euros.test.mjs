// "7,-" reads as seven euros on every way in, and an import stores money in cents and grams whole, like typing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { parseAmount } from '../../layerholm/lib/util/util.js';
import { readAmount } from '../../layerholm/lib/util/shop-values.js';
import { toSpools, toRecords } from '../../layerholm/lib/util/importer.js';

const SPELLINGS = [['7,-', 7], ['7,- €', 7], ['€ 7,-', 7], ['7,– €', 7], ['7,—', 7], ['7,−', 7], ['7.-', 7], ['7,--', 7], ['1.234,- €', 1234]];
const helpers = { today: () => '2026-12-31' };

test('a dash after the separator means no cents, for typed values, imports and shop files', () => {
  for (const [text, n] of SPELLINGS) {
    assert.equal(parseAmount(text), n, text);
    assert.equal(readAmount(text, ''), n, `shop ${text}`);
  }
  for (const text of ['7-', ',-', '-', '7,5-']) assert.ok(Number.isNaN(parseAmount(text)), text);
});

test('the browser reads it the same way', () => {
  const code = fs.readFileSync(new URL('../../layerholm/public/basics.js', import.meta.url), 'utf8');
  const read = vm.runInContext(`(${code.match(/^function readNumberText\([\s\S]*?^}/m)[0]})`, vm.createContext({}));
  for (const [text, n] of SPELLINGS) assert.equal(read(text, true), n, text);
});

test('imported money is stored in cents, grams whole', () => {
  const map = { manufacturer: 0, material: 1, price: 2, list_price: 3, weight_g: 4, remaining_g: 5 };
  const [spool] = toSpools([['A', 'PLA', '12,345', '7,- €', '1000', '812,6']], map, helpers).spools;
  assert.deepEqual([spool.price, spool.list_price, spool.weight_g, spool.remaining_g], [12.35, 7, 1000, 813]);
  const [cost] = toRecords('costs', [['€ 7,-', 'Kleber']], { price: 0, description: 1 }, helpers).items;
  assert.equal(cost.price, 7);
});
