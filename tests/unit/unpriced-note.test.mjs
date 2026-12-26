// A spool without a price counts as 0 € material. Wherever costs or a quote come from it, a note says so and links the spool.
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';

const basics = source('basics.js');
const ctx = vm.createContext({ UNPRICED_BOOKED: '', esc: (s) => String(s).replace(/</g, '&lt;'), fmtEur: (n) => `${n} €`, fmtNum: (n) => String(n), feat: () => false,
  pagesCostParts: () => [] });
vm.runInContext(cut(basics, 'function unpricedSpoolsHtml'), ctx);
vm.runInContext(cut(source('prints.js'), 'function printsPrintDetailCostHtml'), ctx);

const FREE = { spool_id: 7, grams: 120, cost: 0, label: 'PLA <Rest>' };
const PAID = { spool_id: 8, grams: 50, cost: 1.2, label: 'PETG' };

test('Hinweis nennt jede Rolle ohne Preis einmal und führt zu ihr', () => {
  const html = ctx.unpricedSpoolsHtml([FREE, PAID, { ...FREE, grams: 3 }]);
  assert.match(html, /Eine Rolle ohne Preis ist dabei, ihr Material zählt mit 0 €\./);
  assert.equal(html.match(/href="#spool\?id=7"/g).length, 1);
  assert.ok(html.includes('PLA &lt;Rest>'), 'label is escaped');
  assert.ok(!html.includes('#spool?id=8'));
  assert.match(ctx.unpricedSpoolsHtml([FREE, { ...FREE, spool_id: 9 }]), /Rollen ohne Preis sind dabei/);
});

test('kein Hinweis mit Preis, ohne Rolle oder bei Kleinstmengen', () => {
  for (const items of [[PAID], [{ spool_id: null, grams: 40, cost: 0 }], [{ ...FREE, grams: 0.1 }], [], undefined]) {
    assert.equal(ctx.unpricedSpoolsHtml(items), '');
  }
});

test('gebuchter Druck zeigt den Hinweis unter den Kosten', () => {
  const html = ctx.printsPrintDetailCostHtml({ items: [FREE], cost_total: 1 });
  assert.match(html, /<\/table><div[^>]*unpriced-note/);
});

// source guard: these three build their HTML from the whole page state; the calls were checked in the browser at 375 and 1280 px
test('Vorschau, Projektkosten und Kalkulation zeigen ihn auch', () => {
  assert.match(cut(source('print-form.js'), 'function pfCostHtml'), /unpricedSpoolsHtml\(c\.items\)/);
  assert.match(cut(source('projects.js'), 'function projectExistingHtml'), /unpricedSpoolsHtml\(prints/);
  assert.match(cut(source('projects.js'), 'async function projectDrawQuote'), /unpricedSpoolsHtml\(prints/);
  assert.match(source('projects.js'), /projectDrawQuote\(p, prints[,)]/);
});
