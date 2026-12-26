// What putting a spool into a slot does with a lent or sealed spool, and how the page asks before (server, chip match, page).
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { source, cut } from './browser-source.mjs';
import { createRfidSpools } from '../../layerholm/lib/inventory/rfid-spools.js';
import { startServer, client, setFeatures } from '../helpers.mjs';

/** Does nothing. */
/** Stands in for parts of the page that do not matter here. */
function noop() {}
const SPOOL = { manufacturer: 'A', material: 'PLA', color: 'Rot', color_hex: '#FF0000', weight_g: 1000, price: 20 };

test('a lent spool goes into a slot only after "it is back", a sealed one is unpacked by it', async () => {
  const S = await startServer();
  try {
    const call = client(S.H, { strictMode: true });
    await call('POST', 'auth/setup', { name: 'chef', password: 'slot-arrival-1' });
    await setFeatures(call, { lent: true, sealed: true });
    const unit = await call('POST', 'ams_units', { name: 'AMS 1', type: 'AMS', slots: 4 });
    const spool = await call('POST', 'spools', { ...SPOOL, sealed: true });
    await call('PUT', `spools/${spool.id}`, { lent_to: 'Kim', lent_at: '2026-12-20' });
    const body = { unit_id: unit.id, slot: 1, spool_id: spool.id };
    const asked = await call.plain('POST', 'ams/load', body);
    assert.deepEqual([asked.status, asked.body.lent, asked.body.error], [409, true, 'Laut App an Kim verliehen. Ist sie zurück?']);
    assert.equal((await call('GET', `spools/${spool.id}`)).ams_unit_id, null, 'nothing moved');
    const done = await call('POST', 'ams/load', { ...body, lent_back: true });
    assert.equal(done.lent_back, 'Kim');
    const now = await call('GET', `spools/${spool.id}`);
    assert.deepEqual([now.ams_slot, now.lent_to, now.lent_at, now.sealed], [1, null, null, 0]);
    assert.ok(now.unpacked_at, 'unpacked today');
  } finally { await S.stop(); }
});

/** The chip match with a lent spool: what it asks of the slot and what it changes itself. @param {number|null} unitId where the app has the spool */
function chipMatch(unitId) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE spools (id INTEGER, status TEXT, rfid TEXT, ams_unit_id INTEGER, ams_slot INTEGER, lent_to TEXT, lent_at TEXT, lent_until TEXT)');
  db.prepare("INSERT INTO spools VALUES (1, 'new', 'CHIP', ?, ?, 'Kim', NULL, NULL)").run(unitId, unitId && 1);
  db.exec('CREATE TABLE ams_units (id INTEGER, name TEXT, slots INTEGER); CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT)');
  const loads = [];
  /** Records how the chip match asks for the slot. */
  const loadSlot = (b, opts) => { loads.push(opts); return { ok: true, lent_back: 'Kim' }; };
  /** One external holder at the printer. */
  const unitsOf = () => [{ id: 7, name: 'extern', type: 'extern', slots: 1 }];
  /** Every function is on, no setting set. */
  const shared = { printerState: () => ({ lastRfid: 0 }), featOn: () => true };
  const rfid = createRfidSpools({ db, unitsOf, loadSlot, mainPrinterId: () => 1, spoolLabel: () => '#1', notify: noop, amsHandHalt: new Map(), getSettings: () => ({}) }, shared);
  rfid.rfidSync({ ams: [], ext: [{ rfid: 'CHIP' }] }, 1, true);
  return { loads, lent: db.prepare('SELECT lent_to FROM spools').get().lent_to };
}

test('the chip at the printer is proof: it ends the loan; a spool that never left its slot stays lent', () => {
  assert.deepEqual(chipMatch(null).loads, [{ chip: true }]);
  assert.deepEqual(chipMatch(7), { loads: [], lent: 'Kim' });
});

