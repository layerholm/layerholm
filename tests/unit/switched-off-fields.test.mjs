// A hint names only the fields the window really shows: a switched-off feature takes its field and its word along.
// Run: node --test tests/unit/switched-off-fields.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { SMALL_AMOUNT } from '../../layerholm/lib/billing/invoice-basics.js';
import { cut, source } from './browser-source.mjs';

/** A page function with the switches that are on. @param {string} file @param {string} name @param {string[]} on @returns {any} */
function page(file, name, on) {
  const context = vm.createContext({ feat: (k) => on.includes(k), esc: (t) => t, fmtEur: (n) => `${n} €`, featSlim: () => false, featUsageKind: () => 'selling',
    viewerOnly: () => true, state: { settings: {} }, dateAttrs: () => '', projectMarginHtml: () => '', projectBoardCheckHtml: () => '', byRole: (admin) => admin,
    featSwitchHtml: () => 'LINK', INVOICE_SMALL_AMOUNT: 250 });
  vm.runInContext(cut(source(file), `function ${name}`), context);
  return context[name];
}

test('without „Kunden“ the invoice windows say what an invoice can carry, before anything is typed', () => {
  /** The notice. @param {string[]} on @returns {string} */
  const notice = (on) => page('invoice.js', 'invoiceNoCustomersHtml', on)();
  assert.match(notice([]), /keine Anschrift.*250 €.*„Kunden“. LINK/);
  assert.equal(notice(['customers']), '');
});

test('the limit of the page is the small amount of the server', () => {
  // source guard: two constants of page and server must stay equal; the page script has no way to ask the server for it
  assert.equal(Number(/const INVOICE_SMALL_AMOUNT = (\d+)/.exec(source('invoice.js'))?.[1]), SMALL_AMOUNT);
});

test('the note about locked fields before issuing names only what the project window has', () => {
  /** The sentence. @param {string[]} on @returns {string} */
  const locked = (on) => /Danach sind [^;]*/.exec(page('invoice.js', 'invoiceIssueAmountHtml', on)({ price_agreed: 5 }, false))[0];
  assert.equal(locked([]), 'Danach sind Name und Preis des Projekts gesperrt');
  assert.equal(locked(['customers', 'quotation']), 'Danach sind Name, Kunde, Preis und Kalkulation des Projekts gesperrt');
});
