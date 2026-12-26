// Heating warning and status light

import test from 'node:test';
import assert from 'node:assert/strict';
import { isHeating, heatLoad, heatLimit, createHeatWatch } from '../../layerholm/lib/printers/heat-watch.js';
import { lightPlan, parseHost, hostError, bodyFor } from '../../layerholm/lib/printers/status-light.js';

// ---------- heat watch ----------
// Heating warning (lib/printers/heat-watch.js): when a printer counts as "heating", thresholds by count and watts, one message per heat-up,
// re-arming the warning, feature off = no message, and the warning never controls a printer.

const cold = { status: 'connected', nozzles: [{ temp: { cur: 25, tgt: 0 } }], bed: { cur: 24, tgt: 0 } };
const heatingLive = { status: 'connected', nozzles: [{ temp: { cur: 30, tgt: 220 } }], bed: { cur: 24, tgt: 60 } };

test('isHeating: Ziel weit über dem Istwert; fast erreicht, aus und nicht verbunden zählen nicht', () => {
  assert.equal(isHeating(heatingLive), true);
  assert.equal(isHeating({ status: 'connected', nozzles: [{ temp: { cur: 215, tgt: 220 } }], bed: { cur: 60, tgt: 60 } }), false);
  assert.equal(isHeating({ status: 'connected', nozzles: [], bed: { cur: 20, tgt: 60 } }), true, 'nur das Bett heizt');
  assert.equal(isHeating({ status: 'connected', nozzles: [], chamber: { cur: 20, tgt: 45 } }), true, 'nur die Kammer heizt');
  assert.equal(isHeating(cold), false);
  assert.equal(isHeating({ ...heatingLive, status: 'off' }), false);
  assert.equal(isHeating(null), false);
});

test('heatLoad: Schwelle nach Anzahl oder nach Watt, 0 Watt = keine Grenze nach Leistung', () => {
  const three = [{ name: 'A', watts: 100 }, { name: 'B', watts: 100 }, { name: 'C', watts: 100 }];
  assert.equal(heatLoad(three, { count: 3, watts: 0 }).over, true);
  assert.equal(heatLoad(three.slice(0, 2), { count: 3, watts: 0 }).over, false, 'zwei von drei: noch keine Warnung');
  assert.equal(heatLoad(three.slice(0, 2), { count: 3, watts: 200 }).over, true, 'zwei Drucker mit zusammen 200 W erreichen die Grenze von 200 W');
  assert.equal(heatLoad(three.slice(0, 2), { count: 3, watts: 201 }).over, false);
  assert.deepEqual(heatLoad(three, { count: 9, watts: 0 }), { over: false, count: 3, watts: 300, names: ['A', 'B', 'C'] });
});

test('heatLimit: mindestens 2 Drucker, Standard 3, Watt nie negativ', () => {
  assert.deepEqual(heatLimit({}), { count: 3, watts: 0 });
  assert.deepEqual(heatLimit({ heat_warn_count: 1, heat_warn_watts: -5 }), { count: 2, watts: 0 });
  assert.deepEqual(heatLimit({ heat_warn_count: 4, heat_warn_watts: 1500 }), { count: 4, watts: 1500 });
});

/**
 * Watch with made-up printers.
 * @param {Record<string, any>} settings settings
 * @param {Record<number, any>} lives Live data per printer (mutable)
 * @param {Record<string, { on: boolean, w: number }>} [outlets] measured outlets per printer (key = outlet name)
 * @returns {{ watch: { heatCheck: () => boolean }, sent: any[] }}
 */
function makeWatch(settings, lives, outlets = {}) {
  const sent = [];
  const rows = { 1: { name: 'Prusa', power_w: 120 }, 2: { name: 'Bambu', power_w: 150 }, 3: { name: 'Ender', power_w: 200 } };
  /** Every control attempt turns the test red. */
  const forbidden = () => { throw new Error('Die Heiz-Warnung darf nichts steuern'); };
  /** Fake db: gives the row of a printer. @param {number} id @returns {any} */
  const rowOf = (id) => rows[id];
  /** Fake keyOf: an outlet exists when the test gave one. @param {number} id @returns {string|null} */
  const outletKey = (id) => (outlets[`p${id}`] ? `p${id}` : null);
  /** Fake notify: remember the message. @param {string} type @param {string} key @param {any} msg @returns {void} */
  const remember = (type, key, msg) => { sent.push({ type, key, msg }); };
  const watch = createHeatWatch({ db: { prepare: () => ({ get: rowOf }) }, getSettings: () => settings, notify: remember,
    bambuLive: (/** @type {number} */ id) => lives[id], printerIds: () => [1, 2, 3], keyOf: outletKey, roleOf: (/** @type {number} */ id) => id,
    fresh: (/** @type {string} */ key) => outlets[key], powerSwitch: forbidden, switchPrinter: forbidden });
  return { watch, sent };
}
const ON = { ui: { features: { heat_warning: true, printer_link: true } }, heat_warn_count: 3 };