/** amsLoadSpool and amsAskPrinted of public/ams.js; the window is answered by `answer`, the question by `yes`. */
async function pageLoad({ answer, yes, lent }) {
  const sent = [];
  let submit, closed;
  const ctx = vm.createContext({
    /** Server double. */
    api: async (method, url, body) => {
      if (method === 'GET') return [{ id: 1, slot_list: [{ slot: 1, fed_spool: 9 }] }];
      sent.push(body);
      if (lent && !body.lent_back) throw Object.assign(new Error('Laut App an Kim verliehen. Ist sie zurück?'), { lent: true });
      return { ok: true };
    },
    /** The question. */
    confirm: () => yes,
    /** The window. */
    formOpenModal: (o) => { submit = o.onSubmit; assert.equal(o.cancelLabel, 'Abbrechen'); },
    /** Its close. */
    formAfterClose: (then) => { closed = then; setTimeout(() => { if (answer === 'submit') submit(); closed(); }); },
    /** No page elements here. */
    $: () => ({ addEventListener: noop }), formModal: { close: noop },
  });
  const src = source('ams.js');
  const parts = ['async function amsLoadSpool', 'function amsPostAsking', 'async function amsAskPrinted'].map((name) => cut(src, name));
  vm.runInContext(`${parts.join('\n')}\nglobalThis.load = amsLoadSpool;`, ctx);
  return { result: await ctx.load({ id: 1 }, 1, { id: 2 }, null, null), sent };
}

test('"Rolle gewechselt?" closed without an answer sends nothing', async () => {
  const cancelled = await pageLoad({ answer: 'close' });
  assert.deepEqual([cancelled.result, cancelled.sent.length], [null, 0]);
  const swapped = await pageLoad({ answer: 'submit' });
  assert.deepEqual([swapped.sent.length, swapped.sent[0].printed], [1, undefined]);
});

test('lent spool on the page: "no" leaves it, "yes" sends it again as back', async () => {
  const no = await pageLoad({ answer: 'submit', yes: false, lent: true });
  assert.deepEqual([no.result, no.sent.length], [null, 1]);
  const yes = await pageLoad({ answer: 'submit', yes: true, lent: true });
  assert.deepEqual([yes.sent.length, yes.sent[1].lent_back], [2, true]);
});

/** A server with two units and undo switched on. @param {(call: any, ids: number[]) => Promise<void>} run */
async function withUnits(run) {
  const S = await startServer();
  try {
    const call = client(S.H, { strictMode: true });
    await call('POST', 'auth/setup', { name: 'chef', password: 'slot-arrival-2' });
    await setFeatures(call, { undo: true, sealed: true });
    const ids = [];
    for (const name of ['AMS 1', 'AMS 2']) ids.push((await call('POST', 'ams_units', { name, type: 'AMS', slots: 4 })).id);
    await run(call, ids);
  } finally { await S.stop(); }
}

test('"Rückgängig" after loading a sealed spool takes it out, seals it and puts the old one back', () => withUnits(async (call, [first]) => {
  const old = await call('POST', 'spools', SPOOL), sealed = await call('POST', 'spools', { ...SPOOL, sealed: true, location: 'Regal' });
  await call('POST', 'ams/load', { unit_id: first, slot: 2, spool_id: old.id });
  const before = await call('GET', `spools/${old.id}`);
  const done = await call('POST', 'ams/load', { unit_id: first, slot: 2, spool_id: sealed.id, old_action: 'stock', old_location: 'x', _undo: true });
  assert.deepEqual(await call('POST', 'spools/undo', { items: done.undo }), { restored: 2, kept: [] });
  const [a, b] = [await call('GET', `spools/${sealed.id}`), await call('GET', `spools/${old.id}`)];
  assert.deepEqual([a.ams_slot, a.sealed, a.location, a.status], [null, 1, 'Regal', 'new']);
  assert.deepEqual([b.ams_slot, b.ams_unit_id, b.status, b.location], [2, first, before.status, before.location]);
}));

test('"Rückgängig" after "Umlegen": the moved spool goes back to its slot, the replaced one into this one', () => withUnits(async (call, [first, second]) => {
  const here = await call('POST', 'spools', SPOOL), twin = await call('POST', 'spools', SPOOL);
  await call('POST', 'ams/load', { unit_id: first, slot: 2, spool_id: here.id });
  await call('POST', 'ams/load', { unit_id: second, slot: 4, spool_id: twin.id });
  const done = await call('POST', 'ams/load', { unit_id: first, slot: 2, spool_id: twin.id, old_action: 'stock', _undo: true });
  assert.deepEqual(await call('POST', 'spools/undo', { items: done.undo }), { restored: 2, kept: [] });
  const [a, b] = [await call('GET', `spools/${here.id}`), await call('GET', `spools/${twin.id}`)];
  assert.deepEqual([[a.ams_unit_id, a.ams_slot], [b.ams_unit_id, b.ams_slot]], [[first, 2], [second, 4]]);
}));
