// A hint names only the fields the window really shows: a switched-off feature takes its field and its word along.
// Run: node --test tests/unit/switched-off-fields.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { cut, source } from './browser-source.mjs';

/** A page function with the switches that are on. @param {string} file @param {string} name @param {string[]} on @returns {any} */
function page(file, name, on) {
  const context = vm.createContext({ feat: (k) => on.includes(k), esc: (t) => t, fmtEur: (n) => `${n} €`, featSlim: () => false, featUsageKind: () => 'selling',
    viewerOnly: () => true, state: { settings: {} }, dateAttrs: () => '', projectMarginHtml: () => '', projectBoardCheckHtml: () => '', byRole: (admin) => admin,
    projectInvoiceHint: () => 'THE HINT' });
  vm.runInContext(cut(source(file), `function ${name}`), context);
  return context[name];
}

test('the new order before an invoice names the customer only with customers switched on', () => {
  /** The hint of the window. @param {string[]} on @returns {string} */
  const hint = (on) => page('projects.js', 'projectInvoiceHint', on)();
  assert.match(hint([]), /^Trag Name und Preis ein\..*Soll ein Kunde darauf stehen, schalte zuerst .*„Kunden“ ein\.$/);
  assert.equal(hint(['customers']), 'Trag Name, Kunde und Preis ein. Nach dem Speichern kommt die Rechnung.');
  const project = page('projects.js', 'projectFormHtml', []);
  assert.match(project({ invoice_next: true }, [], true), />THE HINT</, 'the window shows it');
  assert.doesNotMatch(project({}, [], true), /THE HINT/);
});

test('the note about locked fields before issuing names only what the project window has', () => {
  /** The sentence. @param {string[]} on @returns {string} */
  const locked = (on) => /Danach sind [^;]*/.exec(page('invoice.js', 'invoiceIssueAmountHtml', on)({ price_agreed: 5 }, false))[0];
  assert.equal(locked([]), 'Danach sind Name und Preis des Projekts gesperrt');
  assert.equal(locked(['customers', 'quotation']), 'Danach sind Name, Kunde, Preis und Kalkulation des Projekts gesperrt');
});
