// "+ Einkaufszettel" in the window "Unter Mindestbestand" counts what is on the list and on its way, like the order suggestion.
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';

test('only the missing rest goes onto the list', async () => {
  const list = [], posted = [];
  const incoming = [{ draft: { items: [{ kind: 'spool', manufacturer: 'A', material: 'PLA', color: 'rot', qty: 1 }] } }];
  /** Server double: list and incoming. */
  const ctx = vm.createContext({ api: async (method, url, body) => {
    if (method === 'POST') { posted.push(body.qty); list.push({ ...body }); return body; }
    return url === 'shopping' ? list : incoming;
  } });
  const src = source('stock.js');
  const key = /^const stockSortKeyOf = .*$/m.exec(src)[0];
  vm.runInContext(`${key}\n${cut(src, 'async function stockOrdered')}\n${cut(src, 'async function stockShopMissing')}\nglobalThis.f = stockShopMissing;`, ctx);
  const sort = { manufacturer: 'A', material: 'PLA', color: 'Rot', present: 3, min_stock: 5 };
  assert.equal(await ctx.f(sort), true);
  assert.equal(await ctx.f(sort), false);
  assert.deepEqual(posted, [1]);
});
