// Database › stored forms of step p2 (NAMES_VERSION 14): JSON texts and plain values of the gateway part get English words. Forward: German → English,
// back (--values-back to a version below 14): English → German. The old words are data in layerholm/legacy/stored-keys-p2.json (never in code).
//   settings.gateway_rebuild_report (JSON), gateway_deletion_log.gateway/.app, gateway_delete_pending.counters, gateway_deletion.gateway_counter (JSON counters),
//   wishes.gateway_sent (JSON with wire names of protocol 9), wishes.finished_photo_sent (prefix of a rejected image), setting gateway_protection (level word).
import { jsonTextMoved } from '../../shared/legacy/json-keys.js';
import { keysFromWire9, keysToWire9, valuesFromWire10, valuesToWire10 } from '../../shared/sync-names.js';
import { catalogIdsMoved } from '../../shared/legacy/catalog-ids.js';
import fs from 'node:fs';
import path from 'node:path';
import { capsuleDecrypt, capsuleEncrypt } from '../gateway/gateway-client.js';
import { oldNamesOf, storedKeys } from '../gateway/gateway-legacy.js';

/** NAMES_VERSION of this step (steps.json: p2) */
export const P2_SINCE = 14;
const REPORT_SETTING = 'gateway_rebuild_report';
const PROTECTION_SETTING = 'gateway_protection';
const CATALOG_SETTING = 'gateway_catalog';
/** Permission bits of rewritten data files (owner only) */
const FILE_MODE = 0o600;
/** @typedef {{ needed: () => boolean, run: () => number }} Part */

/**
 * Does a table have a column?
 * @param {import('../core/types.js').Db} db
 * @param {string} table
 * @param {string} column
 * @returns {boolean}
 */
function hasColumn(db, table, column) {
  return db.prepare(`PRAGMA table_info("${table}")`).all().some((c) => c.name === column);
}

/**
 * A table with its keys renamed at any depth (objects and lists); keys that are not in the map stay.
 * @param {unknown} doc parsed JSON
 * @param {Record<string, string>} map key → key
 * @returns {unknown}
 */
export function keysMoved(doc, map) {
  if (Array.isArray(doc)) return doc.map((v) => keysMoved(v, map));
  if (!doc || typeof doc !== 'object') return doc;
  return Object.fromEntries(Object.entries(doc).map(([k, v]) => [Object.hasOwn(map, k) ? map[k] : k, keysMoved(v, map)]));
}

/**
 * Invert a word table.
 * @param {Record<string, string>} map
 * @returns {Record<string, string>}
 */
const inverse = (map) => Object.fromEntries(Object.entries(map).map(([a, b]) => [b, a]));

/**
 * The mover of one stored JSON text: a key table, or the wire names of protocol 9.
 * @param {string|null} section table in stored-keys-p2.json, null for the wire names
 * @param {boolean} back English → German
 * @returns {(doc: unknown) => unknown}
 */
function mover(section, back) {
  if (!section) return (doc) => (back ? keysToWire9(valuesToWire10(doc)) : valuesFromWire10(keysFromWire9(doc)));
  if (section === 'catalogIds') return (doc) => catalogIdsMoved(doc, !back);
  const map = back ? inverse(storedKeys(section)) : storedKeys(section);
  return (doc) => keysMoved(doc, map);
}

/**
 * The rows of a text column that hold a string.
 * @param {import('../core/types.js').Db} db
 * @param {{ table: string, column: string, where?: string }} spec
 * @returns {{ id: unknown, text: unknown }[]}
 */
function textRows(db, spec) {
  const all = /** @type {{ id: unknown, text: unknown }[]} */ (db.prepare(
    `SELECT rowid AS id, "${spec.column}" AS text FROM "${spec.table}" ${spec.where ?? ''}`).all());
  return all.filter((r) => typeof r.text === 'string');
}

