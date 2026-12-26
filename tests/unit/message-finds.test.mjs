// Wording and timing of messages: one full stop after a device error, decimal comma in the drying time, the heating warning for a single
// printer, and an idle hint that still waits in the quiet time is taken back once the idle time is over.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createSecurity } from '../../layerholm/lib/auth/security.js';
import { createHeatWatch } from '../../layerholm/lib/printers/heat-watch.js';
import { createAssistShared } from '../../layerholm/lib/bot/assist-shared.js';
import { idleOf } from './idle.helpers.mjs';

const UNREACHABLE = 'Steckdose: nicht erreichbar. Prüf die Adresse und die Verbindung.';

/**
 * Security part with a dryer run that started half an hour ago.
 * @param {boolean} broken the outlet does not switch
 */
function dryer(broken) {
  const db = new DatabaseSync(':memory:'), sent = [];
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE printers (id INTEGER PRIMARY KEY, name TEXT, active INTEGER)');
  const run = { key: 'a', spool_ids: [], start: new Date(Date.now() - 30 * 60000).toISOString(), until: new Date().toISOString() };
  const security = createSecurity(/** @type {any} */ ({ db, getSettings: () => ({ dryer_run: run }), notify: (kind, key, msg) => sent.push(msg),
    featOn: () => true, powerConfig: () => ({ map: { a: 'dryer' } }), outlets: new Map(), today: () => '2026-12-26', getRow: () => undefined,
    /** The outlet of the stand-in. */
    powerSwitch: async () => { if (broken) throw new Error(UNREACHABLE); } }));
  return { security, sent };
}

test('drying time: decimal comma', async () => {
  const d = dryer(false);
  await d.security.dryerStop('done');
  assert.equal(d.sent[0].text, '0,5 h');
});

test('dryer that does not switch off: one full stop after the device error', async (t) => {
  t.mock.method(console, 'error', () => {});
  const d = dryer(true);
  await assert.rejects(d.security.dryerStop('done'));
  assert.equal(d.sent[0].text, 'Steckdose: nicht erreichbar. Prüf die Adresse und die Verbindung. Von Hand ausschalten!');
  assert.equal(d.sent[0].hash, '#power');
});

test('idle switch-off that fails twice: one full stop after the device error', async (t) => {
  t.mock.method(console, 'error', () => {});
  let clock = 0;
  t.mock.method(performance, 'now', () => clock);
  t.mock.timers.enable({ apis: ['setInterval'] });
  const live = { status: 'connected', last_msg_at: new Date().toISOString(), since: new Date(0).toISOString(), print: { state: 'IDLE' },
    nozzles: [{ id: 0, temp: { cur: 25, tgt: 0 } }], bed: { cur: 25, tgt: 0 }, ams: [] };
  /** An outlet that never switches. */
  const m = idleOf(live, { powerSwitch: async () => { throw new Error(UNREACHABLE); } });
  for (let i = 0; i < 12; i++) {
    clock += 60000;
    t.mock.timers.tick(60000);
    for (let j = 0; j < 5; j++) await null;
  }
  const failed = m.notes.find((n) => n[1].startsWith('idlefail:'));
  assert.match(failed[2].text, /Verbindung\. Der Drucker ist vermutlich noch an\./);
});

test('heating warning for one printer over the watt limit: one printer is not "many printers"', () => {
  const sent = [];
  const heating = { status: 'connected', nozzles: [{ temp: { cur: 30, tgt: 220 } }], bed: { cur: 24, tgt: 60 } };
  const settings = { ui: { features: { heat_warning: true, printer_link: true } }, heat_warn_watts: 100 };
  /** The one printer in the database. */
  const printer = () => ({ name: 'Bambu', power_w: 150 });
  /** Stand-ins: one printer heats, nothing is measured. */
  const watch = createHeatWatch({ db: { prepare: () => ({ get: printer }) }, getSettings: () => settings,
    /** Keep the message. */
    notify: (kind, key, msg) => sent.push(msg), bambuLive: () => heating, printerIds: () => [1], keyOf: () => null, roleOf: () => 'printer', fresh: () => null });
  assert.equal(watch.heatCheck(), true);
  assert.equal(sent[0].title, '🔥 Aufheizen zieht viel Strom');
  assert.match(sent[0].text, /^Bambu heizt gerade auf und zieht etwa 150 W\. Das ist eine Schätzung\./);
});

test('idle hint: taken back when the idle time ends, only if it was sent', () => {
  const taken = [];
  const { printerState, resetIdle } = createAssistShared({ db: {}, getSettings: () => ({}), withdraw: (key) => taken.push(key) });
  const state = printerState(2);
  resetIdle(state, 1000);
  resetIdle(state, 2000);
  assert.deepEqual(taken, []);
  state.idleNoted = true;
  resetIdle(state);
  assert.deepEqual(taken, ['idle:2:2000']);
});
