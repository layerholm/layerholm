// german-all: allow legacy names (this file is the table of the old German stored values that the migration turns into English; the old words are its data)
// Database › stored values (E1b3): enumerated values in the app database are English (spools.status 'new' | 'opened' | 'empty', …).
// An installation with the old German values moves on start, inside the one names transaction (lib/db/names-migration.js, NAMES_VERSION 3):
// UPDATE per column from VALUE_RENAMES, and the column DEFAULTs in the stored table definitions follow (a new row without a value must not get the old word).
// The step is idempotent: it looks at the values, not at the version, so it also runs after an old backup is restored (lib/db/trash.js).
// Free text is never touched; only columns listed here. Going back: lib/db/names-rollback.js restores the copy made before the move
// (rows carried over from the running database pass through oldValue).
// Since NAMES_VERSION 3 (F3) the document types of the receipts are English as well: invoices.type, the field `type` inside the frozen document
// invoices.data and the `kind` of the mail templates (setting mail_templates). Each entry has the NAMES_VERSION that introduced it (VALUE_SINCE):
// the way back to a version that already reads the English words of an earlier step turns back only the later steps.
// Nothing that is stored with a checksum is touched: the archive hashes (receipt_archive_files.hash) are taken over the PDF bytes that are made from
// the frozen document, and a PDF does not carry the type word (test in tests/unit/invoice-types-legacy.test.mjs). The words inside JSON text: values-json.js.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { legacyValues } from '../../shared/legacy-files.js';
import { INVOICE_TYPES, JSON_FIELD, TYPES_SINCE, fieldParts, fieldTextMoved, jsonParts, jsonTextMap, reversed } from './values-json.js';

/** Names version that introduced the first English values (E1b3) */
const VALUES_SINCE = 2;

/** History of the value renames as data (lib/db/legacy/values-history.json): table → column → old value → new value, and the version of each column */
const HISTORY = JSON.parse(fs.readFileSync(new URL('./legacy/values-history.json', import.meta.url), 'utf8'));
/** Column values old → new, per table (new names) and column */
const VALUE_BASE = HISTORY.values;

/** Stored-value renames of the packages of the English-names work (layerholm/legacy/values-p<N>.json, merged by shared/legacy-files.js) */
const EXTRA_ALL = legacyValues(fileURLToPath(new URL('../../legacy/', import.meta.url)));
/** The entries of one column that hold a plain word */
const EXTRA = EXTRA_ALL.filter((e) => !e.field && !e.prefix);
/** The entries whose word may be followed by ": text" (the entry says `prefix`) */
const EXTRA_PREFIX = EXTRA_ALL.filter((e) => e.prefix);
/** The entries whose words sit in a field of JSON text inside the column (the entry names that `field`) */
const EXTRA_FIELDS = EXTRA_ALL.filter((e) => e.field);

/**
 * Table → column → word map of this file plus the extra entries; several entries for one column add their words (no entry replaces another one).
 * @returns {Record<string, Record<string, Record<string, string>>>}
 */
function mapsMerged() {
  const out = Object.fromEntries(Object.entries(VALUE_BASE).map(([t, cols]) => [t, { ...cols }]));
  for (const e of EXTRA) (out[e.table] ||= {})[e.column] = { ...out[e.table][e.column], ...e.map };
  return out;
}

/**
 * Version per column (the first step that moved words of it) and per old word of the extra entries (a later step may add words to a column).
 * @returns {{ columns: Record<string, Record<string, number>>, words: Record<string, number> }}
 */
function versionsMerged() {
  const columns = Object.fromEntries(Object.entries(HISTORY.since).map(([t, cols]) => [t, { .../** @type {Record<string, number>} */ (cols) }]));
  const words = /** @type {Record<string, number>} */ ({});
  for (const e of EXTRA) {
    const known = (columns[e.table] ||= {})[e.column] ?? (VALUE_BASE[e.table]?.[e.column] ? VALUES_SINCE : e.step);
    columns[e.table][e.column] = Math.min(known, e.step);
    for (const old of Object.keys(e.map)) words[`${e.table}.${e.column}.${old}`] = e.step;
  }
  return { columns, words };
}

export const VALUE_RENAMES = Object.freeze(mapsMerged());

const VERSIONS = versionsMerged();

/** NAMES_VERSION that introduced a column's values (default: the first English values, E1b3) */
export const VALUE_SINCE = Object.freeze(VERSIONS.columns);