/**
 * The rows of a text column whose JSON text changes when moved.
 * @param {import('../core/types.js').Db} db
 * @param {{ table: string, column: string, where?: string }} spec
 * @param {(doc: unknown) => unknown} move
 * @returns {{ id: unknown, text: string|null }[]}
 */
function textChanges(db, spec, move) {
  return textRows(db, spec).map((r) => ({ id: r.id, text: jsonTextMoved(String(r.text), move) })).filter((c) => c.text !== null);
}

/**
 * Write the moved JSON text of all changing rows of a column.
 * @param {import('../core/types.js').Db} db
 * @param {{ table: string, column: string, where?: string }} spec
 * @param {(doc: unknown) => unknown} move
 * @returns {number} rows written
 */
function textRun(db, spec, move) {
  const set = db.prepare(`UPDATE "${spec.table}" SET "${spec.column}" = ? WHERE rowid = ?`);
  const list = textChanges(db, spec, move);
  for (const c of list) set.run(/** @type {any} */ (c.text), /** @type {any} */ (c.id));
  return list.length;
}

/**
 * A part that moves the JSON text of one column (all rows, or the row of one setting).
 * @param {import('../core/types.js').Db} db
 * @param {{ table: string, column: string, section: string|null, where?: string }} spec
 * @param {boolean} back
 * @returns {Part|null} null if the column is not there
 */
function textPart(db, spec, back) {
  if (!hasColumn(db, spec.table, spec.column)) return null;
  const move = mover(spec.section, back);
  return { needed: () => textChanges(db, spec, move).length > 0, run: () => textRun(db, spec, move) };
}

/**
 * The word of the protection level in the setting gateway_protection (plain or JSON text), moved.
 * @param {string} raw stored value
 * @param {Record<string, string>} map word → word
 * @returns {string|null} new text, null if nothing changes
 */
function protectionMoved(raw, map) {
  let word = raw, json = false;
  try { const parsed = JSON.parse(raw); if (typeof parsed === 'string') { word = parsed; json = true; } } catch { /* a plain word */ }
  if (!Object.hasOwn(map, word)) return null;
  return json ? JSON.stringify(map[word]) : map[word];
}

/**
 * The new text of the setting gateway_protection, null if the setting is missing or nothing changes.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, string>} map word → word
 * @returns {string|null}
 */
