// A bed temperature of 270 is the upper end of the nozzle range: the import moves it there, and a profile stored that way is repaired once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { guessMapping, toSpools } from '../../layerholm/lib/util/importer.js';
import { repairBedTemps } from '../../layerholm/lib/util/sort-temps.js';

test('import: no bed gets 270 degrees, the value ends the nozzle range', () => {
  const map = guessMapping(['Hersteller', 'Material', 'Duese', 'Bett']);
  const rows = [['Acme', 'ASA', '240', '270'], ['Acme', 'ABS', '250', '100'], ['Acme', 'PLA', '', '270']];
  const spools = /** @type {Array<Record<string, any>>} */ (toSpools(rows, map, { today: () => '2026-12-29' }).spools);
  assert.deepEqual(spools.map((s) => [s.nozzle_temp, s.bed_temp]), [['240–270', null], ['250', '100'], [null, null]]);
});

test('stored profiles: only two bare numbers with an impossible bed are put right, and only once', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE sorts (material TEXT, nozzle_temp TEXT, bed_temp TEXT);
    INSERT INTO sorts VALUES ('imported', '240', '270'), ('fine', '240', '90'), ('typed', '240 °C', '270 °C'), ('alone', NULL, '270'), ('lower', '270', '240')`);
  repairBedTemps(db);
  repairBedTemps(db);
  const rows = db.prepare('SELECT nozzle_temp AS n, bed_temp AS b FROM sorts').all().map((r) => [r.n, r.b]);
  assert.deepEqual(rows, [['240–270', null], ['240', '90'], ['240 °C', '270 °C'], [null, '270'], ['270', '240']]);
});