/**
 * NAMES_VERSION that introduced the English word for one old value.
 * @param {string} table table (new name)
 * @param {string} column column
 * @param {string} old old value
 * @returns {number}
 */
function sinceOf(table, column, old) {
  return VERSIONS.words[`${table}.${column}.${old}`] ?? VALUE_SINCE[table]?.[column] ?? VALUES_SINCE;
}

/**
 * Is this the column that holds the frozen receipt as JSON text?
 * @param {string} table table (new name)
 * @param {string} column column
 * @returns {boolean}
 */
function isReceiptText(table, column) {
  return table === JSON_FIELD.table && column === JSON_FIELD.column;
}

/** Reverse map new → old for one column */
const REVERSE = Object.freeze(Object.fromEntries(Object.entries(VALUE_RENAMES).map(([table, cols]) => [table,
  Object.fromEntries(Object.entries(cols).map(([col, map]) => [col, Object.fromEntries(Object.entries(map).map(([old, now]) => [now, old]))]))])));

/**
 * Pick the mapping of one column.
 * @param {Record<string, any>} source VALUE_RENAMES or REVERSE
 * @param {string} table table (new name)
 * @param {string} column column
 * @returns {Record<string, string>|undefined}
 */
function mapOf(source, table, column) {
  return Object.hasOwn(source, table) && Object.hasOwn(source[table], column) ? source[table][column] : undefined;
}

/**
 * Way back for one column: new → old, only the words whose step is above the version that reads the result.
 * @param {string} table table (new name)
 * @param {string} column column
 * @param {number} known NAMES_VERSION of that version
 * @returns {Record<string, string>|undefined} undefined when nothing of this column goes back
 */
function backMap(table, column, known) {
  const full = mapOf(REVERSE, table, column);
  if (!full) return undefined;
  const wanted = Object.entries(full).filter(([, old]) => sinceOf(table, column, old) > known);
  return wanted.length ? Object.fromEntries(wanted) : undefined;
}

/**
 * New value for an old one (rows from a trash entry or a package written before E1b3); anything else stays.
 * @param {string} table table (new name)
 * @param {string} column column
 * @param {unknown} value stored value
 * @returns {unknown}
 */
export function newValue(table, column, value) {
  if (isReceiptText(table, column)) return jsonTextMap(value, JSON_FIELD.field, INVOICE_TYPES);
  const inside = EXTRA_FIELDS.find((e) => e.table === table && e.column === column);
  if (inside) return fieldTextMoved(value, String(inside.field), inside.map, inside.list) ?? value;
  const front = EXTRA_PREFIX.find((e) => e.table === table && e.column === column);
  const moved = front && prefixMoved(value, front.map);
  if (moved !== undefined) return moved;
  const map = mapOf(VALUE_RENAMES, table, column);
  return map && typeof value === 'string' && Object.hasOwn(map, value) ? map[value] : value;
}

/**
 * Old value for a new one (rows that go back into a copy for the previous version).
 * @param {string} table table (new name)
 * @param {string} column column
 * @param {unknown} value stored value
 * @param {number} [known] NAMES_VERSION of the version that reads the result: words it already knows stay (0: everything goes back)
 * @returns {unknown}
 */
export function oldValue(table, column, value, known = 0) {
  if (isReceiptText(table, column)) return TYPES_SINCE > known ? jsonTextMap(value, JSON_FIELD.field, reversed(INVOICE_TYPES)) : value;
  const inside = EXTRA_FIELDS.find((e) => e.table === table && e.column === column && e.step > known);
  if (inside) return fieldTextMoved(value, String(inside.field), reversed(inside.map), inside.list) ?? value;
  const front = EXTRA_PREFIX.find((e) => e.table === table && e.column === column && e.step > known);
  const moved = front && prefixMoved(value, reversed(front.map));
  if (moved !== undefined) return moved;
  const map = backMap(table, column, known);
  return map && typeof value === 'string' && Object.hasOwn(map, value) ? map[value] : value;
}

/**
 * Columns of a table in this database.
 * @param {import('../core/types.js').Db} db
 * @param {string} table
 * @returns {Set<string>} empty when the table does not exist
 */
function columnsOf(db, table) {
  return new Set(db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => c.name));
}

/**
 * Every listed column that exists here: [table, column, old → new] (new → old with back).
 * @param {import('../core/types.js').Db} db
 * @param {boolean} [back] the way back: every map reversed
 * @param {number} [known] with back: NAMES_VERSION of the version that reads the result; steps up to it stay
 * @returns {Array<[string, string, Record<string, string>]>}
 */
