// Gateway database: stored words that changed after schema 6 (package `logarten`). Schema 6 (the previous gateway) already has the English tables and values, but the
// counters of the hints for the owner carried German keys in `quota.key` (kind `hint`): 'bremse', 'scan_fehler', 'bremse_konto', 'viel_abruf'. They are English now
// (throttle, scan_error, throttle_account, heavy_fetch; `virus` stays). The step looks at the values, not at a version number: it is safe at every start.
// A counter that exists under both keys (the previous gateway wrote one for the same day) is added up. The way back (`valuesBack`, called by `--names-back-for`
// when the previous gateway does not know VALUES_VERSION, and by `--names-back`) writes the German keys again, so the previous gateway keeps its counters.
// VALUES_VERSION 2 (namen2): the JSON texts of the catalog and the offer (settings) and of the suggestion of a wish (column `proposal`) carry English keys
// (json-keys.js); the step looks at the keys and is safe at every start. The way back writes the German keys for a previous gateway that knows version 1 or less.
// VALUES_VERSION 3 (names-p2) also moves the words of the purposes of the wishes and the ids of the question catalog (the catalog setting and the answers of the
// wishes), through the tables of the wire (legacy/wire9.tsv, blocks purpose, catalogQuestion, catalogAnswer). The ids of a catalog the owner edited move too; a list
// in which two ids would become equal keeps its ids. The words step needs the English keys, so the way back moves the words before the keys.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { VALUES_VERSION } from '../lib/db-schema.js';
import { keysFromWire9, keysToWire9, valuesFromWire10, valuesToWire10 } from '../lib/sync-names.js';
import { catalogIdsMoved } from '../lib/legacy/catalog-ids.js';
import { JSON_KEYS, catalogMoved, jsonTextMoved, keysMoved } from '../lib/legacy/json-keys.js';

export { VALUES_VERSION };

/** VALUES_VERSION that introduced the English hint keys (a previous gateway of this version or later reads them) */
const HINT_KEYS_SINCE = 1;
/** VALUES_VERSION that introduced the English keys of the stored JSON texts */
const JSON_KEYS_SINCE = 2;
/** VALUES_VERSION that introduced the English keys in the payload of the events and the English words of the protection level */
const WIRE_WORDS_SINCE = 3;

/** quota.key of kind `hint`: German (stored by the previous gateway) to English */
export const HINT_KEYS = Object.freeze([['bremse', 'throttle'], ['scan_fehler', 'scan_error'], ['bremse_konto', 'throttle_account'], ['viel_abruf', 'heavy_fetch']]);

/**
 * Move the keys of the hint counters (the step runs in a transaction of its own).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {boolean} forward true: German to English; false: back
 * @returns {number} rows changed
 */
export function hintKeysMove(db, forward) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'quota'").get()) return 0;
  const pairs = HINT_KEYS.map(([german, english]) => (forward ? [german, english] : [english, german]));
  let changed = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const [from, to] of pairs) {
      // a counter of the same day under both keys is added up, then the old row goes
      db.prepare(`UPDATE quota SET value = value + (SELECT o.value FROM quota o WHERE o.kind = 'hint' AND o.key = ? AND o.day = quota.day)
        WHERE kind = 'hint' AND key = ? AND day IN (SELECT day FROM quota WHERE kind = 'hint' AND key = ?)`).run(from, to, from);
      db.prepare("DELETE FROM quota WHERE kind = 'hint' AND key = ? AND day IN (SELECT day FROM quota WHERE kind = 'hint' AND key = ?)").run(from, to);
      changed += Number(db.prepare("UPDATE quota SET key = ? WHERE kind = 'hint' AND key = ?").run(to, from).changes);
    }
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* already rolled back: the error e counts */ }
    throw e;
  }
  return changed;
}

/**
 * Does the table exist?
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} name
 * @returns {boolean}
 */
const hasTable = (db, name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);

/**
 * The texts of the settings catalog and offer with their keys moved.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {boolean} forward
 * @returns {number} rows changed
 */
