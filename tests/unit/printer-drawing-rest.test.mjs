// The drawing on the printer page fills the slots with the remainder of the app, like the AMS page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';

const printer = source('printer.js'), graphic = source('ams-graphic.js'), stock = source('stock.js');
const context = vm.createContext({ DEFAULT_SPOOL_G: 1000, LV_REMAIN_DIFF_MIN_G: 50, LV_REMAIN_DIFF_SHARE: 0.1, fmtNum: String,
  printerKTxtOf: () => '', lvNightOn: () => false, lvDiffKept: () => false });
const issues = /^function lvCollectTrayIssues[\s\S]*?^}/m.exec(graphic)[0]; // cut() would stop at the destructured parameter
vm.runInContext([cut(stock, 'function stockRemainingInfo'), /^const lvPrinterRest = .*$/m.exec(graphic)[0], cut(printer, 'function printerTrayPct'),
  cut(graphic, 'function lvFillTexts'), issues].join('\n'), context);

/** Fill level of slot 2 whose AMS estimate is 80 percent. @param {object|undefined} spool spool of the app in that slot @returns {number|null} */
const fill = (spool) => context.printerTrayPct({ ht: false, appU: { slot_list: [{ slot: 2, spool }] } }, { slot: 2, remain: 80 });

test('the remainder of the app wins, the estimate of the AMS only where the app has none', () => {
  assert.equal(fill({ status: 'opened', remaining_g: 250, weight_g: 1000 }), 25);
  assert.equal(fill({ status: 'opened', remaining_g: null, weight_g: 1000 }), 80);
  assert.equal(fill(undefined), 80);
});

test('a new spool counts as full everywhere; the AMS estimate is only offered, not shown as the fill level', () => {
  const fresh = { id: 7, status: 'new', remaining_g: null, weight_g: 1000 };
  assert.equal(fill(fresh), 100);
  const texts = context.lvFillTexts({ remain: 80 }, fresh, context.stockRemainingInfo(fresh));
  assert.deepEqual([texts.pTxt, texts.gTxt], ['100 %', '1000 g']);
  const gfx = { remainDiffs: [], rfidNew: [], amsPush: [] };
  context.lvCollectTrayIssues({ amsSetOn: false }, gfx, { b: {}, t: { slot: 1, remain: 80, rfid: 'x' }, title: 'AMS A' }, fresh, context.stockRemainingInfo(fresh));
  assert.deepEqual(gfx.remainDiffs.map((d) => [d.appG, d.prG]), [[1000, 800]]);
});
