// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// R32 stage 2: The switch to the English names (lib/db/names-migration.js) never aborts in the middle.
// Abort by an error after every possible sub-step and abort by process end in the middle of the transaction: afterwards the
// database looks as before (schema, rows, version), the next run migrates cleanly and another one changes nothing.
// Control check: without a transaction (sub-steps committed individually) the state after the abort would be half migrated – see the last test.
// Run: node --test tests/unit/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { namesMigrate, namesMigrationNeeded, oldTableName, oldColumnName, TABLE_RENAMES, COLUMN_RENAMES, SETTING_RENAMES } from '../../layerholm/lib/db/names-migration.js';
import { tempDir } from '../../tools/temp-run.mjs';

const FIXTURE = path.join(import.meta.dirname, '..', 'fixtures', 'old-state', 'names-old.db');
const MODULE = pathToFileURL(path.join(import.meta.dirname, '..', '..', 'layerholm', 'lib', 'db', 'names-migration.js')).href;

/**
 * Copy of the fixture in a fresh folder.
 * @returns {string} path of the copy
 */
function copyOf() {
  const dir = tempDir('lh-nm-');
  const file = path.join(dir, 'layerholm.db');
  fs.copyFileSync(FIXTURE, file);
  return file;
}

/**
 * Fingerprint of the database: schema, all rows, version.
 * @param {string} file database file
 * @returns {string}
 */
function fingerprint(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const hash = crypto.createHash('sha256');
    for (const o of db.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all()) {
      hash.update(`${o.type}|${o.name}|${o.sql}\n`);
      hash.update(o.type === 'table' ? JSON.stringify(db.prepare(`SELECT * FROM "${o.name}"`).all()) : '');
    }
    hash.update(`v${db.prepare('PRAGMA user_version').get().user_version}`);
    return hash.digest('hex');
  } finally { db.close(); }
}

/** Counter of the sub-steps */
const counter = { n: 0 };
/** Count a sub-step. @returns {void} */
function count() { counter.n++; }

/**
 * Count the sub-steps of a complete run.
 * @returns {number}
 */
function stepCount() {
  const db = new DatabaseSync(copyOf());
  counter.n = 0;
  namesMigrate(db, { step: count });
  db.close();
  return counter.n;
}

/**
 * Checkpoint that throws an error on the n-th call.
 * @param {number} stop number of the sub-step
 * @returns {() => void}
 */
function failAt(stop) {
  let n = 0;
  /** Checkpoint. @returns {void} */
  return function step() {
    if (++n === stop) throw new Error('Abbruch');
  };
}

test('Tabellen, Spalten und Schlüssel: je Eintrag ein eigener neuer Name, englisch gebaut', () => {
  const news = [...Object.values(TABLE_RENAMES), ...Object.values(SETTING_RENAMES)];
  assert.equal(new Set(news).size, news.length, 'keine zwei alten Namen auf denselben neuen');
  for (const n of Object.keys(TABLE_RENAMES)) assert.ok(!news.includes(n), `${n} ist kein neuer Name`);
  assert.equal(oldTableName('gateway_guests'), 'pforte_gaeste');
  assert.equal(oldTableName('spools'), 'spools');
  assert.equal(oldColumnName('users', 'blocked_at'), 'gesperrt_at');
  assert.equal(oldColumnName('users', 'name'), 'name');
  assert.ok(Object.keys(COLUMN_RENAMES).length >= 9);
});

test('Abbruch durch einen Fehler nach jedem Teilschritt: Datenbank bleibt wie vorher, der nächste Lauf gelingt', () => {
  const steps = stepCount();
  assert.ok(steps >= 20, `genug Teilschritte (${steps})`);
  for (let stop = 1; stop <= steps; stop++) {
    const file = copyOf();
    const before = fingerprint(file);
    const db = new DatabaseSync(file);
    assert.throws(() => namesMigrate(db, { step: failAt(stop) }), /Abbruch/);
    assert.ok(namesMigrationNeeded(db), `nach Abbruch bei ${stop} noch alte Namen`);
    db.close();
    assert.equal(fingerprint(file), before, `Abbruch bei Schritt ${stop}: alles wie vorher`);
    const again = new DatabaseSync(file);
    namesMigrate(again);
    assert.ok(!namesMigrationNeeded(again), 'nächster Lauf zieht vollständig um');
    again.close();
  }
});

test('Prozessende mitten in der Transaktion: beim nächsten Öffnen ist alles wie vorher, dann gelingt der Lauf', () => {
  const file = copyOf();
  const before = fingerprint(file);
  const code = `import { DatabaseSync } from 'node:sqlite'; import { namesMigrate } from ${JSON.stringify(MODULE)};
    const db = new DatabaseSync(${JSON.stringify(file)}); let n = 0; namesMigrate(db, { step() { if (++n === 12) process.exit(7); } });`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { timeout: 300000, encoding: 'utf8' });
  assert.equal(r.status, 7, `Kindprozess endete mitten im Umstieg (${r.stderr})`);
  assert.equal(fingerprint(file), before, 'nach hartem Abbruch: Stand wie vorher (kein halber Umzug)');
  const db = new DatabaseSync(file);
  const done = namesMigrate(db);
  const have = new DatabaseSync(FIXTURE, { readOnly: true });
  const present = Object.keys(TABLE_RENAMES).filter((t) => have.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t)).length;
  have.close();
  assert.equal(done.tables, present, 'alle Tabellen der Vorlage beim zweiten Anlauf umgezogen (die Dateiliste und die Löschmarken legt erst die Pforte an)');
  assert.deepEqual(namesMigrate(db), { settings: 0, tables: 0, columns: 0, aside: [], values: 0 }, 'Wiederholung ändert nichts');
  db.close();
  const sameAgain = fingerprint(file);
  const db2 = new DatabaseSync(file); namesMigrate(db2); db2.close();
  assert.equal(fingerprint(file), sameAgain, 'dritter Lauf: Abdruck gleich');
});

test('Gegenprobe: ohne Transaktion bliebe nach dem Abbruch ein halber Stand', () => {
  const file = copyOf();
  const before = fingerprint(file);
  const db = new DatabaseSync(file);
  db.exec('ALTER TABLE zubehoer_bestand RENAME TO accessory_stock'); // sub-step without an enclosing transaction
  db.close();
  assert.notEqual(fingerprint(file), before, 'halber Stand ist erkennbar');
  const again = new DatabaseSync(file);
  namesMigrate(again); // the next run also finishes a half state (every step checks old and new)
  assert.ok(!namesMigrationNeeded(again));
  again.close();
});
