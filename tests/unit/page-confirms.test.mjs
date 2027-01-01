// The pages: what a button sends to the server, and that "no" at a question sends nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { cut, source } from './browser-source.mjs';

/** A failed call fails the test. @param {Error} error */
function rethrow(error) { throw error; }
/** A page stand-in: every question is answered with `answer`, every call to the server is kept. @param {boolean} answer @param {object} [more] */
function page(answer, more = {}) {
  const calls = [];
  /** Keep the call. @param {string} method @param {string} route @param {any} [body] */
  const api = async (method, route, body) => { calls.push([method, route, body]); return more.answers?.[route] ?? {}; };
  /** Nothing to draw here. */
  const nothing = () => undefined;
  const ctx = vm.createContext({ api, spoolPickWire: Boolean,
    lockedClick: (/** @type {Function} */ action) => action, confirm: () => answer, toast: nothing, fail: rethrow, alert: nothing, plural: (n, one, many) => (n === 1 ? one : many),
    stockSpoolTitle: () => 'Rolle', today: () => '2026-12-24', undoChange: nothing, undoable: api, stockRefresh: nothing, undoToast: nothing, printsRender: nothing,
    purchaseAfterShopGroupDeleted: nothing, spoolStill: async (s) => s, spoolDone: nothing, ...more });
  return { ctx, calls };
}
/** Load one function of a page. @param {any} ctx @param {string} file @param {string} start */
const load = (ctx, file, start) => vm.runInContext(cut(source(file), start), ctx);
/** The calls that change something. @param {any[]} calls */
const sent = (calls) => JSON.parse(JSON.stringify(calls.filter(([method]) => method !== 'GET')));
/** Let pending promises run. @returns {Promise<void>} */
const settle = () => new Promise((resolve) => setImmediate(resolve));
/** A button that keeps its click handler. @param {object} [dataset] */
function button(dataset = {}) {
  const b = { dataset, disabled: false, click: /** @type {any} */ (null) };
  /** Keep the handler. @param {string} type @param {Function} handler */
  b.addEventListener = (type, handler) => { b.click = handler; };
  return b;
}

for (const yes of [true, false]) {
  const word = yes ? 'yes' : 'no';
  test(`dried today, ${word}`, async () => {
    const { ctx, calls } = page(yes);
    load(ctx, 'spool-actions.js', 'async function spoolMarkDried');
    await ctx.spoolMarkDried({ id: 3 });
    assert.deepEqual(sent(calls), yes ? [['PUT', 'spools/3', { dried_at: '2026-12-24' }]] : []);
  });
  test(`empty shopping project, ${word}`, async () => {
    const { ctx, calls } = page(yes);
    load(ctx, 'shopping-list.js', 'async function shoppingListDeleteShopGroup');
    await ctx.shoppingListDeleteShopGroup({ id: 4, name: 'Leer' }, []);
    assert.deepEqual(sent(calls), yes ? [['DELETE', 'shop_groups/4', null]] : []);
  });
  test(`emergency off, ${word}`, async () => {
    const stop = button();
    const { ctx, calls } = page(yes, { $: (id) => (id === '#b-emergency-stop' ? stop : null), buttonEl: () => stop, jumpLinkHtml: () => '',
      answers: { 'safety/emergency-stop': { off: 1, failed: [] } } });
    load(ctx, 'ams.js', 'function amsWireEmergencyOff');
    ctx.amsWireEmergencyOff();
    await stop.click();
    assert.deepEqual(sent(calls).map(([method, route]) => [method, route]), yes ? [['POST', 'safety/emergency-stop']] : []);
  });
  test(`emergency off while the first request hangs, ${word}`, async () => {
    const stop = button(), routes = [];
    /** Keep the call and never answer it. @param {string} method @param {string} route */
    const api = (method, route) => { if (method === 'POST') routes.push(route); return method === 'POST' ? new Promise(() => {}) : Promise.resolve({ printer_outlets: 1 }); };
    const { ctx } = page(yes, { api, $: (id) => (id === '#b-emergency-stop' ? stop : null), buttonEl: () => stop, jumpLinkHtml: () => '' });
    // the real lock of basics.js, so that a lock on this button would swallow the second press
    const lock = /^const lockedClick = .*$/m.exec(source('basics.js'))?.[0];
    const busy = /^function focusReturn[^]*?^async function withBusy[^]*?^\}/m.exec(source('basics.js'))?.[0];
    ctx.lockedClick = vm.runInContext(`(() => { ${busy}\n${lock}\nreturn lockedClick; })()`, ctx);
    load(ctx, 'ams.js', 'function amsWireEmergencyOff');
    ctx.amsWireEmergencyOff();
    await settle(); // the status request has enabled the button
    for (let press = 0; press < 2; press++) {
      if (!stop.disabled) stop.click({ currentTarget: stop });
      await settle();
    }
    assert.equal(routes.length, yes ? 2 : 0);
  });
  test(`printer control, ${word}`, async () => {
    const pause = button({ ctrl: 'pause' });
    const { ctx, calls } = page(yes, { $$: () => [pause], view: null, PRINTER_CTRL: { pause: '⏸ Pause' }, PRINTER_CTRL_CONFIRM: { pause: 'Pause?' },
      PRINTER_CTRL_REFRESH_MS: 0, setTimeout: () => 0 });
    load(ctx, 'printer.js', 'function printerWireControlBar');
    ctx.printerWireControlBar(2, () => {});
    pause.click();
    await settle();
    assert.deepEqual(sent(calls), yes ? [['POST', 'printer/control', { id: 2, action: 'pause', confirm: true }]] : []);
  });
  test(`delete a print with the filament back, ${word}`, async () => {
    let dialog = null;
    /** Keep the options of the dialog. @param {any} options */
    const formOpenModal = (options) => { dialog = options; };
    const rest = Object.fromEntries(['printsPrintDetailLoadEvents',
      'pfWishWire', 'projectPickWire', 'printGramsWireBox', 'printGramsWireOut',
      'printsPrintDetailWireReason', 'printsPrintDetailWireHotends', 'selectionField', '$'].map((name) => [name, () => null]));
    const { ctx, calls } = page(yes, { ...rest, printsPrintDetailData: async () => ({}), printsPrintDetailHtml: () => '', formOpenModal,
      inputEl: () => ({ checked: true }), $$: () => [], prodaMount: settle, prodaDeleteHint: String });
    load(ctx, 'prints.js', 'async function printsPrintDetail(');
    await ctx.printsPrintDetail({ id: 9, name: 'Teil' }, [], []);
    await dialog.onDelete();
    assert.deepEqual(sent(calls).map(([method, route]) => [method, route]), yes ? [['DELETE', 'prints/9?restore=1']] : []);
  });
  test(`move a lid to another spool, ${word}`, async () => {
    const { ctx, calls } = page(yes, { answers: { 'caps/5': { printed: true, spool: { id: 1 }, heat: true } }, location: { hash: '#ams' } });
    load(ctx, 'spool-actions.js', 'async function spoolAssignCapTo');
    await ctx.spoolAssignCapTo(5, { id: 2 });
    assert.deepEqual(sent(calls), yes ? [['POST', 'caps/5/assign', { spool_id: 2 }]] : []);
  });
}