function present(db, back = false, known = 0) {
  const out = /** @type {Array<[string, string, Record<string, string>]>} */ ([]);
  for (const [table, cols] of Object.entries(VALUE_RENAMES)) {
    const have = columnsOf(db, table);
    const wanted = Object.entries(cols).map(([column, forward]) => /** @type {const} */ ([column, back ? backMap(table, column, known) : forward]));
    for (const [column, map] of wanted.filter(([column, map]) => have.has(column) && map)) out.push([table, column, /** @type {Record<string, string>} */ (map)]);
  }
  return out;
}

/**
 * The word in front of ": text" (or the whole value) moved by the map; undefined when nothing changes.
 * @param {unknown} value stored value
 * @param {Record<string, string>} map word -> word
 * @returns {string|undefined}
 */
function prefixMoved(value, map) {
  if (typeof value !== 'string') return undefined;
  const [word] = value.split(':', 1);
  return Object.hasOwn(map, word) ? map[word] + value.slice(word.length) : undefined;
}

/**
 * Parts for the columns whose words may carry a text after a colon.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back
 * @param {number} known with back: NAMES_VERSION of the version that reads the result
 * @returns {Array<{ needed: () => boolean, run: () => number }>}
 */
function prefixParts(db, back, known) {
  const here = EXTRA_PREFIX.filter((e) => (!back || e.step > known) && columnsOf(db, e.table).has(e.column));
  return here.flatMap((e) => Object.entries(back ? reversed(e.map) : e.map).map(([from, to]) => {
    const where = `"${e.column}" = ? OR "${e.column}" LIKE ? || ':%'`;
    return { needed: () => !!db.prepare(`SELECT 1 FROM "${e.table}" WHERE ${where} LIMIT 1`).get(from, from),
      run: () => Number(db.prepare(`UPDATE "${e.table}" SET "${e.column}" = ? || substr("${e.column}", ?) WHERE ${where}`).run(to, from.length + 1, from, from).changes) };
  }));
}

/**
 * A reason an older version wrote with a dash. Only forward: it is not a second word of the map, the way back writes the newer wording with a comma.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back
 * @returns {Array<{ needed: () => boolean, run: () => number }>}
 */
function spellingParts(db, back) {
  if (back || !columnsOf(db, 'empty_spool_log').has('reason')) return [];
  const old = 'Refill aufgebraucht – Spule wieder frei';
  return [{ needed: () => !!db.prepare('SELECT 1 FROM empty_spool_log WHERE reason = ? LIMIT 1').get(old),
    run: () => Number(db.prepare("UPDATE empty_spool_log SET reason = 'refill_used_up' WHERE reason = ?").run(old).changes) }];
}

/**
 * All parts that move words inside JSON text: the fixed ones (values-json.js) and the entries of the legacy files with a `field`.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back
 * @param {number} known with back: NAMES_VERSION of the version that reads the result
 * @returns {Array<{ needed: () => boolean, run: () => number }>}
 */
function jsonPartsAll(db, back, known) {
  return [...jsonParts(db, back, known), ...fieldParts(db, EXTRA_FIELDS, back, known), ...prefixParts(db, back, known), ...spellingParts(db, back)];
}

/**
 * Does the database still hold an old value in a listed column (with back: a new value)?
 * @param {import('../core/types.js').Db} db
 * @param {boolean} [back] look for new values (the previous version reads only the old ones)
 * @param {number} [known] with back: NAMES_VERSION of the previous version; the words of its own steps do not count
 * @returns {boolean}
 */
export function valuesMigrationNeeded(db, back = false, known = 0) {
  return present(db, back, known).some(([table, column, map]) => {
    const marks = Object.keys(map).map(() => '?').join(',');
    return !!db.prepare(`SELECT 1 FROM "${table}" WHERE "${column}" IN (${marks}) LIMIT 1`).get(...Object.keys(map));
  }) || jsonPartsAll(db, back, known).some((p) => p.needed());
}

/**
 * Move the values of every listed column to the English words (with back: to the German words). Runs in the transaction of the caller.
 * @param {import('../core/types.js').Db} db
 * @param {() => void} [step] checkpoint after each column (tests abort here)
 * @param {boolean} [back] the way back to a version that reads the German values
 * @param {number} [known] with back: NAMES_VERSION of that version (2: only the steps after E1b3 go back, the document types)
 * @returns {number} rows changed
 */
