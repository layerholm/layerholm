// The same receipt or order number of the same shop is only booked again after asking (goods receipt and purchase receipt).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import vm from 'node:vm';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { createPurchaseReceiptData } from '../../layerholm/lib/billing/purchase-receipt-data.js';
import { createGoodsReceiptRoutes } from '../../layerholm/lib/inventory/goods-receipt.js';
import { cut, source } from './browser-source.mjs';

/** Database with an empty schema. */
function database() {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  return db;
}

/** A part the test does not need. */
const nothing = () => {};

test('goods receipt: asked for the same shop and number, not for another shop, never without a number', async () => {
  const db = database();
  db.prepare("INSERT INTO purchases (date, shop, order_no) VALUES ('2026-01-05', 'Alpha', 'A-7')").run();
  let booked = 0, sent = null;
  /** The parsed body. @param {any} req @returns {Promise<any>} */
  const readBody = async (req) => req.body;
  /** Books nothing, counts. @returns {{ purchase_id: number }} */
  const bookReceipt = () => { booked++; return { purchase_id: 1 }; };
  /** Keeps the answer. @param {any} res @param {number} status @param {any} data */
  const send = (res, status, data) => { sent = { status, data }; };
  const incoming = { openDelivery: () => null, transaction: (fn) => fn() };
  const routes = createGoodsReceiptRoutes(/** @type {any} */ ({ db, readBody, bookReceipt, send, ki: { learn: nothing }, ...incoming }));
  /** @param {Record<string, any>} body */
  const post = (body) => routes.handlePurchaseRoutes(/** @type {any} */ ({ method: 'POST', body, me: { id: Math.random() } }), /** @type {any} */ ({}), 'receipt', null, [],
    new URL('http://x/'));
  await assert.rejects(post({ shop: ' alpha ', order_no: 'a-7', items: [] }),
    (e) => e.status === 409 && e.duplicate && /05\.01\.2026/.test(e.message) && /allow_duplicate/.test(e.hint));
  assert.equal(booked, 0);
  await post({ shop: 'Alpha', order_no: 'A-7', allow_duplicate: true });
  await post({ shop: 'Beta', order_no: 'A-7' });
  await post({ shop: 'Alpha', order_no: '' });
  assert.equal(booked, 3);
  assert.equal(sent.status, 201);
});

test('purchase receipt: a second one with the number is asked about; editing the first one is not', () => {
  const db = database();
  for (const id of [1, 2, 3, 4, 5]) db.prepare("INSERT INTO printers (id, name) VALUES (?, ?)").run(id, `P${id}`);
  const data = createPurchaseReceiptData({ db, HttpError, today: () => '2026-12-01' });
  /** A receipt for one printer. @param {number} id @param {object} [extra] */
  const body = (id, extra = {}) => ({ shop: 'Alpha', receipt_no: 'R-1', purchase_date: '2026-01-05', devices: [{ kind: 'printer', id, amount: '10' }], ...extra });
  const first = data.saveDoc(null, body(1));
  assert.throws(() => data.saveDoc(null, body(2)), (e) => e.status === 409 && e.duplicate);
  data.saveDoc(first.id, body(1, { warranty_months: 12 }));
  data.saveDoc(null, body(2, { shop: 'Beta' }));
  data.saveDoc(null, body(3, { receipt_no: '' }));
  data.saveDoc(null, body(4, { allow_duplicate: true }));
});

test('the app asks and sends again with the permission', async () => {
  const calls = [];
  /** The page around apiBookOnce: it refuses until the permission is sent. */
  const ctx = vm.createContext({ confirm: () => true, api: async (method, url, body) => {
    calls.push(body);
    if (!body.allow_duplicate) throw Object.assign(new Error('schon gebucht'), { duplicate: true });
    return 'ok';
  } });
  vm.runInContext(`async ${cut(source('basics.js'), 'function apiBookOnce')}`, ctx);
  assert.equal(await ctx.apiBookOnce('POST', 'receipt', { a: 1 }), 'ok');
  assert.equal(calls.length, 2);
  ctx.confirm = () => false;
  await assert.rejects(ctx.apiBookOnce('POST', 'receipt', { a: 1 }), /schon gebucht/);
});
