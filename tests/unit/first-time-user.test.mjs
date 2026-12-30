// What a first-time user stumbled over: a delete question that names nothing, a tax choice without a word for small businesses, a search that knows no "ß".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { cut, source } from './browser-source.mjs';

/** Functions of a browser file with stand-ins. @param {string} file @param {string[]} starts @param {object} around @returns {any} */
function part(file, starts, around) {
  const ctx = vm.createContext(around), text = source(file);
  vm.runInContext(starts.map((start) => cut(text, start)).join('\n'), ctx);
  return ctx;
}

test('the delete question names the thing; "no" sends nothing', async () => {
  /** @type {string[]} */ const asked = [];
  const ctx = part('forms.js', ['async function formDeleteRecord'], { stockSpoolTitle: () => 'Bambu Lab PLA Rot',
    /** The person says no. @param {string} q the question */
    confirm: (q) => { asked.push(q); return false; },
    api: () => assert.fail('nothing may be sent') });
  assert.equal(await ctx.formDeleteRecord('spools', { id: 7 }), false);
  await ctx.formDeleteRecord('hotends', { id: 1, name: 'Hotend 0,4' });
  await ctx.formDeleteRecord('expenses', { id: 2, description: 'Kleber' });
  assert.match(asked[0], /^Rolle 7 \(Bambu Lab PLA Rot\) löschen\?/);
  assert.match(asked[1], /^„Hotend 0,4“ löschen\?/);
  assert.match(asked[2], /^„Kleber“ löschen\?/);
});

test('issue an invoice: without a rate set, the choice says what a small business does', () => {
  const ctx = part('invoice.js', ['function invoiceIssueVatHtml'], { INVOICE_VAT_MIN: 1, INVOICE_VAT_SOURCE: { setting: 'Einstellung' },
    legacyValue: (/** @type {any} */ _k, /** @type {any} */ v) => v, esc: String, taxRateOptionsHtml: () => '' });
  assert.match(ctx.invoiceIssueVatHtml({ vat: 0 }, false), /Kleinunternehmer\? .*Rechnungen & Angebote/);
  assert.doesNotMatch(ctx.invoiceIssueVatHtml({ vat: 19 }, false), /Kleinunternehmer/, 'with a rate set there is nothing to explain');
});

test('scan companion: ß and ss are the same', () => {
  const norm = source('search-words.js').match(/^const searchNorm = .*$/m)[0].replace('const', 'var');
  const ctx = vm.createContext({ companionQuery: 'GROSS', companionPlace: () => 'Regal' });
  vm.runInContext(`${norm}\n${cut(source('companion.js'), 'function companionMatch')}`, ctx);
  assert.ok(ctx.companionMatch({ manufacturer: 'X', material: 'PLA', color: 'Groß' }));
});
