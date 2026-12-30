// Nozzle choice on a print: a two-nozzle printer names both sides or asks for the missing one, and the nozzles of other printers wait behind a fold.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { cut, source } from './browser-source.mjs';
import { SIDE_NAMES } from '../../layerholm/lib/printers/hotend-slot.js';

const TOOLS = [{ index: 0, name: SIDE_NAMES.left, compartments: 0 }, { index: 1, name: SIDE_NAMES.right, compartments: 0 }];
const PRINTERS = [{ id: 1, name: 'H2D', model: 'H2D', tools: TOOLS }, { id: 2, name: 'Werkbank', model: 'P1S', tools: [{ index: 0, name: 'single', compartments: 0 }] }];
/** A stored nozzle. @param {number} id @param {object} rec */
const nozzle = (id, rec) => ({ id, name: `Düse ${id}`, size: 0.4, status: 'stock', printer_id: null, tool_slot: null, ...rec });

const CUTS = [['pages.js', 'const pagesHotendLabel'], ['nozzles.js', 'function nozzlesPrinterOf'],
  ['nozzles.js', 'function nozzlesToolsOf'], ['nozzles.js', 'function nozzlesHotendSlot'], ['print-form.js', 'function pfHotendChoices'],
  ['print-form.js', 'const pfNames'], ['print-form.js', 'function pfHotendElsewhere'], ['print-form.js', 'function pfHotendChipsHtml'],
  ['print-form.js', 'function pfHotendSideHtml'], ['print-form.js', 'function pfHotendChipText']];
/** The choice of the print form with the printers of the test. */
const page = () => {
  const ctx = vm.createContext({ state: { printers: PRINTERS }, fmtNum: (/** @type {number} */ n) => String(n).replace('.', ','), esc: String,
    sortAZ: (/** @type {string} */ a, /** @type {string} */ b) => a.localeCompare(b) });
  vm.runInContext(source('pages.js').match(/^const pagesIsStainless.*$/m)[0].replace('const', 'var'), ctx);
  vm.runInContext(CUTS.map(([file, start]) => cut(source(file), start).replace(/^const (\w+)/, 'var $1')).join('\n'), ctx);
  return /** @type {any} */ (ctx);
};

test('an installed nozzle of a two-nozzle printer without a side says so, and the form asks for it', () => {
  const ctx = page();
  const left = nozzle(1, { status: 'installed', printer_id: 1, tool_slot: 0 }), open = nozzle(2, { status: 'installed', printer_id: 1 });
  assert.match(ctx.pfHotendChipText(left), /· links ●$/);
  assert.match(ctx.pfHotendChipText(open), /· Seite fehlt ●$/);
  assert.match(ctx.pfHotendSideHtml([left, open], 1), /„Düse 2 0,4 mm“ fehlt die Seite/);
  assert.equal(ctx.pfHotendSideHtml([left], 1), '');
  // one nozzle only: there is no side to ask for
  assert.match(ctx.pfHotendChipText(nozzle(3, { status: 'installed', printer_id: 2 })), /^Düse 3 0,4 mm ●$/);
});

test('nozzles of this printer come first, those of other printers behind „Andere Drucker“', () => {
  const list = [nozzle(1, { status: 'installed', printer_id: 2, tool_slot: 0 }), nozzle(2, { printer_id: 2 }), nozzle(3, { printer_id: 1 }),
    nozzle(4, {}), nozzle(5, { name: 'P1S Stahl' }), nozzle(6, { name: 'H2D Stahl' }), nozzle(7, { status: 'installed', printer_id: 1, tool_slot: 1 })];
  const html = page().pfHotendChipsHtml(list, 1, [], 'data-hid');
  const [first, fold] = html.split('<details');
  /** The numbers on the buttons of a part. @type {(part: string) => number[]} */
  const ids = (part) => [...part.matchAll(/data-hid="(\d+)"/g)].map((m) => Number(m[1])).sort();
  assert.deepEqual(ids(first), [3, 4, 6, 7]);
  assert.deepEqual(ids(fold), [1, 2, 5]);
  assert.match(fold, /Andere Drucker \(3\)/);
  assert.ok(!page().pfHotendChipsHtml(list, null, [], 'data-hid').includes('<details'), 'no printer known: one list');
  assert.match(page().pfHotendChipsHtml(list, 1, [2], 'data-hid'), /<details class="hotend-others" open>/, 'a chosen one is not hidden');
});

test('the head of a group in the nozzle list names the side on a printer with two nozzles', () => {
  const ctx = page();
  vm.runInContext(cut(source('nozzles.js'), 'function nozzlesBuiltText'), ctx);
  /** An installed nozzle. @param {number} id @param {object} rec */
  const built = (id, rec) => nozzle(id, { status: 'installed', ...rec });
  assert.equal(ctx.nozzlesBuiltText([built(1, { printer_id: 1, tool_slot: 1 })]), '1 verbaut: H2D rechts');
  assert.equal(ctx.nozzlesBuiltText([built(1, { printer_id: 1, tool_slot: 0 }), built(2, { printer_id: 1 }), built(3, { printer_id: 2, tool_slot: 0 })]),
    '3 verbaut: H2D links, H2D Seite fehlt, Werkbank');
});

test('the empty record of an old installation is not a second printer of the nozzle list', () => {
  const ctx = page();
  ctx.state.printers = [...PRINTERS.slice(0, 1), { id: 9, name: 'Drucker', empty: true }];
  vm.runInContext([source('stock-basics.js').match(/^const printersReal = .*$/m)[0], source('nozzles.js').match(/^const nozzlesSeveralPrinters = .*$/m)[0]]
    .join('\n').replace(/^const /gm, 'var '), ctx);
  assert.equal(ctx.nozzlesSeveralPrinters(), false);
  assert.equal(ctx.nozzlesPrinterOf({ printer_id: null }).name, 'H2D');
});