export function valuesRename(db, step = () => {}, back = false, known = 0) {
  let n = 0;
  for (const [table, column, map] of present(db, back, known)) {
    for (const [old, now] of Object.entries(map)) n += Number(db.prepare(`UPDATE "${table}" SET "${column}" = ? WHERE "${column}" = ?`).run(now, old).changes);
    step();
  }
  for (const part of jsonPartsAll(db, back, known)) { n += part.run(); step(); }
  return n;
}

/**
 * Rewrite one column definition: DEFAULT 'old' becomes DEFAULT 'new'.
 * @param {string} sql CREATE TABLE text
 * @param {string} column column name
 * @param {Record<string, string>} map old → new
 * @returns {string}
 */
function defaultReplace(sql, column, map) {
  const re = new RegExp(`("?\\b${column}\\b"?\\s+[^,]*?DEFAULT\\s+')([a-z_]+)(')`);
  return sql.replace(re, (all, head, word, tail) => (Object.hasOwn(map, word) ? `${head}${map[word]}${tail}` : all));
}

/**
 * Column DEFAULTs of existing tables follow the new words (SQLite cannot ALTER a default; the stored definition is rewritten, which is allowed
 * when only a default changes). Runs in the transaction of the caller; defensive mode is off only for this call.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} [back] the defaults go back to the German words
 * @param {number} [known] with back: NAMES_VERSION of the version that reads the result
 * @returns {number} tables changed
 */
export function defaultsRename(db, back = false, known = 0) {
  const original = /** @type {Map<string, string>} */ (new Map());
  const sqlNew = /** @type {Map<string, string>} */ (new Map());
  for (const [table, column, map] of present(db, back, known)) {
    const row = /** @type {{ sql: string }|undefined} */ (db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
    if (!row) continue;
    original.set(table, row.sql);
    sqlNew.set(table, defaultReplace(sqlNew.get(table) ?? row.sql, column, map));
  }
  const real = [...sqlNew].filter(([table, sql]) => sql !== original.get(table));
  if (!real.length) return 0;
  db.enableDefensive(false);
  try {
    db.exec('PRAGMA writable_schema = ON');
    const set = db.prepare("UPDATE sqlite_master SET sql = ? WHERE type = 'table' AND name = ?");
    for (const [table, sql] of real) set.run(sql, table);
    const version = Number(/** @type {{ schema_version: number }} */ (db.prepare('PRAGMA schema_version').get()).schema_version);
    db.exec(`PRAGMA schema_version = ${version + 1}`);
    db.exec('PRAGMA writable_schema = OFF');
  } finally { db.enableDefensive(true); }
  return real.length;
}

/**
 * One trash entry (JSON text) with the old words in its rows; null when nothing changes or the text is no entry.
 * @param {string} text stored data of the entry
 * @param {number} [known] NAMES_VERSION of the version that reads the result
 * @returns {string|null}
 */
function trashEntryBack(text, known = 0) {
  let entry;
  try { entry = JSON.parse(text); } catch { return null; /* unreadable entries stay hidden, as everywhere */ }
  if (!entry || typeof entry.rows !== 'object' || !entry.rows) return null;
  for (const [table, rows] of Object.entries(entry.rows)) {
    for (const row of Array.isArray(rows) ? rows : []) for (const column of Object.keys(row)) row[column] = oldValue(table, column, row[column], known);
  }
  const next = JSON.stringify(entry);
  return next === text ? null : next;
}

/**
 * Rows in the trash hold the words of the version that deleted them; a version that reads only the old words would put the new ones back
 * into a table. The entries made since the update (new words) go back to the old ones. Runs in the transaction of the caller.
 * @param {import('../core/types.js').Db} db
 * @param {number} [known] NAMES_VERSION of the version that reads the result: its own words stay
 * @returns {number} entries changed
 */
export function trashBack(db, known = 0) {
  if (!columnsOf(db, 'trash').has('data')) return 0;
  const set = db.prepare('UPDATE trash SET data = ? WHERE id = ?');
  let n = 0;
  for (const t of /** @type {{ id: number, data: string }[]} */ (db.prepare('SELECT id, data FROM trash').all())) {
    const next = trashEntryBack(String(t.data), known);
    if (next) { set.run(next, t.id); n++; }
  }
  return n;
}