function settingsMove(db, forward) {
  if (!hasTable(db, 'settings')) return 0;
  /** @type {Array<[string, (d: unknown) => unknown]>} */
  const settings = [['catalog', (d) => catalogMoved(d, forward)], ['offer', (d) => keysMoved(d, JSON_KEYS.offer, forward)]];
  let changed = 0;
  for (const [key, move] of settings) {
    const row = /** @type {{ value: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(key));
    const text = row && jsonTextMoved(row.value, move);
    if (text) { db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(text, key); changed += 1; }
  }
  return changed;
}

/**
 * The suggestion of every wish with its keys moved.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {boolean} forward
 * @returns {number} rows changed
 */
function proposalsMove(db, forward) {
  if (!hasTable(db, 'wishes') || !db.prepare('PRAGMA table_info(wishes)').all().some((c) => c.name === 'proposal')) return 0;
  let changed = 0;
  for (const r of db.prepare('SELECT ref, proposal FROM wishes WHERE proposal IS NOT NULL').all()) {
    const text = jsonTextMoved(r.proposal, (d) => keysMoved(d, JSON_KEYS.suggestion, forward));
    if (text) { db.prepare('UPDATE wishes SET proposal = ? WHERE ref = ?').run(text, r.ref); changed += 1; }
  }
  return changed;
}

/**
 * Move the keys of the stored JSON texts (the step runs in a transaction of its own).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {boolean} forward true: German to English; false: back
 * @returns {number} rows changed
 */
export function jsonKeysMove(db, forward) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const changed = settingsMove(db, forward) + proposalsMove(db, forward);
    db.exec('COMMIT');
    return changed;
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* already rolled back: the error e counts */ }
    throw e;
  }
}

/**
 * The payload text of every stored event with its keys moved (the text of the versions before names-p2 carries the German wire names).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {boolean} forward true: German to English; false: back
 * @returns {number} rows changed
 */
function payloadsMove(db, forward) {
  if (!hasTable(db, 'events')) return 0;
  const move = forward ? keysFromWire9 : keysToWire9;
  let changed = 0;
  for (const r of db.prepare('SELECT seq, payload FROM events').all()) {
    const text = jsonTextMoved(r.payload, move);
    if (text) { db.prepare('UPDATE events SET payload = ? WHERE seq = ?').run(text, r.seq); changed += 1; }
  }
  return changed;
}

/**
 * The level of protection in the settings with its words moved (the previous gateway knows the German words only).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {boolean} forward true: German to English; false: back
 * @returns {number} rows changed
 */
function protectionMove(db, forward) {
  if (!hasTable(db, 'settings')) return 0;
  const row = /** @type {{ value: string }|undefined} */ (db.prepare("SELECT value FROM settings WHERE key = 'protection'").get());
  if (!row) return 0;
  const moved = /** @type {{ protection: string }} */ (forward ? valuesFromWire10({ protection: row.value }) : valuesToWire10({ protection: row.value }));
  if (moved.protection === row.value) return 0;
  db.prepare("UPDATE settings SET value = ? WHERE key = 'protection'").run(moved.protection);
  return 1;
}

/**
 * The purposes of the wishes, the answers of the wishes to the catalog and the catalog setting with their words moved.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {boolean} forward true: German to English; false: back
 * @returns {number} rows changed
 */
