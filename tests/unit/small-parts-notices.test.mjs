// Small parts: merging different units asks first, booking a bill of materials says what was not there, fractions are not rounded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';

const text = source('small-parts.js');
/** The two functions with a page that notes questions and notices. @param {boolean} answer */
function page(answer) {
  const asked = [], told = [];
  /** The page notes the question and answers it. @param {string} m */
  const confirm = (m) => { asked.push(m); return answer; };
  const context = vm.createContext({ fmtNum: (n, d) => n.toLocaleString('de-DE', { maximumFractionDigits: d }),
    confirm, toast: (m) => told.push(m) });
  vm.runInContext(`${cut(text, 'function partsMergeConfirmed')}${cut(text, 'function partsBomUsedText')}`, context);
  return { context, asked, told };
}

test('merging pieces into metres asks and obeys the answer, equal units do not ask', () => {
  const rod = { name: 'Stange', unit: 'm', stock: 2 }, screws = { name: 'Schraube', unit: 'Stk', stock: 27.5 };
  const no = page(false);
  assert.equal(no.context.partsMergeConfirmed(screws, rod), false);
  assert.match(no.asked[0], /27,5 auf 2/);
  assert.equal(no.context.partsMergeConfirmed(screws, { ...rod, unit: 'Stk' }), true);
  assert.equal(no.asked.length, 1);
  assert.equal(no.context.partsMergeConfirmed(screws, undefined), false);
  assert.equal(no.told.length, 1);
});

test('the notice after booking names the parts that did not suffice', () => {
  const { context } = page(true);
  assert.equal(context.partsBomUsedText([{ name: 'Magnet', unit: 'Stk' }]), 'Abgebucht');
  assert.match(context.partsBomUsedText([{ name: 'Magnet', unit: 'Stk', missing: 2.5 }]), /nicht gereicht: Magnet \(2,5 Stk zu wenig\)/);
});

test('a bill of materials shows halves instead of rounding them', () => {
  const { context } = page(true);
  Object.assign(context, { esc: String, calibFmtCount: String });
  vm.runInContext(cut(text, 'function partsBomItemHtml'), context);
  assert.match(context.partsBomItemHtml({ name: 'Magnet', unit: 'Stk', qty: 2.5, stock: 27.5 }), /27,5 Stk da/);
});
