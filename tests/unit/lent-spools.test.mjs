// A lent spool is not on the shelf: nothing that proposes a spool or counts what is there to print with may include it.
// With the function "lent" switched off it counts again (there is then no way to take it back).
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createStartCheck } from '../../layerholm/lib/printing/print-start-check.js';
import { createOrderMessage } from '../../layerholm/lib/printing/order-message.js';
import { createAmsAdopt } from '../../layerholm/lib/inventory/ams-adopt.js';
import { offerOutStock } from '../../layerholm/lib/gateway/gateway-wish-form.js';
import { startServer, client } from '../helpers.mjs';
import { testGcode } from '../fake-moonraker.mjs';
import { tempDir } from '../../tools/temp-run.mjs';
import { nameKeyRegister } from '../../layerholm/lib/util/name-key.js';

/** Stand-in for the parts a case does not need. */
const noop = () => {};
const SPOOL = { manufacturer: 'Polymaker', material: 'PLA', color: 'Blau', color_hex: '#2244AA', status: 'new', is_sample: 0 };

test('start warning: the replacement suggestion skips a lent spool', () => {
  const spools = [{ ...SPOOL, id: 1, status: 'opened', rest: 10 }, { ...SPOOL, id: 2, rest: 900, lent_to: 'Kim' }];
  const db = { prepare: () => ({ all: (id) => spools.filter((s) => s.id !== id) }) };
  /** The replacement the warning suggests. */
  const check = (lentOn) => createStartCheck({ db, getRow: (_t, id) => spools.find((s) => s.id === id), notify: noop, effRemaining: (s) => s.rest,
    suggestFor: ({ filaments }) => ({ filaments }), spoolLabel: (s) => `#${s.id}`, bambuLive: () => null },
  { formatGrams: String, featOn: () => lentOn, planFor: () => null }).shortages([{ used_g: 100, best: 1 }], 1)[0].spare;
  assert.equal(check(true), null);
  assert.equal(check(false).spool_id, 2);
});

test('done message: a lent spool is not "noch neu im Lager"', () => {
  const db = new DatabaseSync(':memory:');
  nameKeyRegister(db);
  db.exec('CREATE TABLE spools (id INTEGER, manufacturer TEXT, material TEXT, color TEXT, status TEXT, is_sample INTEGER, lent_to TEXT);'
    + "INSERT INTO spools VALUES (2, 'Polymaker', 'PLA', 'Blau', 'new', 0, 'Kim'); CREATE TABLE ams_units (id INTEGER, name TEXT);"
    + 'CREATE TABLE print_items (spool_id INTEGER, grams REAL, print_id INTEGER); CREATE TABLE prints (id INTEGER, job_id INTEGER);'
    + 'CREATE TABLE spoolman_job_use (spool_id INTEGER, grams REAL, jobs TEXT)');
  const dir = tempDir('lh-lent-');
  fs.writeFileSync(path.join(dir, 'a.gcode'), '');
  const job = { id: 1, printer_id: 1, name: 'Teil', file_name: 'a.gcode', plate: 1, state: 'FINISH', progress: 100,
    started_at: '2026-12-01T10:00:00Z', ended_at: '2026-12-01T11:00:00Z' };
  /** Text of the done message. */
  const message = (lentOn) => createOrderMessage({ db, getRow: (t) => (t === 'spools' ? { ...SPOOL, id: 1, weight_g: 1000 } : job), PRINTFILES_DIR: dir,
    THUMB_DIR: dir, effRemaining: () => 60, spoolLabel: (s) => `#${s.id}`, DEFAULT_SPOOL_G: 1000,
    parseFile: () => ({ plates: [{ index: 1, filaments: [{ used_g: 50 }] }] }), suggestFor: () => ({ filaments: [{ used_g: 50, best: 1 }] }),
    queueHintAfter: () => null, printerConfig: () => ({}), prTag: () => '', fmtDur: String, escH: String,
    notifications: { notifyConfig: () => ({ low_g: 150 }), notify: noop }, power: { closeJobEnergy: noop }, getAssist: () => null,
    getTimelapse: () => null, state: {}, fetchJobFile: noop, featOn: () => lentOn, due: { finishOpen: noop } }).buildJobDoneMsg(1).text;
  assert.match(message(true), /keine neue im Lager/);
  assert.match(message(false), /noch 1 neue/);
});

