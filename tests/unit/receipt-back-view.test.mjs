// Check run 18 (p18e): what the windows say. "Back to incoming" counts only free accessory pieces, cancelling a receipt names what was
// used, lending with a return date in the past shows a hint, and the bot sums the shopping list with the pack prices.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createBotWorkshopCommands } from '../../layerholm/lib/bot/bot-workshop.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');

/** Run one function of a browser file with stubs of the page around it. */
function load(file, name, stubs = {}) {
  const src = fs.readFileSync(path.join(PUBLIC, file), 'utf8'), from = src.indexOf(`function ${name}(`), to = src.indexOf('\n}\n', from);
  const box = vm.createContext({ esc: (t) => t, plural: (n, one, many) => (n === 1 ? one : many), fmtItemPrice: (n) => `${n}`, ...stubs });
  vm.runInContext(`${from < 0 ? `function ${name}() { return ''; }` : src.slice(from, to + 3)}globalThis.run = ${name};`, box);
  return box.run;
}

test('back to incoming: used accessory pieces stay booked and the window says how many', () => {
  const src = fs.readFileSync(path.join(PUBLIC, 'inflow.js'), 'utf8');
  const count = vm.runInNewContext(`(${src.match(/const inflowFreeCount = (.*);/)[1]})`);
  const groups = load('inflow.js', 'inflowPurchaseGroups')({ spools: [], hotends: [], expenses: [{ id: 1, name: 'Düse', qty: 10, used: 6, price: 20 }] });
  assert.equal(count(groups[0]), 4);
  assert.match(load('inflow.js', 'inflowUsedHtml')(groups[0]), /6 Stück benutzt oder aufgebraucht, bleibt gebucht/);
});

test('cancel question: printed, empty and lent spools and used accessories with their number', () => {
  const text = load('goods-receipt.js', 'goodsReceiptUsedText');
  const said = text({ spools: [{ printed: true }, { printed: true }, { lent_to: 'Max' }, { in_use: null }], expenses: [{ used: 6 }, { used: 0 }] });
  for (const part of [/2 Rollen schon bedruckt/, /1 Rolle gerade verliehen/, /6 Stück Zubehör benutzt/, /löscht es mit/]) assert.match(said, part);
  assert.equal(text({ spools: [{ in_use: null }], expenses: [{ used: 0 }] }), '');
});

test('lending: a return date in the past shows the hint, today or later does not', () => {
  let typed;
  /** Stand-ins for what the page offers. */
  const until = { value: '', addEventListener: (_, fn) => { typed = fn; } }, hint = { hidden: true };
  load('stock-tools.js', 'stockToolLendPastHint', { formModal: {}, $: (sel) => (sel === '[name=until]' ? until : hint), today: () => '2026-12-25' })();
  assert.ok(typed, 'the date field is watched');
  for (const [value, hidden] of [['2026-12-24', false], ['2026-12-25', true], ['', true]]) {
    until.value = value;
    typed();
    assert.equal(hint.hidden, hidden, `date "${value}"`);
  }
});

test('bot: the sum of the shopping list takes the pack prices', () => {
  const items = [{ kind: 'other', description: 'Düse', qty: 3, effective_price: 3.33, line_total: 10, links: [], signal: 'none' }];
  assert.match(createBotWorkshopCommands({ data: { shopping: () => items } }).cmdCart(), /ca\. 10,00/);
});
