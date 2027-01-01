// Lending a spool that still lies in a slot (question first) and what the chip says afterwards (printer, scale, page).
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';
import { startServer, client, setFeatures } from '../helpers.mjs';
import { createRfidSpools } from '../../layerholm/lib/inventory/rfid-spools.js';
import { lentStillReported, lentStillSeen } from '../../layerholm/lib/inventory/lent-slot.js';

const SPOOL = { manufacturer: 'A', material: 'PLA', color: 'Rot', color_hex: '#FF0000', weight_g: 1000, price: 20 };
const QUESTION = 'Laut App steckt sie noch in AMS 1 · Fach 2. Hast du sie herausgenommen?';
const LEND = { lent_to: 'Kim', lent_at: '2026-12-20' };

/** Signed-in app with one spool in slot 2. */
async function withSlot(body) {
  const S = await startServer();
  try {
    const call = client(S.H, { strictMode: true });
    await call('POST', 'auth/setup', { name: 'chef', password: 'lend-slot-1' });
    await setFeatures(call, { lent: true, nfc: true, scale: true });
    const unit = await call('POST', 'ams_units', { name: 'AMS 1', type: 'AMS', slots: 4 });
    const spool = await call('POST', 'spools', { ...SPOOL, location: 'Regal' });
    await call('POST', 'ams/load', { unit_id: unit.id, slot: 2, spool_id: spool.id });
    await body({ call, spool });
  } finally { await S.stop(); }
}

test('lending a spool that lies in a slot asks first; "yes" takes it out, single and bulk', async () => {
  await withSlot(async ({ call, spool }) => {
    const asked = await call.plain('PUT', `spools/${spool.id}`, LEND);
    assert.deepEqual([asked.status, asked.body.in_slot, asked.body.error], [409, true, QUESTION]);
    const bulk = await call.plain('POST', 'spools/bulk', { items: [{ id: spool.id, body: LEND }] });
    assert.deepEqual([bulk.status, bulk.body.error], [409, QUESTION]);
    const still = await call('GET', `spools/${spool.id}`);
    assert.deepEqual([still.ams_slot, still.lent_to], [2, null], '"no" changes nothing');
    await call('PUT', `spools/${spool.id}`, { ...LEND, taken_out: true });
    const now = await call('GET', `spools/${spool.id}`);
    assert.deepEqual([now.ams_unit_id, now.ams_slot, now.location, now.lent_to], [null, null, 'Regal', 'Kim']);
  });
});

test('the chip of a lent spool on the scale ends the loan', async () => {
  await withSlot(async ({ call, spool }) => {
    await call('POST', 'nfc/tags', { uid: '04A1B2C3', kind: 'spool', ref: String(spool.id) });
    await call('PUT', `spools/${spool.id}`, { ...LEND, taken_out: true });
    await call('POST', 'scale', { grams: 700, spool_id: spool.id }); // only chosen by number: no proof
    assert.equal((await call('GET', `spools/${spool.id}`)).lent_to, 'Kim');
    const read = await call('POST', 'scale', { grams: 700, uid: '04A1B2C3' });
    assert.deepEqual([read.lent_back, (await call('GET', `spools/${spool.id}`)).lent_to], ['Kim', null]);
  });
});

/** A printer with one external holder (7) and a second unit (8), one lent spool that was in the holder when it was lent. */
function printer() {
  const db = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(':memory:');
  db.exec(`CREATE TABLE spools (id INTEGER, status TEXT, rfid TEXT, ams_unit_id INTEGER, ams_slot INTEGER, manufacturer TEXT, material TEXT, color TEXT,
    lent_to TEXT, lent_at TEXT, lent_until TEXT); CREATE TABLE ams_units (id INTEGER, name TEXT, slots INTEGER, printer_id INTEGER);
    CREATE TABLE printers (id INTEGER PRIMARY KEY, name TEXT, ip TEXT, active INTEGER DEFAULT 1);
    CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT)`);
  db.exec("INSERT INTO spools VALUES (1, 'new', 'CHIP', NULL, NULL, 'A', 'PLA', 'Rot', 'Kim', NULL, NULL)");
  db.exec("INSERT INTO ams_units VALUES (7, 'extern', 1, NULL)");
  db.exec(`INSERT INTO alert_state VALUES ('lentslot:1', '{"unit":7,"slot":1}')`);
  const loads = [], said = [];
  let holder = 7;
  /** The one holder the printer has right now. */
  const unitsOf = () => [{ id: holder, name: 'extern', type: 'extern', slots: 1 }];
  /** Records what goes into a slot. */
  const loadSlot = (b) => { loads.push(b); return { ok: true }; };
  const rfid = createRfidSpools({ db, unitsOf, loadSlot, mainPrinterId: () => 1, spoolLabel: () => '#1',
    notify: (_type, _key, msg) => said.push(msg.text), amsHandHalt: new Map(), getSettings: () => ({}) }, { printerState: () => ({ lastRfid: 0 }), featOn: () => true });
  /** The printer reports this chip in its holder ('' = empty). */
  const reports = (chip, unit = 7) => { holder = unit; rfid.rfidSync({ ams: [], ext: [{ rfid: chip }] }, 1, true); };
  /** Who has the spool according to the app. */
  const lent = () => db.prepare('SELECT lent_to FROM spools').get().lent_to;
  return { db, reports, lent, loads, said };
}

test('the printer still reporting the spool in the same slot is no return: said once, the loan stays', () => {
  const p = printer();
  p.reports('CHIP');
  p.reports('CHIP');
  assert.deepEqual([p.lent(), p.loads.length], ['Kim', 0]);
  assert.deepEqual(p.said, ['Drucker meldet sie noch in extern: #1, verliehen. An wen, steht in der App. Der Eintrag bleibt.']);
  assert.deepEqual(lentStillReported(p.db), [{ id: 1, label: 'A PLA Rot', where: 'extern' }]);
  lentStillSeen(p.db, 1);
  assert.deepEqual(lentStillReported(p.db), []);
});

test('empty or otherwise filled in between, or another slot: the chip is a return as before', () => {
  for (const between of ['', 'OTHER']) {
    const p = printer();
    p.reports(between);
    p.reports('CHIP');
    assert.equal(p.loads.length, 1, `after "${between}" it is put into the slot, which ends the loan`);
  }
  const moved = printer();
  moved.reports('CHIP', 8);
  assert.equal(moved.loads.length, 1);
});

/** stockToolLend of public/stock-tools.js; the question is answered by `yes`. */
async function pageLend(yes) {
  const sent = [];
  const ctx = vm.createContext({ confirm: () => yes,
    /** Server double. */
    api: async (_method, _url, body) => {
      sent.push(body);
      if (!body.taken_out) throw Object.assign(new Error(QUESTION), { in_slot: true });
    } });
  vm.runInContext(`${cut(source('stock-tools.js'), 'async function stockToolLend')}\nglobalThis.lend = stockToolLend;`, ctx);
  return { done: await ctx.lend(5, { lent_to: 'Kim' }), sent };
}

test('the lending window asks: "no" sends nothing more, "yes" sends it as taken out', async () => {
  const no = await pageLend(false);
  assert.deepEqual([no.done, no.sent.length], [false, 1]);
  const yes = await pageLend(true);
  assert.deepEqual([yes.done, yes.sent.length, yes.sent[1].taken_out], [true, 2, true]);
});
