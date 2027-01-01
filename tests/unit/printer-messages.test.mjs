// What the app says about a printer: camera that cannot be reached (lib/printers/bambu.js), progress on the “at a glance” tile
// (lib/guests/friends.js). Camera ports are tried against this computer only, where nothing listens on 322 or 6000.

import test from 'node:test';
import assert from 'node:assert/strict';
import { snapshot } from '../../layerholm/lib/printers/bambu.js';
import { glanceSources } from '../../layerholm/lib/guests/friends.js';

/** Windows needs about two seconds until a closed port of this computer answers, more under load */
const PATIENCE_MS = 20000;

/** Error text of a camera picture from a printer with closed ports. @param {string|undefined} model @returns {Promise<string>} */
const cameraMessage = async (model) => {
  try { await snapshot({ ip: '127.0.0.1', code: 'x', model }, PATIENCE_MS); } catch (e) { return /** @type {Error} */ (e).message; }
  return '';
};

test('Kamera zu: je Modell eine Meldung mit dem passenden Anschluss (f13n-9)', async () => {
  const h2c = await cameraMessage('H2C'), a1 = await cameraMessage('A1'), unknown = await cameraMessage(undefined);
  assert.match(h2c, /^Kamera-Port 322 geschlossen\./);
  assert.doesNotMatch(h2c, /6000|H2C/);
  assert.match(a1, /^Kamera-Port 6000 geschlossen\./);
  assert.doesNotMatch(a1, /322|H2C/);
  assert.match(unknown, /^Kamera nicht erreichbar\./);
  for (const text of [h2c, a1, unknown]) assert.match(text, /LAN-Liveview/);
});

test('Auf einen Blick: Prozent und Restzeit nur, solange gedruckt wird (f13n-10)', () => {
  /** Tile data of one printer in this state. @param {string} state @returns {any} */
  const tile = (state) => glanceSources(/** @type {any} */ ({ printersOverview: () => [{ id: 1, name: 'Eins', connected: true, percent: 40, state }],
    runtimes: new Map([[1, { conn: { live: () => ({ print: { state, state_label: state, remaining_min: 12 } }) } }]]) })).printers()[0];
  assert.deepEqual([tile('IDLE').percent, tile('IDLE').remaining_min], [null, null]);
  assert.deepEqual([tile('FINISH').percent, tile('FAILED').percent], [null, null]);
  assert.deepEqual([tile('RUNNING').percent, tile('PAUSE').remaining_min], [40, 12]);
});
