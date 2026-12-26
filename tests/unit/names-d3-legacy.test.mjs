// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// D3 (field names, wave 3): 24 columns of the wishes and their messages get English names (NAMES_VERSION 7): wishes (20: guest, seen, colours, purpose, date,
// pickup, appointment, photo, gateway links), wish_messages.von/pforte_id, wish_images.pforte_id/message_pforte_id.
// Parts: the names and their SINCE steps, the move of an old database with all columns filled (also through setupSchema and the modules that make the gateway
// columns later: no empty second column, R2), the stored words that hang on a renamed column (VALUE_RENAMES is keyed by the new name), the way back by steps
// (version 6, and the old words on the way to a version before E1b3), the index of the gateway number, the creation texts and the LIESMICH list of the export.
// The full way back against the real previous version: tests/rollback-d3-real-old-test.mjs.
// Counter-checks are named in each test (what has to be red without the change). Run: node --test tests/unit/names-d3-legacy.test.mjs
import scenario from 'node:test';
import check from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { NAMES_VERSION, COLUMN_RENAMES, COLUMN_SINCE, oldColumnName, newColumnName } from '../../layerholm/lib/db/names-migration.js';
import { stepsBack, stepsBackList } from '../../layerholm/lib/db/names-steps.js';
import { VALUE_RENAMES, newValue, oldValue, valuesRename } from '../../layerholm/lib/db/values-migration.js';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createStockWorkshopTables } from '../../layerholm/lib/inventory/stock-workshop-tables.js';
import { createGatewayWishes } from '../../layerholm/lib/gateway/gateway-wishes.js';
import { renamedLines } from '../../layerholm/lib/backup/data-export.js';
import { D3_LIST, D3_GATEWAY_ONLY, d3Names, oldDb } from '../legacy/d3-columns.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

const FIXTURE = path.join(import.meta.dirname, '..', 'fixtures', 'old-state', 'names-old.db');
const LIB = path.join(import.meta.dirname, '..', '..', 'layerholm', 'lib');

/** The 24 columns: table → old name → new name */
const D3 = Object.freeze(d3Names());
/** Discard the message. @returns {void} */
function nothing() { /* not needed */ }

/**
 * Column names of a table.
 * @param {DatabaseSync} db database
 * @param {string} table table
 * @returns {string[]}
 */
const columns = (db, table) => db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => String(c.name));

/**
 * The 24 columns as text, rows in id order (the same under old and new names), for a checksum.
 * @param {DatabaseSync} db database
 * @param {boolean} fresh new column names
 * @returns {string}
 */
function snapshot(db, fresh) {
  return Object.entries(D3).map(([table, map]) => {
    const cols = Object.entries(map).map(([old, now]) => `"${fresh ? now : old}"`).join(', ');
    return JSON.stringify(db.prepare(`SELECT ${cols} FROM "${table}" ORDER BY id`).all().map((r) => Object.values(r)));
  }).join('\n');
}

scenario('the 24 names are in the rename tables and carry NAMES_VERSION 7 (Gegenprobe: an entry without SINCE would count from version 1)', () => {
  check.ok(NAMES_VERSION >= 7);
  let n = 0;
  for (const [table, map] of Object.entries(D3)) {
    for (const [old, now] of Object.entries(map)) {
      n++;
      check.equal(/** @type {any} */ (COLUMN_RENAMES)[table][old], now, `${table}.${old}`);
      check.equal(/** @type {any} */ (COLUMN_SINCE)[table][old], 7, `${table}.${old} since 7`);
      check.equal(oldColumnName(table, now), old);
      check.equal(newColumnName(table, old), now);
    }
  }
  check.equal(n, 24);
  check.equal(D3_LIST.length, 24);
});