function protectionNext(db, map) {
  const row = /** @type {{ value: unknown }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(PROTECTION_SETTING));
  return row ? protectionMoved(String(row.value), map) : null;
}

/**
 * Write the moved protection level.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, string>} map word → word
 * @returns {number} 1 when the setting changed
 */
function protectionRun(db, map) {
  const text = protectionNext(db, map);
  if (text === null) return 0;
  db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(text, PROTECTION_SETTING);
  return 1;
}

/**
 * The part for the protection level of the guest gateway.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back
 * @returns {Part|null}
 */
function protectionPart(db, back) {
  if (!hasColumn(db, 'settings', 'value')) return null;
  const map = back ? inverse(storedKeys('protection')) : storedKeys('protection');
  return { needed: () => protectionNext(db, map) !== null, run: () => protectionRun(db, map) };
}

/**
 * How many wishes carry a rejected-image prefix.
 * @param {import('../core/types.js').Db} db
 * @param {string} from prefix
 * @returns {number}
 */
function prefixCount(db, from) {
  return Number(db.prepare('SELECT COUNT(*) AS n FROM wishes WHERE finished_photo_sent LIKE ?').get(`${from}%`)?.n);
}

/**
 * The part for the prefix of a rejected image in wishes.finished_photo_sent.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back
 * @returns {Part|null}
 */
function prefixPart(db, back) {
  if (!hasColumn(db, 'wishes', 'finished_photo_sent')) return null;
  const pairs = Object.entries(back ? inverse(storedKeys('prefixes')) : storedKeys('prefixes'));
  return {
    needed: () => pairs.some(([from]) => prefixCount(db, from) > 0),
    run: () => pairs.reduce((n, [from, to]) => n + Number(db.prepare(
      'UPDATE wishes SET finished_photo_sent = ? || substr(finished_photo_sent, ?) WHERE finished_photo_sent LIKE ?').run(to, from.length + 1, `${from}%`).changes), 0),
  };
}

/**
 * The part for a JSON counter column of the deletion tables.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back
 * @param {string} table
 * @param {string} column
 * @returns {Part|null}
 */
function counterPart(db, back, table, column) {
  return textPart(db, { table, column, section: 'deletionCounters' }, back);
}

/**
 * All parts of step p2.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back: English → German
 * @returns {Part[]}
 */
export function p2Parts(db, back) {
  const counters = counterPart.bind(null, db, back);
  const parts = [
    textPart(db, { table: 'settings', column: 'value', section: 'reportKeys', where: `WHERE key = '${REPORT_SETTING}'` }, back),
    counters('gateway_deletion_log', 'gateway'), counters('gateway_deletion_log', 'app'), counters('gateway_delete_pending', 'counters'),
    counters('gateway_deletion', 'gateway_counter'),
    textPart(db, { table: 'wishes', column: 'gateway_sent', section: null }, back), prefixPart(db, back), protectionPart(db, back),
    textPart(db, { table: 'settings', column: 'value', section: 'catalogIds', where: `WHERE key = '${CATALOG_SETTING}'` }, back),
  ];
  return /** @type {Part[]} */ (parts.filter(Boolean));
}

/**
 * The keys of a JSON file in the data folder moved to the old (German) words; unreadable or unchanged files stay untouched.
 * @param {string} file full path
 * @param {(doc: any) => unknown} move the mover
 * @returns {number} 1 when the file was rewritten
 */
function fileMoved(file, move) {
  if (!fs.existsSync(file)) return 0;
  const next = jsonTextMoved(fs.readFileSync(file, 'utf8'), move);
  if (next === null) return 0;
  fs.writeFileSync(`${file}.tmp`, next, { mode: FILE_MODE });
  fs.renameSync(`${file}.tmp`, file);
  return 1;
}

/**
 * The capsule file back to the form of the previous version: field "capsule" under its old name, the encrypted content with the German wire keys.
 * The key file must exist (it is never created here); a capsule that does not decrypt stays as it is.
 * @param {string} dataDir data folder
 * @returns {number} 1 when the file was rewritten
 */
function capsulesBack(dataDir) {
  const keyFile = path.join(dataDir, 'gateway-capsule.key');
  const [oldField] = oldNamesOf('field', 'capsule');
  if (!fs.existsSync(keyFile) || !oldField) return 0;
  const key = Buffer.from(fs.readFileSync(keyFile, 'utf8').trim(), 'hex');
  return fileMoved(path.join(dataDir, 'gateway-capsules.json'), (doc) => Object.fromEntries(Object.entries(doc).map(([id, v]) => {
    try {
      const { capsule, ...rest } = /** @type {any} */ (v);
      return [id, capsule === undefined ? v : { ...rest, [oldField]: capsuleEncrypt(/** @type {object} */ (keysToWire9(capsuleDecrypt(capsule, key))), key) }];
    } catch { /* a capsule that does not decrypt stays as it is */ return [id, v]; }
  })));
}

/**
 * Files of the data folder that carry stored forms of step p2, back to the old words (the capsule file and the rebuild reservation).
 * @param {string} dataDir data folder
 * @param {number} known names version of the previous version (from 14 on nothing moves)
 * @returns {number} files rewritten
 */
export function p2FilesBack(dataDir, known) {
  if (P2_SINCE <= known) return 0;
  const reservation = fileMoved(path.join(dataDir, 'gateway-rebuild.pending'), (doc) => keysMoved(doc, inverse(storedKeys('reportKeys'))));
  return capsulesBack(dataDir) + reservation;
}
