// Credit note text without two colons; the customer's access request names every personal project field that anonymising removes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { source, cut } from './browser-source.mjs';
import vm from 'node:vm';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { createSales } from '../../layerholm/lib/billing/sales.js';
import { createInvoice } from '../../layerholm/lib/billing/invoice.js';

/** A part the test does not need. */
const nothing = () => {};

test('credit note: the reason follows a full sentence', () => {
  const ctx = vm.createContext({ esc: (v) => String(v), invoiceHtmlLines: (v) => v, invoiceIsTaxFree: () => false });
  vm.runInContext(cut(source('invoice-print.js'), 'function invoiceReceiptIntroHtml'), ctx);
  const html = ctx.invoiceReceiptIntroHtml({ type: 'credit', reason: 'Kratzer' });
  assert.match(html, /den folgenden Betrag gut\. Grund: Kratzer/);
  const pdf = fs.readFileSync(new URL('../../layerholm/lib/pdf/receipt-pdf.js', import.meta.url), 'utf8');
  // source guard: wording of the PDF, the drawn text is stored as glyph numbers
  assert.ok(!pdf.includes('Wir schreiben Ihnen gut:'));
  // source guard: wording of the PDF, see above
  assert.ok(pdf.includes('Wir schreiben Ihnen den folgenden Betrag gut.'));
});

test('access request: the fields "for whom", "for (customer)" and the handover are listed', async () => {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  db.exec("INSERT INTO customers (id, name) VALUES (1, 'Kim')");
  db.exec("INSERT INTO projects (name, customer_id, quote_for, person, handover) VALUES ('Holder', 1, 'Kim K.', 'Oma', 'shipped')");
  /** A request body that is empty. @returns {Promise<object>} */
  const readBody = async () => ({});
  /** No settings. @returns {object} */
  const getSettings = () => ({});
  /** Fixed day. @returns {string} */
  const today = () => '2026-12-01';
  /** Runs at once. @param {() => any} f */
  const transaction = (f) => f();
  const deps = { db, HttpError, send: nothing, readBody, getSettings, today, transaction, plannedProgress: nothing, invoiceMod: {} };
  createInvoice(/** @type {any} */ (deps));
  const sales = createSales(/** @type {any} */ (deps));
  let body = '';
  /** Keeps the file. @param {string} text */
  const end = (text) => { body = text; };
  await sales.handle('gdpr', '1', 'GET', new URL('http://x/'), /** @type {any} */ ({ me: { role: 'admin' } }), /** @type {any} */ ({ writeHead: nothing, end }));
  const [order] = JSON.parse(body).orders;
  assert.deepEqual([order.quote_for, order.person, order.handover], ['Kim K.', 'Oma', 'shipped']);
});
