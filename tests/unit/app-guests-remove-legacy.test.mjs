// german-all: allow legacy names (old tables and settings of the former guest move are dropped at start)
// Leftovers of the former move (lib/guests/app-guests-remove.js): the old German tables and settings go, the wish numbers move to gateway_wish_ref.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { migrationLeftoversRemove } from '../../layerholm/lib/guests/app-guests-remove.js';

/**
 * Create a database with the remains of the earlier move.
 * @returns {DatabaseSync}
 */
function oldDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE pforte_umzug_gast (user_id INTEGER PRIMARY KEY, pass_stand TEXT, uebertragen_am TEXT NOT NULL);
    CREATE TABLE pforte_umzug_einladung (einladung_id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL);
    CREATE TABLE pforte_umzug_wunsch (wish_id INTEGER PRIMARY KEY, ref TEXT NOT NULL UNIQUE);
    CREATE TABLE einladungen (id INTEGER PRIMARY KEY, user_id INTEGER);
    INSERT INTO pforte_umzug_wunsch VALUES (7, 'abcdefghijkl'), (9, 'mnopqrstuvwx');
    INSERT INTO settings VALUES ('gast_ort', '"pforte"'), ('pforte_umzug_zustand', '"fertig"'), ('pforte_umzug_bericht', '{}'),
    ('gast_sperre_tage', '30'), ('biz_name', '"Werkstatt"')`);
  return db;
}

test('Umzug-Reste: Tabellen und Einstellungen fallen weg, die Nummern der Wünsche wandern in gateway_wish_ref', () => {
  const db = oldDb();
  assert.deepEqual(migrationLeftoversRemove(db).sort(), ['einladungen', 'pforte_umzug_einladung', 'pforte_umzug_gast', 'pforte_umzug_wunsch']);
  const names = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name);
  assert.ok(!names.some((n) => n.startsWith('pforte_umzug') || n === 'einladungen'), 'keine Umzug-Tabelle mehr');
  assert.deepEqual(db.prepare('SELECT wish_id, ref FROM gateway_wish_ref ORDER BY wish_id').all().map((r) => [r.wish_id, r.ref]), [[7, 'abcdefghijkl'], [9, 'mnopqrstuvwx']]);
  assert.deepEqual(db.prepare('SELECT key FROM settings').all().map((r) => r.key), ['biz_name'], 'nur die Einstellungen des Umzugs sind weg');
});

test('Umzug-Reste: zweiter Lauf ändert nichts, eine neue Datenbank bekommt nur die Merk-Tabelle', () => {
  const db = oldDb();
  migrationLeftoversRemove(db);
  const before = JSON.stringify(db.prepare('SELECT * FROM gateway_wish_ref').all());
  assert.deepEqual(migrationLeftoversRemove(db), []);
  assert.equal(JSON.stringify(db.prepare('SELECT * FROM gateway_wish_ref').all()), before);
  const empty = new DatabaseSync(':memory:');
  empty.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  assert.deepEqual(migrationLeftoversRemove(empty), []);
  assert.equal(empty.prepare('SELECT COUNT(*) AS n FROM gateway_wish_ref').get().n, 0);
});

