// What the Spoolman import does with a spool that is empty, holds more than a full one or was registered around midnight.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessMapping, spoolmanRows, toSpools } from '../../layerholm/lib/util/importer.js';
import { importNotes } from '../../layerholm/lib/util/import-notes.js';

/** A spool as the Spoolman API names it. @param {Record<string, any>} more */
const spool = (more) => ({ filament: { name: 'Red', material: 'PLA', vendor: { name: 'Acme' }, weight: 1000 }, used_weight: 0, remaining_weight: 1000, ...more });
/** Preview of these spools. @param {Record<string, any>[]} list */
function preview(list) {
  const [header, ...rows] = spoolmanRows(list), map = guessMapping(header.map(String));
  const read = toSpools(rows, map, { today: () => '2026-12-31' });
  const notes = importNotes({ kind: 'spools', header: header.map(String), rows, map, items: read.spools, leftOut: [], costs: () => [], printerIdOf: () => null });
  return { ...read, notes: notes.join(' ') };
}

test('nothing left is used up: left out and named, like any empty spool', () => {
  const r = preview([spool({ used_weight: 1000, remaining_weight: 0 }), spool({ used_weight: 999.9, remaining_weight: 0.1 }), spool({})]);
  assert.equal(r.spools.length, 1);
  assert.deepEqual(r.skipped.map((s) => s.line), [2, 3]);
  assert.match(r.skipped[0].why, /verbraucht/);
});

test('more left than a full spool: cut to the spool weight, and the preview says so', () => {
  const r = preview([spool({ remaining_weight: 1100 })]);
  assert.equal(/** @type {any} */ (r.spools[0]).status, 'new');
  assert.match(r.notes, /Zeile 2.*mehr Rest als das Rollengewicht/);
  assert.doesNotMatch(preview([spool({})]).notes, /Rollengewicht/);
});

test('registered is UTC: the purchase day is the day it was here', () => {
  const days = ['2026-03-01T23:30:00Z', '2026-03-01 23:30:00', '2026-03-02T00:30:00+01:00', '2026-03-02'];
  const r = preview(days.map((registered) => spool({ registered })));
  assert.deepEqual(r.spools.map((s) => /** @type {any} */ (s).purchase_date), days.map(() => '2026-03-02'));
});
