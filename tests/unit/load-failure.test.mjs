// A source that fails must never look like "nothing to do": the tile and the status page say that the data could not be read.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createTileLoaders } from '../../layerholm/lib/core/glance-tiles.js';
import { createStatusSecurity } from '../../layerholm/lib/core/status.js';

/** A source that fails. @returns {never} */
const broken = () => { throw new Error('nicht lesbar'); };

test('maintenance tile: a source that fails is an error of the tile, not "nothing due"', () => {
  const loaders = createTileLoaders(/** @type {any} */ ({ db: new DatabaseSync(':memory:'), maintenanceList: broken }));
  assert.throws(loaders.maintenance, /nicht lesbar/);
});

/** Status lines when every optional source fails. @returns {string[][]} [group, name, state, text] */
function statusLines() {
  const lines = /** @type {string[][]} */ ([]);
  const stubs = { DATA_DIR: os.tmpdir(), virusScan: { info: broken }, stockWorkshop: { status: broken }, functionAn: () => false,
    platformInfo: () => ({}), filamentDb: { info: () => ({}) },
    db: new DatabaseSync(':memory:') }; // no tables: the access query fails
  const core = /** @type {any} */ (stubs);
  createStatusSecurity(core);
  core.statusSecurityAndStock((/** @type {string[]} */ ...line) => lines.push(line));
  return lines;
}

test('status page: virus scanner, access and stock that cannot be read are named as warnings', () => {
  const lines = statusLines();
  for (const name of ['Virenscanner', 'Zugriff von außen', 'Lager und Wünsche']) {
    const line = lines.find((l) => l[1] === name);
    assert.equal(line?.[2], 'warn', `${name}: ${JSON.stringify(line)}`);
    assert.match(line[3], /nicht geladen/);
  }
});
