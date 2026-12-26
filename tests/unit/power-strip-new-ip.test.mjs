// A Shelly strip gets a new address: the same MAC is found, its outlet assignments and history move along, what was chosen in the form
// wins. No device is contacted, the answers of the strips are given.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createPowerAssignment } from '../../layerholm/lib/power/power-assignment.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';

const OLD = '10.0.0.5', NEW = '10.0.0.9', OTHER = '10.0.0.7';
/** Save the strips; `macs` = MAC per new address. @param {string[]} strips @param {Record<string, string>} form @param {Record<string, string>} macs */
async function save(strips, form, macs) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE power_meter (key TEXT PRIMARY KEY, wh REAL, ts INTEGER)');
  db.prepare('INSERT INTO power_meter VALUES (?, 5, 0), (?, 7, 0)').run(`${OLD}#0`, `${OTHER}#0`);
  const moved = [];
  const settings = { power_map: { [`${OLD}#0`]: 'printer', [`${OLD}#1`]: 'ams:2', [`${OTHER}#0`]: 'other' } };
  const assignment = createPowerAssignment({ db, HttpError, transaction: (fn) => fn(), getSettings: () => settings,
    /** The strips answer as `macs` says. */
    psrc: /** @type {any} */ ({ expand: async (list) => list, shellyGet: async (ip) => { if (!macs[ip]) throw new Error('offline'); return { mac: macs[ip] }; } }),
    powerConfig: () => /** @type {any} */ ({ strips: [OLD, OTHER], map: settings.power_map }) },
  { powerMacs: () => ({ [OLD]: 'AABBCCDDEEFF', [OTHER]: '112233445566' }), moveStripData: (...args) => moved.push(args) });
  const result = await assignment.savePowerConfig({ strips, map: form });
  return { result, moved, map: JSON.parse(db.prepare("SELECT value FROM settings WHERE key = 'power_map'").get().value),
    meters: db.prepare('SELECT key FROM power_meter ORDER BY key').all().map((r) => r.key) };
}

test('same MAC under a new address: assignment and history move', async () => {
  const r = await save([NEW, OTHER], { [`${OTHER}#0`]: 'other' }, { [NEW]: 'aa:bb:cc:dd:ee:ff' });
  assert.deepEqual(r.map, { [`${NEW}#0`]: 'printer', [`${NEW}#1`]: 'ams:2', [`${OTHER}#0`]: 'other' });
  assert.deepEqual(r.result.moved, [{ from: OLD, to: NEW }]);
  assert.deepEqual(r.moved, [[OLD, NEW, 'AABBCCDDEEFF']]);
});

test('an outlet chosen in the form is not overwritten by the old assignment', async () => {
  const r = await save([NEW], { [`${NEW}#0`]: 'ams:3' }, { [NEW]: 'AABBCCDDEEFF' });
  assert.deepEqual(r.map, { [`${NEW}#0`]: 'ams:3', [`${NEW}#1`]: 'ams:2' });
});

test('another or an unreachable strip takes nothing over; the old meter readings are dropped', async () => {
  for (const macs of [{ [NEW]: 'FFFFFFFFFFFF' }, {}]) {
    const r = await save([NEW, OTHER], {}, macs);
    assert.deepEqual(r.map, { [`${OTHER}#0`]: 'other' }); // the strip that stays keeps what the form did not mention
    assert.deepEqual(r.result.moved, []);
    assert.deepEqual(r.meters, [`${OTHER}#0`]);
  }
});

test('p17b: two devices save at once, the one that had to ask a strip does not take back the other one', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE power_meter (key TEXT PRIMARY KEY, wh REAL, ts INTEGER)');
  db.prepare('INSERT INTO settings VALUES (?, ?), (?, ?)').run('power_strips', JSON.stringify([OTHER]), 'power_map', JSON.stringify({ [`${OTHER}#0`]: 'other' }));
  /** Stored outlet settings. @returns {any} */
  const config = () => Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key.slice(6), JSON.parse(r.value)]));
  /** Lets the slow strip answer. */
  let answer = () => {};
  const asked = new Promise((done) => { answer = () => done(undefined); });
  /** Settings and transaction of the app. @type {any} */
  const app = { db, HttpError, transaction: (fn) => fn(), getSettings: () => ({ power_map: config().map }),
    /** The new strip answers late. */
    psrc: { expand: async (list) => list, shellyGet: async () => { await asked; throw new Error('offline'); } },
    /** What is stored right now. */
    powerConfig: () => config() };
  /** No strip has moved. @type {any} */
  const search = { powerMacs: () => ({}), moveStripData: () => {} };
  const assignment = createPowerAssignment(app, search);
  const slow = assignment.savePowerConfig({ strips: [OTHER, NEW], map: {} });
  await assignment.savePowerConfig({ strips: [OTHER], map: { [`${OTHER}#0`]: 'ams:4' } });
  answer();
  await slow;
  assert.equal(config().map[`${OTHER}#0`], 'ams:4');
});