scenario('an old database with all 24 columns filled moves and holds the same rows; the second run, setupSchema and the modules leave no empty old column (R2)', () => {
  const db = oldDb();
  const before = snapshot(db, false);
  check.ok(before.includes('abcdefghijkl') && before.includes('Klingeln') && before.includes('img0000000000001') && before.includes('werkstatt'), 'the fixture is filled');
  setupSchema(db); // what the server does at start: the move first, then the creation texts
  const afterSchema = snapshot(db, true);
  // the stored words of four columns move with the column (guest_hint, appointment_by/state, sender): the rest is byte-equal
  check.equal(afterSchema, before.replace('"antwort"', '"answer"').replace('"gast"', '"guest"').replace('"vorgeschlagen"', '"proposed"')
    .replace('"werkstatt"', '"workshop"').replace('"gast"', '"guest"').replace('"deko"', '"decor"').replace('{\\"titel\\"', '{\\"title\\"'),
    'same rows, the words in English (the JSON key of gateway_sent since step p2 = 14)');
  createStockWorkshopTables(db); // the module tables, as the server makes them next
  createGatewayWishes({ db, gateway: () => null, notify: nothing, log: nothing }).onDeleted('zzzzzzzzzzzz'); // the gateway columns
  for (const [table, map] of Object.entries(D3)) {
    for (const [old, now] of Object.entries(map)) {
      check.ok(columns(db, table).includes(now), `${table}.${now} exists`);
      check.ok(!columns(db, table).includes(old), `${table}.${old} is gone and not made again by a creation text or a gateway module`);
    }
  }
  check.equal(snapshot(db, true), afterSchema, 'the modules change no value');
  setupSchema(db);
  check.equal(snapshot(db, true), afterSchema, 'the second start changes nothing');
  check.equal(Number(db.prepare('PRAGMA user_version').get()?.user_version), NAMES_VERSION);
  db.close();
});

