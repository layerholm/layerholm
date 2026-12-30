// An older Shelly says what it is, and the drying outlet: start, end, and a socket that does not answer at the end.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createPowerSources } from '../../layerholm/lib/power/powersrc.js';
import { createPowerDrying } from '../../layerholm/lib/power/power-drying.js';

test('a Shelly of the older generation: the message names the generation, no reading, no switching', async () => {
  const sources = createPowerSources({ getSettings: () => ({}), getMeter: () => null });
  mock.method(globalThis, 'fetch', async () => new Response('Not Found', { status: 404 }));
  try {
    await assert.rejects(sources.read('192.0.2.7'), /keine Shelly ab Gen2/);
    await assert.rejects(sources.setSwitch('192.0.2.7', 0, false), /keine Shelly ab Gen2/);
  } finally { mock.restoreAll(); }
});

test('drying: consumption from the meter; a socket that does not answer at the end gives no number', () => {
  let reading = { wh: 100, w: 300 };
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  const drying = createPowerDrying(/** @type {any} */ ({ db, outlets: new Map(), keyOf: () => 'plug#0', fresh: () => reading }));
  drying.dryStart({ id: 0 }, { id: 5 }, 1);
  reading = { wh: 340, w: 0 };
  assert.equal(drying.dryEnd({ id: 0 }, 1), 240);
  drying.dryStart({ id: 0 }, { id: 5 }, 1);
  reading = null; // unreachable: fresh() gives nothing
  assert.equal(drying.dryEnd({ id: 0 }, 1), null);
});
