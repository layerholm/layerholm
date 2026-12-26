// The print view of a document (public/invoice-print.js) and the sum tiles of the invoice page: amounts, signs, rate and tax notes
// as the server sends them, worked out by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadScripts } from './browser-source.mjs';

/** A plain formatter: amounts with two decimals, text unchanged. */
const stubs = () => ({
  /** Money as text. @param {number} v */
  fmtEur: (v) => v.toFixed(2),
  /** Number as text. @param {number} v */
  fmtNum: (v) => String(v),
  /** Text as it is. @param {unknown} v */
  esc: (v) => String(v ?? ''),
  /** Date as it is. @param {string} v */
  fmtDate: (v) => v,
  /** No bank details. */
  invoiceBankLine: () => '',
  /** No tax free modes here. */
  invoiceIsTaxFree: () => false,
});
const print = loadScripts(['invoice-print.js'], stubs());
/** A document of 107 € at 7 %: 100 net, 7 tax. @param {Record<string, any>} [extra] */
const doc = (extra) => ({ type: 'invoice', tax_mode: 'S', vat: 7, net: 100, tax: 7, total: 107, due_date: '2027-03-15',
  lines: [{ pos: 1, text: 'Teil', qty: 1, piece: 100, net: 100 }], ...extra });
/** Readable text of the sum table. @param {Record<string, any>} d */
const sums = (d) => print.invoiceReceiptTablesHtml(d).replace(/<\/tr>/g, ' | ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('invoice at 7 %: net, the rate of the document and the gross amount', () => {
  const text = sums(doc());
  assert.match(text, /Summe netto 100\.00/);
  assert.match(text, /zzgl\. 7 % Umsatzsteuer 7\.00/);
  assert.match(text, /Rechnungsbetrag brutto 107\.00/);
});

test('credit note and cancellation: every amount with a minus', () => {
  for (const type of ['credit_note', 'cancellation']) {
    const text = sums(doc({ type }));
    assert.match(text, /Summe netto −100\.00/);
    assert.match(text, /Umsatzsteuer −7\.00/);
    assert.match(text, /Betrag brutto −107\.00/);
  }
});

test('small business: no tax line, the note of § 19', () => {
  const small = doc({ small: true, vat: 0, net: 100, tax: 0, total: 100 });
  assert.doesNotMatch(sums(small), /Umsatzsteuer/);
  assert.match(print.invoiceReceiptNotesHtml(small), /§ 19 UStG/);
});

test('invoice page: credits are shown with a minus, the other tiles without', () => {
  const ctx = loadScripts(['invoice-ledger.js'], { ...stubs(), ROUTES: {} });
  const html = vm.runInContext('ledgerSumsHtml({ invoiced: 500, credits: 119, paid: 200, open: 181, overdue: 0 })', ctx);
  const values = [...html.matchAll(/<b>([^<]*)<\/b>/g)].map((m) => m[1]);
  assert.deepEqual(values, ['500.00', '-119.00', '200.00', '181.00', '0.00']);
});
