// The drawing on the printer page fills the slots with the remainder of the app, like the AMS page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';

const printer = source('printer.js'), graphic = source('ams-graphic.js'), stock = source('stock.js');
const context = vm.createContext({ DEFAULT_SPOOL_G: 1000 });
vm.runInContext(`${cut(stock, 'function stockRemainingInfo')}${/^const lvPrinterRest = .*$/m.exec(graphic)[0]}\n${cut(printer, 'function printerTrayPct')}`, context);

/** Fill level of slot 2 whose AMS estimate is 80 percent. @param {object|undefined} spool spool of the app in that slot @returns {number|null} */
const fill = (spool) => context.printerTrayPct({ ht: false, appU: { slot_list: [{ slot: 2, spool }] } }, { slot: 2, remain: 80 });

test('the remainder of the app wins, the estimate of the AMS only where the app has none', () => {
  assert.equal(fill({ status: 'opened', remaining_g: 250, weight_g: 1000 }), 25);
  assert.equal(fill({ status: 'opened', remaining_g: null, weight_g: 1000 }), 80);
  assert.equal(fill(undefined), 80);
});