test('chipless spool in an AMS slot: a lent spool is not offered', () => {
  const db = new DatabaseSync(':memory:');
  nameKeyRegister(db); // like the server's own connection
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);'
    + 'CREATE TABLE spools (id INTEGER, manufacturer TEXT, material TEXT, color TEXT, color_hex TEXT, status TEXT, ams_unit_id INTEGER,'
    + ' ams_slot INTEGER, location TEXT, lent_to TEXT);'
    + "INSERT INTO spools VALUES (1, 'A', 'PLA', 'Blau', '#2244AA', 'new', NULL, NULL, NULL, 'Kim'), (2, 'A', 'PLA', 'Blau', '#2244AA', 'new', NULL, NULL, NULL, NULL)");
  process.env.AMS_OUT_MS = '0';
  // the question names the printer where two units share a name
  db.exec('CREATE TABLE printers (id INTEGER, name TEXT, ip TEXT, active INTEGER); CREATE TABLE ams_units (id INTEGER, name TEXT, printer_id INTEGER);'
    + "INSERT INTO printers VALUES (1, 'P1S', '', 1); INSERT INTO ams_units VALUES (7, 'AMS', 1)");
  const unit = { id: 7, name: 'AMS', slots: 4, type: 'AMS', printer_id: 1, ams_id: 0 };
  /** Spool ids offered for the slot. */
  const offered = (lentOn) => {
    const adopt = createAmsAdopt({ db, unitsOf: () => [unit], getRow: () => unit, effRemaining: () => null }, { featOn: (k) => (k === 'lent' ? lentOn : true) });
    adopt.amsOccupancySync({ ams: [{ id: 0, trays: [{ slot: 1, empty: false, type: 'PLA', color: '#2244AA' }, { slot: 2, empty: true }] }] }, 1);
    return adopt.amsOpen()[0].candidates.map((c) => c.id);
  };
  assert.deepEqual(offered(true), [2]);
  assert.deepEqual(offered(false).sort(), [1, 2]);
  delete process.env.AMS_OUT_MS;
});

test('colours offered to the guest gateway leave out a lent spool', () => {
  const db = new DatabaseSync(':memory:');
  nameKeyRegister(db);
  db.exec('CREATE TABLE spools (material TEXT, color TEXT, color_hex TEXT, status TEXT, is_sample INTEGER, lent_to TEXT);'
    + "INSERT INTO spools VALUES ('PLA', 'Blau', '#2244AA', 'new', 0, 'Kim')");
  assert.deepEqual(offerOutStock(db, true).colors, []);
  assert.equal(offerOutStock(db, false).colors.length, 1);
});

test('file suggestion and planned prints: a lent spool is neither proposed nor counted as stock', async () => {
  const S = await startServer();
  try {
    const call = client(S.H, { strictMode: true });
    await call('POST', 'auth/setup', { name: 'chef', password: 'lent-spools-test-2' });
    await call('PUT', 'settings', { ui: { features: { lent: true, planned: true } } });
    const red = { manufacturer: 'A', material: 'PLA', color: 'Rot', color_hex: '#FF0000', weight_g: 1000, price: 20 };
    const spool = await call('POST', 'spools', red), second = await call('POST', 'spools', red);
    for (const way of ['planned', 'printfiles']) await call('POST', `${way}/upload?name=part.gcode`, Buffer.from(testGcode(0.4)), 'a', 'application/octet-stream');
    /** Stock counted for the plan and the spool proposed for its filament. */
    const seen = async () => ({ have: (await call('GET', 'planned')).needs[0].have_g,
      best: (await call('GET', 'printfiles/part.gcode')).plates[0].filaments[0].best });
    assert.equal((await seen()).have, 2000);
    await call('PUT', `spools/${spool.id}`, { lent_to: 'Kim' });
    assert.deepEqual(await seen(), { have: 1000, best: second.id });
    await call('PUT', `spools/${second.id}`, { lent_to: 'Kim' });
    assert.deepEqual(await seen(), { have: 0, best: null });
  } finally { await S.stop(); }
});

test('mixer, leftovers and wish form leave out a lent spool', async () => {
  const S = await startServer();
  try {
    const call = client(S.H, { strictMode: true });
    await call('POST', 'auth/setup', { name: 'chef', password: 'lent-spools-test-1' });
    await call('PUT', 'settings', { ui: { features: { lent: true, color_mixer: true, wishes: true } } });
    const spool = await call('POST', 'spools', { manufacturer: 'A', material: 'PLA', color: 'Blau', color_hex: '#2244AA', weight_g: 1000, price: 20,
      status: 'opened' });
    await call('PUT', `spools/${spool.id}`, { remaining_g: 80 });
    /** Which of the three places still name the spool. */
    const seen = async () => ({
      mixer: JSON.stringify(await call('GET', 'mixer/recipe?color=2244aa&grams=20')).includes('Blau'),
      leftovers: (await call('GET', 'stockplus/remnants')).some((s) => s.id === spool.id),
      wishForm: JSON.stringify((await call('GET', 'wishes/options')).materials).includes('Blau'),
    });
    assert.deepEqual(await seen(), { mixer: true, leftovers: true, wishForm: true });
    await call('PUT', `spools/${spool.id}`, { lent_to: 'Kim' });
    assert.deepEqual(await seen(), { mixer: false, leftovers: false, wishForm: false });
  } finally { await S.stop(); }
});
