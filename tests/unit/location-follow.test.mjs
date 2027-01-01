// Names of storage locations that only this device keeps (goods receipt draft, stock filter, queued bookings) follow a rename made
// meanwhile (public/stock-basics.js and the three places that use it), in node:vm.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadScripts, source, cut } from './browser-source.mjs';

/** The helpers of the page with a server whose locations can be renamed. @param {{ id: number, name: string }[]} server */
function page(server) {
  const state = { locations: server.map((l) => ({ ...l })), accessoryLocations: [] };
  const ctx = loadScripts([], { state,
    /** The server's list, loaded again. */
    api: async () => server, locationsSet: (items) => { state.locations = items.map((l) => ({ ...l })); } });
  const text = source('stock-basics.js');
  vm.runInContext([cut(text, 'function locRemember'), cut(text, 'function locFollow'), cut(text, 'async function locCatchUp')].join('\n'), ctx);
  return ctx;
}

test('Wareneingang-Entwurf: nach dem Umbenennen trägt jede Zeile den neuen Namen, ein gelöschter Ort behält seinen', async () => {
  const server = [{ id: 1, name: 'Box Alt' }, { id: 2, name: 'Weg' }];
  const ctx = page(server);
  const lines = [{ location: 'Box Alt' }, { location: 'Weg', stock: [{ location: 'Box Alt' }] }];
  const known = ctx.locRemember(lines);
  server.splice(0, 2, { id: 1, name: 'Box Neu' });
  await ctx.locCatchUp(lines, known);
  assert.deepEqual([lines[0].location, lines[1].location, lines[1].stock[0].location], ['Box Neu', 'Weg', 'Box Neu']);
});

test('Ein neuer Ort mit dem alten Namen übernimmt nicht, was den umbenannten meinte', async () => {
  const server = [{ id: 1, name: 'Box Alt' }];
  const ctx = page(server);
  const line = { location: 'Box Alt' }, known = ctx.locRemember(line);
  server.splice(0, 1, { id: 1, name: 'Box Neu' }, { id: 3, name: 'Box Alt' });
  await ctx.locCatchUp(line, known);
  assert.equal(line.location, 'Box Neu');
});

test('Entwurf speichern merkt sich die Nummern, Lagerfilter und vorgemerkte Buchung folgen', async () => {
  const server = [{ id: 1, name: 'Box Alt' }];
  const ctx = page(server);
  const stored = {};
  /** What the page stores on the device. */
  Object.assign(ctx, { goodsReceiptDraft: { items: [{ location: 'Box Alt' }] }, stockUi: { locs: ['Box Alt'] }, store: { set: (k, v) => { stored[k] = v; } } });
  const receipt = source('goods-receipt.js'), stock = source('stock.js'), offline = source('offline.js');
  vm.runInContext([cut(receipt, 'const goodsReceiptSaveDraft'), cut(stock, 'async function stockFilterFollow')].join('\n'), ctx);
  vm.runInContext('goodsReceiptSaveDraft(); stockUi.places = locRemember(stockUi.locs.map((location) => ({ location })));', ctx);
  assert.equal(stored.receiptDraft.places['Box Alt'], 1);
  server[0].name = 'Box Neu';
  await ctx.stockFilterFollow();
  assert.equal(ctx.stockUi.locs.join(), 'Box Neu');
  const sent = [];
  Object.assign(ctx, { apiBookOnce: async (...a) => sent.push(a) });
  vm.runInContext(cut(offline, 'async function offlineOutboxSendOne'), ctx);
  await ctx.offlineOutboxSendOne({ method: 'PUT', url: 'spools/1', body: { location: 'Box Alt' }, places: { 'Box Alt': 1 }, label: 'x', at: '' });
  assert.equal(sent[0][2].location, 'Box Neu');
});