function catalogWordsMove(db, forward) {
  let changed = 0;
  const move = forward ? valuesFromWire10 : valuesToWire10;
  const row = hasTable(db, 'settings') && /** @type {{ value: string }|undefined} */ (db.prepare("SELECT value FROM settings WHERE key = 'catalog'").get());
  const text = row && jsonTextMoved(row.value, (d) => catalogIdsMoved(d, forward));
  if (text) { db.prepare("UPDATE settings SET value = ? WHERE key = 'catalog'").run(text); changed += 1; }
  const columns = hasTable(db, 'wishes') ? db.prepare('PRAGMA table_info(wishes)').all().map((c) => c.name) : [];
  if (!columns.includes('purpose') || !columns.includes('catalog_answers')) return changed;
  for (const r of db.prepare('SELECT ref, purpose, catalog_answers FROM wishes').all()) {
    const purpose = typeof r.purpose === 'string' ? /** @type {{ purpose: string }} */ (move({ purpose: r.purpose })).purpose : r.purpose;
    const answers = jsonTextMoved(r.catalog_answers, (d) => (/** @type {{ catalog_answers: unknown }} */ (move({ catalog_answers: d }))).catalog_answers) ?? r.catalog_answers;
    if (purpose === r.purpose && answers === r.catalog_answers) continue;
    db.prepare('UPDATE wishes SET purpose = ?, catalog_answers = ? WHERE ref = ?').run(purpose, answers, r.ref);
    changed += 1;
  }
  return changed;
}

/**
 * Move the words that crossed the wire in German (payload of the events, level of protection, purposes, ids of the catalog); the step runs in a transaction of its own.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {boolean} forward true: German to English; false: back
 * @returns {number} rows changed
 */
export function wireWordsMove(db, forward) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const changed = payloadsMove(db, forward) + protectionMove(db, forward) + catalogWordsMove(db, forward);
    db.exec('COMMIT');
    return changed;
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* already rolled back: the error e counts */ }
    throw e;
  }
}

/**
 * How many counters still carry the German key (for the status line of the start).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {boolean} [back] count the English keys instead
 * @returns {number}
 */
export function hintKeysOld(db, back = false) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'quota'").get()) return 0;
  const keys = HINT_KEYS.map(([german, english]) => (back ? english : german));
  return Number(db.prepare(`SELECT COUNT(*) AS n FROM quota WHERE kind = 'hint' AND key IN (${keys.map(() => '?').join(',')})`).get(...keys)?.n);
}

/**
 * Forward at the start: German hint keys to English (idempotent).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {(line: string) => void} [log]
 * @returns {number} rows changed
 */
export function valuesForward(db, log = () => {}) {
  const n = hintKeysMove(db, true);
  if (n) log(`Datenbank der Pforte: ${n} Hinweis-Zähler tragen jetzt englische Namen.`);
  const m = jsonKeysMove(db, true);
  if (m) log(`Datenbank der Pforte: ${m} gespeicherte Texte (Katalog, Angebot, Vorschläge) tragen jetzt englische Schlüssel.`);
  const w = wireWordsMove(db, true);
  if (w) log(`Datenbank der Pforte: ${w} gespeicherte Ereignisse und Einstellungen tragen jetzt englische Wörter (Einstellungen, Wünsche, Katalog).`);
  return n + m + w;
}

/**
 * The way back for a previous gateway that does not know the English hint keys (the file must not be open elsewhere).
 * @param {string} file path of the database file
 * @param {(line: string) => void} [log]
 * @param {number} [known] VALUES_VERSION of the previous gateway: what it knows stays (0: it knows nothing of the English words)
 * @returns {number} rows changed
 */
export function valuesBack(file, log = () => {}, known = 0) {
  if (!fs.existsSync(file)) return 0;
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    const n = known < HINT_KEYS_SINCE ? hintKeysMove(db, false) : 0;
    // the words step needs the English keys of the catalog, so it runs before the keys go back
    const w = known < WIRE_WORDS_SINCE ? wireWordsMove(db, false) : 0;
    const m = known < JSON_KEYS_SINCE ? jsonKeysMove(db, false) : 0;
    if (n) log(`Datenbank der Pforte: ${n} Hinweis-Zähler zurück auf die deutschen Namen für die vorige Pforte.`);
    if (m) log(`Datenbank der Pforte: ${m} gespeicherte Texte (Katalog, Angebot, Vorschläge) zurück auf deutsche Schlüssel für die vorige Pforte.`);
    if (w) log(`Datenbank der Pforte: ${w} gespeicherte Ereignisse und Einstellungen zurück auf die deutschen Wörter für die vorige Pforte.`);
    if (n + m + w) db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    return n + m + w;
  } finally { db.close(); }
}
