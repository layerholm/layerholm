// In a selection list a long name is cut off on a phone: the number one chooses by stands in front of it (art finding A3 of audit run 1).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source } from './browser-source.mjs';

/** The source of one line or block of a page script, from a start to an end text. @param {string} file @param {RegExp} part @returns {string} */
const cut = (file, part) => part.exec(source(file))?.[0] ?? '';

test('the free pieces of a finished part come before its name', () => {
  const ctx = vm.createContext({ esc: String });
  vm.runInContext(cut('product-project.js', /^const prodpOptions = [\s\S]*?;$/m), ctx);
  const html = vm.runInContext('prodpOptions', ctx)([{ id: 1, name: 'Kabelhalter', variants: [{ id: 2, name: 'Orange', free: 125 }] }]);
  assert.equal(html, '<option value="1:2">frei 125 · Kabelhalter · Orange</option>');
});

// source guard: the same order in every other list whose entries end in a stock or an amount
test('no list puts a stock or an amount behind the name', () => {
  const lists = [['product-places.js', '${x.qty} Stück · ${esc(x.name)}'], ['maintenance.js', '${esc(p.unit)} · ${esc(p.name)}</option>'],
    ['remaining-weight.js', '${e.count} da · ${esc(e.manufacturer)}'], ['spool-actions.js', '${e.count} da · ${esc(e.manufacturer)}'],
    ['accessories.js', '${x.pack_total} Stk · ${esc(x.description)}'], ['small-parts.js', '${esc(x.unit)} · ${esc(x.name)}'],
    ['purchase-receipt-devices.js', '${fmtEur(p.amount)} · ${esc(p.text)}']];
  for (const [file, text] of lists) assert.ok(source(file).includes(text), `${file}: ${text}`);
});