scenario('the unique index on the gateway number follows the column (the index keeps its name)', () => {
  const db = oldDb();
  setupSchema(db);
  const index = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'wishes_pforte_ref'").get();
  check.match(String(index?.sql), /UNIQUE/);
  check.match(String(index?.sql), /gateway_ref/);
  check.doesNotMatch(String(index?.sql), /wishes\("?pforte_ref/);
  const copy = 'INSERT INTO wishes (user_id, user_name, title, status, created_at, updated_at, gateway_ref) '
    + 'SELECT user_id, user_name, title, status, created_at, updated_at, gateway_ref FROM wishes';
  check.throws(() => db.exec(copy), /UNIQUE/);
  db.close();
});

scenario('a gateway column that is not there yet is not made by the move (R2: a database that never ran the gateway has no empty column)', () => {
  const file = path.join(tempDir('lh-d3-'), 'layerholm.db');
  fs.copyFileSync(FIXTURE, file);
  const db = new DatabaseSync(file);
  setupSchema(db);
  const names = columns(db, 'wishes');
  for (const entry of D3_GATEWAY_ONLY) {
    const [path2, now] = entry.split('=');
    check.ok(!names.includes(now) && !names.includes(path2.split('.')[1]), `${now} is not made before the gateway runs`);
  }
  check.ok(names.includes('purpose') && names.includes('guest_read_until') && names.includes('seen'), 'the stock columns moved');
  db.close();
});

scenario('the creation texts use the new names (Gegenprobe: the scan finds an old name that is put back into a text)', () => {
  const files = ['inventory/stock-workshop-tables.js', 'gateway/gateway-wishes.js', 'guests/wish-images.js', 'gateway/gateway-images.js'];
  const old = D3_LIST.map((e) => e.split('=')[0].split('.')[1]).filter((n) => n !== 'von');
  /** Old names that a text still uses as a word in a quoted text or column list. @param {string} text @returns {string[]} */
  const found = (text) => old.filter((n) => new RegExp(`['\`( ,]${n}['\`) ,]`).test(text.replace(/^\s*(\/?\*.*)$/gm, '').replace(/\/\/.*$/gm, '')));
  for (const f of files) check.deepEqual(found(fs.readFileSync(path.join(LIB, f), 'utf8')), [], `${f} names an old column`);
  check.deepEqual(found("db.exec(`ALTER TABLE wishes ADD COLUMN pforte_ref TEXT`)").length > 0, true, 'Gegenprobe: the scan sees a put-back name');
  check.ok(!/\bvon TEXT NOT NULL/.test(fs.readFileSync(path.join(LIB, 'inventory/stock-workshop-tables.js'), 'utf8')), 'wish_messages is made with sender');
});

scenario('VALUE_RENAMES is keyed by the new column names and moves the stored words with the column (Gegenprobe: a key under the old name moves nothing)', () => {
  check.deepEqual(Object.keys(VALUE_RENAMES.wishes).filter((k) => ['guest_hint', 'appointment_by', 'appointment_state'].includes(k)).sort(),
    ['appointment_by', 'appointment_state', 'guest_hint']);
  check.deepEqual(Object.keys(VALUE_RENAMES.wish_messages).sort(), ['kind', 'sender']);
  check.equal(newValue('wishes', 'guest_hint', 'beides'), 'both');
  check.equal(newValue('wish_messages', 'sender', 'werkstatt'), 'workshop');
  check.equal(oldValue('wishes', 'appointment_state', 'confirmed'), 'bestaetigt');
  check.equal(newValue('wishes', 'gast_hinweis', 'beides'), 'beides', 'Gegenprobe: under the old column name no word moves');
  const db = oldDb();
  setupSchema(db);
  check.equal(db.prepare('SELECT guest_hint AS v FROM wishes').get()?.v, 'answer');
  check.equal(db.prepare('SELECT appointment_by AS v FROM wishes').get()?.v, 'guest');
  check.equal(db.prepare('SELECT appointment_state AS v FROM wishes').get()?.v, 'proposed');
  check.deepEqual(db.prepare('SELECT sender AS v FROM wish_messages ORDER BY id').all().map((r) => r.v), ['workshop', 'guest']);
  db.close();
});

scenario('the way back: to version 6 the 24 columns get their old names and the same rows, to version 7 nothing (Gegenprobe: without SINCE the list is empty)', () => {
  const db = oldDb();
  setupSchema(db);
  const rows = snapshot(db, true);
  check.deepEqual(stepsBackList(db, 7).filter((s) => s.kind === 'column' && /** @type {any} */ (D3)[s.table]?.[s.to] === s.from), [], 'version 7 knows them');
  const steps = stepsBackList(db, 6).filter((s) => s.kind === 'column' && D3[s.table]?.[s.to] === s.from).map((s) => `${s.table}.${s.from}→${s.to}`).sort();
  const expected = Object.entries(D3).flatMap(([t, m]) => Object.entries(m).map(([old, now]) => `${t}.${now}→${old}`)).sort();
  check.deepEqual(steps, expected);
  const noSince = /** @type {any} */ ({ version: 7, tables: {}, columns: COLUMN_RENAMES, settings: {}, tableSince: {}, columnSince: {}, settingSince: {} });
  check.deepEqual(stepsBackList(db, 6, noSince), [], 'Gegenprobe: without the SINCE entries the way back would see nothing to do');
  db.exec('BEGIN');
  stepsBack(db, 6);
  db.exec('COMMIT');
  for (const [table, map] of Object.entries(D3)) for (const [old, now] of Object.entries(map)) {
    check.ok(columns(db, table).includes(old) && !columns(db, table).includes(now), `${table}.${old} is back`);
  }
  check.equal(snapshot(db, false), rows, 'same rows under the old names (the words stay English: version 6 reads them)');
  check.deepEqual(stepsBackList(db, 6), [], 'a second run finds nothing');
  check.match(String(db.prepare("SELECT sql FROM sqlite_master WHERE name = 'wishes_pforte_ref'").get()?.sql), /pforte_ref/, 'the index names the old column again');
  db.close();
});

scenario('the way back to a version before the English words turns the stored words back first, then the names (Gegenprobe: names first leaves the words English)', () => {
  const db = oldDb();
  setupSchema(db);
  db.exec('BEGIN');
  valuesRename(db, () => undefined, true, 1);
  stepsBack(db, 1);
  db.exec('COMMIT');
  check.equal(db.prepare('SELECT gast_hinweis AS v FROM wishes').get()?.v, 'antwort');
  check.equal(db.prepare('SELECT termin_von AS v FROM wishes').get()?.v, 'gast');
  check.deepEqual(db.prepare('SELECT von AS v FROM wish_messages ORDER BY id').all().map((r) => r.v), ['werkstatt', 'gast']);
  db.close();
  const wrong = oldDb();
  setupSchema(wrong);
  wrong.exec('BEGIN');
  stepsBack(wrong, 1);
  valuesRename(wrong, () => undefined, true, 1);
  wrong.exec('COMMIT');
  check.equal(wrong.prepare('SELECT gast_hinweis AS v FROM wishes').get()?.v, 'answer', 'Gegenprobe: renamed first, the words are not found under the new key');
  wrong.close();
});

scenario('export: the LIESMICH lists the columns alt → neu without further upkeep', () => {
  const lines = renamedLines();
  for (const entry of D3_LIST) {
    const [path3, now] = entry.split('=');
    const [table, old] = path3.split('.');
    if (table === 'wish_images') continue; // the export has no sheet for the photo list
    check.ok(lines.some((l) => l.endsWith(`Spalte ${old} → ${now}`)), `${table}.${old} → ${now} is listed`);
  }
});
