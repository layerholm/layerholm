// Varieties without case sensitivity (concept Dec 1, F2): duplicate varieties are merged at start, after that there are no
// new ones; spools of a variety are found in any spelling; only changing the spelling of a color does not delete the profile.
// Call: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { varietiesWithoutLargeSmall, varietiesDuplicate } from '../../layerholm/lib/inventory/varieties-merge.js';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { varietyWhere } from '../../layerholm/lib/inventory/varieties.js';
import { nameKeyRegister } from '../../layerholm/lib/util/name-key.js';

/** old table as before the conversion (spelling counts) */
const OLD = `CREATE TABLE sorts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, manufacturer TEXT NOT NULL, material TEXT NOT NULL, color TEXT NOT NULL DEFAULT '',
    min_stock INTEGER, nozzle_temp TEXT, bed_temp TEXT, plate TEXT, flow_ratio TEXT, k_value TEXT,
    studio_profile TEXT, notes TEXT, UNIQUE (manufacturer, material, color));
  ALTER TABLE sorts ADD COLUMN td REAL; ALTER TABLE sorts ADD COLUMN extra TEXT;`;

/**
 * Old database with duplicate varieties.
 * @returns {DatabaseSync}
 */
function oldDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(OLD);
  const inside = db.prepare('INSERT INTO sorts (manufacturer, material, color, min_stock, nozzle_temp, bed_temp, notes, td, extra) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  inside.run('Bambu', 'PLA', 'Rot', 2, '220', null, 'first', null, '{"a":1}');
  inside.run('bambu', 'pla', 'rot', null, '230', '60', 'second', 1.5, '{"a":9,"b":2}');
  inside.run('BAMBU', 'PLA', 'ROT', 5, null, null, 'first', null, null);
  inside.run('Bambu', 'PLA', 'Blau', 1, null, null, null, null, null);
  return db;
}

test('Doppel-Sorten werden zu einer: älteste bleibt, leere Felder aufgefüllt, Notizen und Zusatzfelder zusammengeführt', () => {
  const db = oldDb();
  assert.equal(varietiesDuplicate(db), true);
  assert.equal(varietiesWithoutLargeSmall(db), 2);
  const rows = db.prepare('SELECT * FROM sorts ORDER BY id').all();
  assert.equal(rows.length, 2);
  assert.deepEqual({ ...rows[0] }, { id: 1, manufacturer: 'Bambu', material: 'PLA', color: 'Rot', min_stock: 2, nozzle_temp: '220', bed_temp: '60',
    plate: null, flow_ratio: null, k_value: null, studio_profile: null, notes: 'first\nsecond', td: 1.5, extra: '{"a":1,"b":2}' });
  assert.equal(rows[1].color, 'Blau');
  // afterwards: queries without case sensitivity, no new duplicates, conversion repeatable
  assert.equal(db.prepare('SELECT id FROM sorts WHERE manufacturer = ? AND material = ? AND color = ?').get('BAMBU', 'pla', 'rOT')?.id, 1);
  assert.throws(() => db.prepare("INSERT INTO sorts (manufacturer, material, color) VALUES ('bambu', 'pla', 'blau')").run(), /UNIQUE/);
  assert.equal(varietiesDuplicate(db), false);
  assert.equal(varietiesWithoutLargeSmall(db), 0);
});

test('neue Installation: sorts gleich ohne Schreibung angelegt', () => {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  assert.match(String(db.prepare("SELECT sql FROM sqlite_master WHERE name = 'sorts'").get()?.sql), /manufacturer TEXT NOT NULL COLLATE NOCASE/);
  db.prepare("INSERT INTO sorts (manufacturer, material, color) VALUES ('Bambu', 'PLA', 'Rot')").run();
  assert.throws(() => db.prepare("INSERT INTO sorts (manufacturer, material, color) VALUES ('bambu', 'pla', 'rot')").run(), /UNIQUE/);
  assert.equal(varietiesDuplicate(db), false);
});

test('Rollen einer Sorte in jeder Schreibung (varietyWhere)', () => {
  const db = new DatabaseSync(':memory:');
  nameKeyRegister(db);
  db.exec('CREATE TABLE spools (id INTEGER PRIMARY KEY, manufacturer TEXT, material TEXT, color TEXT)');
  const inside = db.prepare('INSERT INTO spools (manufacturer, material, color) VALUES (?, ?, ?)');
  inside.run('Bambu', 'PLA', 'Rot'); inside.run('bambu', 'pla', 'rot'); inside.run('Bambu', 'PLA', null); inside.run('Bambu', 'PETG', 'Rot');
  assert.equal(db.prepare(`SELECT COUNT(*) n FROM spools WHERE ${varietyWhere()}`).get('BAMBU', 'Pla', 'ROT')?.n, 2);
  assert.equal(db.prepare(`SELECT COUNT(*) n FROM spools s WHERE ${varietyWhere('s')}`).get('bambu', 'pla', '')?.n, 1);
});
