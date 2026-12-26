// The running stocktaking (public/stocktaking.js) in node:vm: the storage location is renamed or deleted meanwhile, and spools that
// are brought here count as found, so no second one is booked for the same carton.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts, lockSource } from './browser-source.mjs';
import vm from 'node:vm';

const SORT = { manufacturer: 'M', material: 'PLA', color: 'Rot' };

/** Names of the page that only need to exist. */
const PAGE_STUBS = {
  /** Stand-ins for what the page offers. */
  locationsSet: () => { }, routerSetTopinfo: () => { }, routerSetTitle: () => { }, loadSuggest: async () => { }, store: { set: () => { }, get: () => null },
  /** Stand-ins for what the page offers. */
  fail: (e) => { throw e; }, confirm: () => true, location: {}, today: () => '2026-12-25',
  stockSpoolTitle: (s) => `Rolle ${s.id}`, scanSortName: (s) => s.color, scanAskSortForCode: async () => null,
  /** Stand-ins for what the page offers. */
  formModal: { close() { } }, esc: String, dot: () => '', termsName: () => 'AMS', plural: (_n, a) => a, PRESSABLE: '', fmtDate: String,
  /** Nobody else changed the spool (two devices: one-tap-two-devices-edge-test.mjs). */
  formChangesTap: async (seen) => seen,
  /** Stand-ins for what the page offers. */
  viewerOnly: () => false, locTree: () => [], locPath: String, loadSuggest: async () => { },
  undoChange: () => { }, DEFAULT_SPOOL_G: 1000,
};
/**
 * The page with a small stock behind api().
 * @param {{ spools: any[], locations: any[] }} server what the server holds
 */
function page(server) {
  const log = /** @type {any[][]} */ ([]), made = new Map();
  /** A stand-in element per selector that remembers its listeners. @param {string} sel */
  const element = (sel) => made.get(sel) || made.set(sel, { sel, on: {}, value: '', innerHTML: '', dataset: {},
    /** Stand-ins for what the page offers. */
    addEventListener(type, f) { this.on[type] = f; }, focus() { } }).get(sel);
  const takes = [{ ...element('take'), dataset: { take: '2' } }];
  const ctx = loadScripts(['stocktaking.js'], {
    PAGES_NO_BREAK_SPACE: ' ', window: {}, feat: () => true, state: { locations: server.locations }, view: element('view'),
    $: element, $$: (sel) => (sel === '#ix-list [data-take]' ? takes : []), inputValue: () => '', amsMatchesSearch: () => true,
    /** Stand-in for the server API. */
    api: async (method, p, body) => {
      log.push([method, p, body]);
      if (method === 'PUT') Object.assign(server.spools.find((s) => `spools/${s.id}` === p), body);
      return p === 'locations' ? server.locations : p === 'spools' ? server.spools.map((s) => ({ ...s })) : {};
    },
    ...PAGE_STUBS, toast: (m) => log.push(['said', m]), actionToast: (m) => log.push(['said', m]), undoChange: (m) => log.push(['said', m]),
    /** Note the opened window. */
    formOpenModal: (o) => log.push(['window', o.title, o.body]),
  });
  otherFiles(ctx);
  return { ctx, log, element, takes };
}
/** What the page takes from other files and needs its context. @param {any} ctx */
function otherFiles(ctx) {
  vm.runInContext(lockSource(), ctx);
  /** A write that "Rückgängig" can take back (public/basics.js): the same request, and what it changed. */
  ctx.undoable = async (method, p, body) => { await ctx.api(method, p, body); return { undo: [{ path: p }] }; };
  /** Stand-ins for what the page offers. */
  ctx.invDraw = async () => { };
}
/** Working state like renderStocktaking builds it. @param {any} inv @param {any[]} spools */
const work = (inv, spools) => ({ inv, byId: new Map(spools.map((s) => [s.id, { ...s }])), save() { }, isNone: () => false, atLoc: (s) => s.location === inv.loc });
/** A spool of the test variety. */
const spool = (id, location, more = {}) => ({ id, location, status: 'opened', ...SORT, ...more });

test('Lagerort umbenannt: die Inventur folgt ihm und speichert die richtigen Zahlen', async () => {
  const spools = [spool(1, 'Kellerraum')];
  const { ctx, log } = page({ spools, locations: [{ id: 7, name: 'Kellerraum' }] });
  const inv = { loc: 'Keller', loc_id: 7, expected: [1], found: [1] };
  const w = work(inv, spools);
  await ctx.invFinish(w, [spool(1, 'Keller')], [], []);
  const saved = log.find((l) => l[0] === 'POST' && l[1] === 'stocktaking')[2];
  assert.equal(inv.loc, 'Kellerraum');
  assert.deepEqual([saved.location, saved.expected, saved.found], ['Kellerraum', 1, 1]);
});

test('Lagerort gelöscht: nichts wird abgeglichen, die Seite sagt, was los ist', async () => {
  const { ctx, log, element } = page({ spools: [], locations: [] });
  const w = work({ loc: 'Keller', loc_id: 7, expected: [1], found: [] }, []);
  await ctx.invReconcile(w, [], []);
  assert.match(element('view').innerHTML, /„Keller“ gibt es nicht mehr/);
  assert.doesNotMatch(element('view').innerHTML, /Alles gefunden/);
  await ctx.invFinish(w, [], [], []);
  assert.equal(log.filter((l) => l[0] === 'POST').length, 0);
});

test('Liegt hier laut App nichts mehr, steht da nicht „Alles gefunden“', async () => {
  const spools = [spool(1, 'Regal B')];
  const { ctx, element } = page({ spools, locations: [{ id: 7, name: 'Keller' }] });
  await ctx.invReconcile(work({ loc: 'Keller', loc_id: 7, expected: [1], found: [] }, spools), [], []);
  assert.doesNotMatch(element('view').innerHTML, /Alles gefunden/);
  assert.match(element('view').innerHTML, /keine Rolle mehr/);
});

