// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Way-back findings bt12-2, k12-1, a12b-2: If the old and the new table sit side by side (the previous version ran on the migrated database),
// the move never discards silently. Empty or already contained: gone. Otherwise set aside with a date, hint in the setting names_aside.
// the "move needed" flag does not stay "yes" permanently afterwards (otherwise every start would make a new copy "vorher-…", k12-1).
// Control check: with the state before the change (table stays, the needed flag stays yes) these tests are red.
// Run: node --test tests/unit/names-both-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { namesMigrate, namesMigrationNeeded, namesAsideList, namesAsideDrop } from '../../layerholm/lib/db/names-migration.js';
import { tempDir } from '../../tools/temp-run.mjs';

const FIXTURE = path.join(import.meta.dirname, '..', 'fixtures', 'old-state', 'names-old.db');

/**
 * Database after the move, then as the previous version leaves it: old tables empty next to the new ones.
 * @returns {DatabaseSync}
 */
function migratedWithOldBeside() {
  const dir = tempDir('lh-both-');
  const file = path.join(dir, 'layerholm.db');
  fs.copyFileSync(FIXTURE, file);
  const db = new DatabaseSync(file);
  namesMigrate(db);
  for (const [old, now] of [['sorte_tags', 'sort_tags'], ['rechnungsnummern_vergeben', 'invoice_numbers_issued'], ['pforte_gaeste', 'gateway_guests']]) {
    db.exec(`CREATE TABLE "${old}" AS SELECT * FROM "${now}" WHERE 0`);
  }
  return db;
}

/**
 * Text of the log lines that fn writes.
 * @param {() => void} fn
 * @returns {string}
 */
function logOf(fn) {
  const lines = [];
  const real = console.log;
  /** Collect a line. @param {...any} a parts of the line @returns {void} */
  console.log = function collect(...a) { lines.push(a.join(' ')); };
  try { fn(); } finally { console.log = real; }
  return lines.join('\n');
}

test('beide Tabellen da, die alte leer: sie fällt weg, „nötig“ ist nicht ja', () => {
  const db = migratedWithOldBeside();
  assert.equal(namesMigrationNeeded(db), false, 'alte leere Tabellen neben neuen lösen keinen Umzug mit Kopie aus');
  const done = namesMigrate(db);
  assert.deepEqual(done.aside, []);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('sorte_tags','rechnungsnummern_vergeben','pforte_gaeste')").get().n, 0);
  assert.ok(db.prepare('SELECT COUNT(*) AS n FROM sort_tags').get().n > 0, 'neue Tabelle unberührt');
});

test('beide da, die alte mit eigenen Zeilen: beiseitegelegt, nichts verloren, Hinweis gespeichert', () => {
  const db = migratedWithOldBeside();
  db.exec("INSERT INTO rechnungsnummern_vergeben (no, issued_at) VALUES ('R-2026-9999', '2026-12-15')");
  const before = db.prepare('SELECT COUNT(*) AS n FROM invoice_numbers_issued').get().n;
  let done;
  const log = logOf(() => { done = namesMigrate(db); });
  assert.equal(done.aside.length, 1);
  assert.equal(done.aside[0].table, 'rechnungsnummern_vergeben');
  assert.equal(done.aside[0].rows, 1);
  assert.match(log, /WARNUNG: Alte Tabelle „rechnungsnummern_vergeben“ hat 1 Zeile/);
  const to = done.aside[0].to;
  assert.match(to, /^rechnungsnummern_vergeben_aside_\d{8}$/);
  assert.equal(db.prepare(`SELECT no FROM "${to}"`).get().no, 'R-2026-9999', 'Zeile liegt unverändert beiseite');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM invoice_numbers_issued').get().n, before, 'neue Tabelle unverändert');
  assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'rechnungsnummern_vergeben'").get(), undefined, 'alter Name frei');
  assert.deepEqual(namesAsideList(db).map((e) => e.to), [to], 'Einstellung names_aside nennt sie');
  assert.equal(namesMigrationNeeded(db), false);
  assert.deepEqual(namesMigrate(db).aside, [], 'zweiter Lauf ändert nichts');
  assert.equal(namesAsideDrop(db), 1);
  assert.deepEqual(namesAsideList(db), []);
  assert.equal(db.prepare('SELECT 1 FROM sqlite_master WHERE name = ?').get(to), undefined, 'nach dem Löschen weg');
});

test('beide da, die alte ein Teil der neuen: weg ohne Hinweis', () => {
  const db = migratedWithOldBeside();
  db.exec('INSERT INTO sorte_tags SELECT * FROM sort_tags LIMIT 1');
  assert.deepEqual(namesMigrate(db).aside, []);
  assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'sorte_tags'").get(), undefined);
});

test('Einstellung neu und alt mit verschiedenen Werten: neuer gilt, alter steht im Protokoll, geheime nicht', () => {
  const db = migratedWithOldBeside();
  db.exec("UPDATE settings SET value = '\"neu\"' WHERE key = 'guest_customers'");
  db.exec("INSERT INTO settings (key, value) VALUES ('gast_kunden', '\"rueckweg-wert\"')");
  const secret = JSON.stringify({ an: true, schluessel: 'GEHEIM-ABC' });
  db.exec("INSERT OR REPLACE INTO settings (key, value) VALUES ('backup_encryption', '" + secret + "')");
  db.exec("INSERT INTO settings (key, value) VALUES ('sicherung_verschluesselung', '" + secret.replace('GEHEIM-ABC', 'GEHEIM-XYZ') + "')");
  const log = logOf(() => namesMigrate(db));
  assert.match(log, /„guest_customers“ steht neu und alt \(gast_kunden\).*rueckweg-wert/);
  assert.match(log, /„backup_encryption“ steht neu und alt/);
  assert.doesNotMatch(log, /GEHEIM/, 'Schlüssel nie im Protokoll');
  assert.equal(db.prepare("SELECT value FROM settings WHERE key = 'guest_customers'").get().value, '"neu"');
  assert.equal(db.prepare("SELECT 1 FROM settings WHERE key = 'gast_kunden'").get(), undefined);
});