test('drei heizende Drucker: genau eine Meldung, mit Namen und Watt; Funktion wird nie gesteuert', () => {
  const lives = { 1: heatingLive, 2: heatingLive, 3: heatingLive };
  const { watch, sent } = makeWatch(ON, lives);
  assert.equal(watch.heatCheck(), true);
  assert.equal(watch.heatCheck(), false, 'beim nächsten Blick keine zweite Meldung');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].type, 'heat');
  assert.match(sent[0].msg.text, /3 Drucker heizen/);
  assert.match(sent[0].msg.text, /Prusa, Bambu, Ender/);
  assert.match(sent[0].msg.text, /470 W/, '120 + 150 + 200 aus den Druckereinstellungen');
});

test('zwei heizende Drucker bei Schwelle 3: keine Meldung; Gegenprobe: Schwelle 2 meldet', () => {
  const lives = { 1: heatingLive, 2: heatingLive, 3: cold };
  assert.equal(makeWatch(ON, lives).watch.heatCheck(), false);
  assert.equal(makeWatch({ ...ON, heat_warn_count: 2 }, lives).watch.heatCheck(), true);
});

test('Funktion aus: keine Meldung, auch bei allen heizenden Druckern', () => {
  const { watch, sent } = makeWatch({ heat_warn_count: 2 }, { 1: heatingLive, 2: heatingLive, 3: heatingLive });
  assert.equal(watch.heatCheck(), false);
  assert.equal(sent.length, 0);
});

test('Warnung kommt wieder, nachdem alle aufgehört haben zu heizen', () => {
  const lives = { 1: heatingLive, 2: heatingLive, 3: heatingLive };
  const { watch, sent } = makeWatch(ON, lives);
  assert.equal(watch.heatCheck(), true);
  lives[1] = lives[2] = lives[3] = cold;
  assert.equal(watch.heatCheck(), false);
  lives[1] = lives[2] = lives[3] = heatingLive;
  assert.equal(watch.heatCheck(), true);
  assert.equal(sent.length, 2);
});

test('Schwelle nach Watt: gemessene Leistung der Dose zählt vor der Angabe im Drucker', () => {
  const settings = { ...ON, heat_warn_count: 50, heat_warn_watts: 1000 };
  const lives = { 1: heatingLive, 2: heatingLive, 3: cold };
  assert.equal(makeWatch(settings, lives).watch.heatCheck(), false, '120 + 150 W bleiben unter 1000 W');
  const measured = makeWatch(settings, lives, { p1: { on: true, w: 600 }, p2: { on: true, w: 500 } });
  assert.equal(measured.watch.heatCheck(), true, '600 + 500 W gemessen reichen');
  assert.match(measured.sent[0].msg.text, /1100 W/);
});

// ---------- status light ----------
// Status light: which colour the lamp gets for which printer states, and which addresses are accepted.

const PORTS = new Set([80, 8080]);

test('error beats printing beats done beats off', () => {
  /** Printer that is connected and in this state. @param {string} state @returns {{ connected: boolean, state: string }} */
  function on(state) { return { connected: true, state }; }
  assert.equal(lightPlan([]).name, 'off');
  assert.equal(lightPlan([on('IDLE')]).name, 'off');
  assert.equal(lightPlan([on('FINISH')]).name, 'done');
  assert.equal(lightPlan([on('FINISH'), on('RUNNING')]).name, 'printing');
  assert.equal(lightPlan([on('RUNNING'), on('FAILED')]).name, 'error');
  assert.equal(lightPlan([on('RUNNING'), on('PAUSE')]).name, 'error');
});

test('a printer that is not connected counts as nothing', () => {
  assert.equal(lightPlan([{ connected: false, state: 'FAILED' }]).name, 'off');
});

test('WLED bodies', () => {
  assert.deepEqual(bodyFor('off'), { on: false });
  assert.deepEqual(bodyFor('error').seg[0].col[0], [255, 0, 0]);
});

test('address parsing', () => {
  assert.deepEqual(parseHost('192.168.1.50'), { host: '192.168.1.50', port: 80 });
  assert.deepEqual(parseHost(' 192.168.1.50:8080 '), { host: '192.168.1.50', port: 8080 });
  for (const bad of ['', 'a b', 'http://x', '1.2.3.4:99999x', 'x'.repeat(200)]) assert.equal(parseHost(bad), null, bad);
});

test('only private addresses and expected ports', async () => {
  assert.equal(await hostError('192.168.1.50', PORTS), null);
  assert.equal(await hostError('10.0.0.7:8080', PORTS), null);
  assert.match(await hostError('8.8.8.8', PORTS), /Heimnetz/);
  assert.match(await hostError('192.168.1.50:22', PORTS), /Port/);
  assert.match(await hostError('no way', PORTS), /ungültig/);
});