test('„+ Weitere Rolle hier gefunden“ zählt die Rolle mit: ihr Karton bietet kein Nachbuchen an', async () => {
  const spools = [spool(2, 'Regal B')];
  const { ctx, log, takes } = page({ spools, locations: [{ id: 7, name: 'Keller' }] });
  const inv = { loc: 'Keller', loc_id: 7, expected: [], found: [] };
  const w = work(inv, spools);
  ctx.invPickExtra(w);
  takes[0].on.click();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual([inv.expected, inv.found], [[2], [2]]);
  w.byId.set(2, { ...spools[0] });
  await ctx.invMarkSort(w, SORT, '400');
  const window = log.find((l) => l[0] === 'window' && l[1] === 'Rot');
  assert.match(window[2], /schon abgehakt/);
  assert.doesNotMatch(window[2], /keine Rolle dieser Sorte/);
});

test('Eine zusätzlich hier liegende Rolle zählt als „hier“, per Karton und per Deckel', async () => {
  const spools = [spool(3, 'Keller', { cap_no: 4 })];
  const { ctx, log } = page({ spools, locations: [{ id: 7, name: 'Keller' }] });
  const inv = { loc: 'Keller', loc_id: 7, expected: [], found: [] };
  const w = work(inv, spools);
  await ctx.invMarkSort(w, SORT, '400');
  assert.match(log.find((l) => l[0] === 'window')[2], /schon abgehakt/);
  await ctx.invMarkSpool(w, w.byId.get(3));
  assert.match(log.filter((l) => l[0] === 'said').pop()[1], /schon als zusätzlich gezählt/);
  assert.equal(log.filter((l) => l[0] === 'PUT').length, 0);
});

// ---- every write of the stocktaking looks at the location first
/** A running stocktaking of „Keller“ whose location is then renamed or deleted on another device. */
function running(spools, loc = 'Keller', more = []) {
  const server = { spools, locations: [{ id: 7, name: loc }, ...more] };
  const p = page(server);
  /** What was written to the server. */
  /** What went to the server. */
  const writes = () => p.log.filter((l) => l[0] === 'PUT' || l[0] === 'POST');
  return { ...p, server, writes, w: work({ loc: 'Keller', loc_id: 7, expected: spools.map((s) => s.id), found: [] }, spools) };
}

test('„Hierher umbuchen“ nach dem Umbenennen: die Rolle bekommt den neuen Namen', async () => {
  const t = running([spool(1, 'Regal B')], 'Kellerraum');
  await t.ctx.invMoveHere(t.w, t.w.byId.get(1));
  assert.deepEqual(t.writes().map((l) => l[2].location), ['Kellerraum']);
});

test('„Hierher umbuchen“ nach dem Löschen: nichts wird geschrieben, die Seite sagt es', async () => {
  const t = running([spool(1, 'Regal B')]);
  t.server.locations.length = 0;
  assert.equal(await t.ctx.invMoveHere(t.w, t.w.byId.get(1)), false);
  assert.equal(t.writes().length, 0);
  assert.match(t.element('view').innerHTML, /„Keller“ gibt es nicht mehr/);
});

test('„+ Neu nachbuchen“: Ort beim Öffnen und beim Speichern unter dem Namen von jetzt, gelöscht = nichts', async () => {
  const t = running([], 'Kellerraum');
  let opened;
  /** Keeps the window the page would open. */
  t.ctx.formEditRecord = (_table, rec, _after, ready) => { opened = { rec, ready }; };
  await t.ctx.invBookNew(t.w, {}, () => { });
  assert.equal(opened.rec.location, 'Kellerraum');
  t.server.locations[0] = { id: 7, name: 'Souterrain' };
  const data = { location: 'Kellerraum' };
  assert.equal(await opened.ready(data), true);
  assert.equal(data.location, 'Souterrain');
  t.server.locations.length = 0;
  assert.equal(await opened.ready({ location: 'Souterrain' }), false);
});

test('Abschluss: ein umbenanntes Ziel bekommt den neuen Namen, ein gelöschtes wird nicht geschrieben', async () => {
  const spools = [spool(1, 'Keller'), spool(2, 'Keller')];
  const t = running(spools, 'Keller', [{ id: 8, name: 'Regal A' }, { id: 9, name: 'Weg' }]);
  const rows = [{ dataset: { miss: '1' }, value: 'loc:Regal A' }, { dataset: { miss: '2' }, value: 'loc:Weg' }];
  t.ctx.$$ = (sel) => (sel === '[data-miss]' ? rows : []);
  t.w.places = new Map([['Regal A', 8], ['Weg', 9]]);
  t.server.locations.splice(1, 2, { id: 8, name: 'Regal Z' });
  await t.ctx.invFinish(t.w, spools, [], spools);
  assert.deepEqual(t.writes().filter((l) => l[0] === 'PUT').map((l) => [l[1], l[2].location]), [['spools/1', 'Regal Z']]);
});

test('„Doch da“: umbenannter Ort unter dem neuen Namen, gelöschter wird nicht geschrieben', async () => {
  const t = running([], 'Keller', []);
  t.server.locations[0] = { id: 7, name: 'Kellerraum' };
  await t.ctx.invBringBack(3, 'Keller', new Map([['Keller', 7]]));
  t.server.locations.length = 0;
  await t.ctx.invBringBack(4, 'Keller', new Map([['Keller', 7]]));
  assert.deepEqual(t.writes().map((l) => [l[2].id, l[2].location]), [[3, 'Kellerraum']]);
});
