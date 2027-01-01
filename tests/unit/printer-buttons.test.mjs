// Buttons to switch between printers (AMS and printer page): an aborted print and an open message are marked by colour and by words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { cut, source } from './browser-source.mjs';

/** A code the person hid at printer 1 */
const HIDDEN = '0300_0100_0002_0001';
/** The builder of the buttons. */
function page() {
  const ctx = vm.createContext({ PRINTER_PRINT_BUSY_STATES: ['RUNNING', 'PAUSE', 'PREPARE'], esc: String, iconHtml: () => '', fmtPct: (n) => `${n} %`,
    printerHmsVisible: (l, list) => list.filter((h) => !(l.printer.id === 1 && h.code === HIDDEN)) });
  const text = source('ams.js');
  vm.runInContext([/^const AMS_PR_STATE = .*$/m, /^const AMS_PR_GRID_FROM = .*$/m].map((line) => text.match(line)[0].replace('const', 'var')).join('\n'), ctx);
  vm.runInContext(['function amsPrinterState', 'function amsPrinterChipHtml', 'function amsPrinterPickHtml'].map((start) => cut(text, start)).join('\n'), ctx);
  const page = source('printer.js');
  vm.runInContext(source('printer-help.js').match(/^const printerLinkWord = .*$/m)[0].replace('const', 'var'), ctx);
  vm.runInContext(page.match(/^const PRINTER_HMS_INFO = .*$/m)[0] + '\n' + cut(page, 'function printerWarns'), ctx);
  return /** @type {any} */ (ctx);
}
/** A printer of printer/list. @param {number} id @param {object} rec */
const printer = (id, rec) => ({ id, name: `P${id}`, configured: true, connected: true, state: 'IDLE', ...rec });
/** The button of one printer among two. @param {object} rec */
const button = (rec) => page().amsPrinterPickHtml([printer(1, rec), printer(2, {})], 2).split('</button>')[0];

test('an aborted print is red and says so, an open message is orange and says so, a calm printer is neither', () => {
  assert.match(button({ state: 'FAILED' }), /pr-bad.*pr-state bad.*bad-txt">abgebrochen</s);
  assert.match(button({ messages: ['0701_2300_0003_0001'] }), /pr-warn.*pr-state warn.*warn-txt">bereit · Meldung</s);
  assert.match(button({ state: 'PAUSE', percent: 30, error: '0700_8011' }), /pr-state warn.*Pause 30 % · Meldung</s);
  assert.doesNotMatch(button({}), /pr-bad|pr-warn|bad-txt|warn-txt/);
  assert.doesNotMatch(button({ messages: [HIDDEN] }), /Meldung|pr-warn/, 'a hidden message no longer warns');
  assert.doesNotMatch(button({ state: 'PAUSE', error: HIDDEN }), /Meldung|pr-warn/, 'nor does a hidden print error');
  assert.doesNotMatch(button({ messages: ['0500_0300_0004_0001'] }), /Meldung|pr-warn/, 'information only');
  // an old state of a printer that is gone is not reported
  assert.match(button({ connected: false, state: 'FAILED' }), /pr-state off.*>nicht verbunden</s);
});

test('from five printers on the buttons form a grid on a phone', () => {
  /** The bar of n printers. @param {number} n */
  const list = (n) => page().amsPrinterPickHtml(Array.from({ length: n }, (_, i) => printer(i + 1, {})), 1);
  assert.doesNotMatch(list(4), /pr-grid/);
  assert.match(list(5), /chips pr-pick pr-grid/);
});
