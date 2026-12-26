// A failed price check (no network, shop down) keeps the stored list and tier prices of every link; a successful one replaces them.
// The page then says that the prices are old (public/purchase.js).
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import https from 'node:https';
import vm from 'node:vm';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createPriceHistory, createPriceCheck } from '../../layerholm/lib/inventory/purchasing.js';
import { source, cut } from './browser-source.mjs';

/** Answer of every shop: status and body. */
let shop = { status: 500, body: '' };
mock.method(dns, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }]);
mock.method(https, 'request', (url, options, onResponse) => Object.assign(new EventEmitter(), {
  /** Give the answer of the shop. */
  end: () => setImmediate(() => onResponse(Object.assign(Readable.from([Buffer.from(shop.body)]), { statusCode: shop.status, headers: {} }))),
  /** Nothing to close in the stand-in. */
  destroy: () => {},
}));

/** Database with one shopping entry that has stored prices on all three kinds of link. */
function filled() {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  /** What the price check needs of the app. */
  const core = { db, today: () => '2026-12-24', round2: (n) => Math.round(n * 100) / 100, HttpError: Error, late: { getSettings: () => ({}) }, getSettings: () => ({}),
    /** Number of a further link. */
    linkNo: (l) => 100 + l.id, llmOpts: () => null, ensureShipping: async () => {} };
  createPriceHistory(core);
  db.prepare(`INSERT INTO shopping (kind, description, url, url2, shop_price, shop_list_price, shop_tiers, shop2_price, shop2_list_price)
    VALUES ('expense', 'Kleber', 'https://a.test/p', 'https://b.test/p', 10, 12, '[{"min":1,"price":10}]', 11, 13)`).run();
  db.prepare("INSERT INTO shop_links (shopping_id, url, price, list_price) VALUES (1, 'https://c.test/p', 9, 14)").run();
  createPriceCheck(core);
  return { db, core };
}
/** Stored list and tier prices of all links. @param {DatabaseSync} db @returns {object} */
const stored = (db) => {
  const s = db.prepare('SELECT shop_price, shop_list_price, shop_tiers, shop2_list_price, shop_error FROM shopping').get();
  const l = db.prepare('SELECT list_price, price FROM shop_links').get();
  return { price: s.shop_price, list: s.shop_list_price, tiers: s.shop_tiers, list2: s.shop2_list_price, linkList: l.list_price, linkPrice: l.price, error: s.shop_error };
};

test('a failed check keeps list and tier prices of every link', async () => {
  const { db, core } = filled();
  shop = { status: 500, body: '' };
  await core.checkPrices({ id: 1 });
  const s = stored(db);
  assert.ok(s.error, 'the failure is stored');
  assert.deepEqual([s.price, s.list, s.tiers, s.list2, s.linkList, s.linkPrice], [10, 12, '[{"min":1,"price":10}]', 13, 14, 9]);
});

test('a successful check without a list price removes the old one', async () => {
  const { db, core } = filled();
  const offer = { '@type': 'Product', name: 'Kleber', offers: { price: '8.00' } };
  shop = { status: 200, body: `<script type="application/ld+json">${JSON.stringify(offer)}</script>` };
  await core.checkPrices({ id: 1 });
  const s = stored(db);
  assert.deepEqual([s.price, s.list, s.tiers, s.list2, s.linkList], [8, null, null, null, null]);
});

test('the list says that old prices are old instead of „geprüft“ now', () => {
  const ctx = vm.createContext({ fmtEur: (n) => `${n} €`, esc: (t) => t, purchaseKgTxt: () => '', purchaseShipTxt: () => '', purchaseTimeAgo: () => 'gerade eben',
    purchaseShopTierHtml: () => '', purchaseShopLinksMultiHtml: () => '' });
  vm.runInContext(cut(source('purchase.js'), 'function purchaseShopLine'), ctx);
  const item = { url: 'https://a.test/p', shop_price: 10, shop_list_price: 12, shop_checked_at: '2026-12-24T00:00:00Z', links: [{ n: 1 }] };
  const failedLine = vm.runInContext('purchaseShopLine', ctx)({ ...item, shop_error: 'Shop nicht erreichbar' });
  assert.match(failedLine, /alte Preise, letzte Prüfung fehlgeschlagen/);
  assert.doesNotMatch(failedLine, /geprüft gerade eben/);
  assert.match(vm.runInContext('purchaseShopLine', ctx)(item), /geprüft gerade eben/);
});
