// Delete list: deleted guests, customers and wishes stay deleted even after an older backup is restored (BT-2/K5-1, decision of 30.11.).
// The app notes every deletion in a file NEXT TO the database (not in it, since the database is what gets restored) and applies the list again
// after every restore (lib/db/trash.js, on restore). Only the number and a salted check value of the name are kept, never the plain name.
// Kept for good, it travels in backups and migration packages (merged on restore, never replaced). An unreadable file does NOT count as empty:
// it is rebuilt from the previous version plus the append-only log (the broken one stays as a copy). Every entry carries the ID of the installation,
// so that after a move of foreign data own old entries do not hit foreign customers with the same number.
// Form of an entry: { kind: 'guest' | 'customer' | 'wish', id, ... }. Before NAMES_VERSION 16 (package 4) the fields were German
// (lib/db/legacy/delete-list.json): they are still read and turned into the new form; deleteListBack writes the old form again for the way back.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { customerAnonymizeDb } from '../billing/sales.js';
import { wishFilesRemove } from '../guests/wish-files.js';
import { wishTraceKeep, wishTraces } from '../guests/wish-traces.js';
import { historyDelete } from '../guests/wish-history.js';
import { newValue } from './values-migration.js';
import { settingSet } from '../core/setting-save.js';
import { jsonOr } from '../util/util.js';
import { E2_FILES } from '../core/data-names.js';
import { REF_FORM } from '../gateway/gateway-wish-form.js';
import { DELETED_TABLE } from '../gateway/gateway-wish-delete.js';

/** File name in the data folder (also in the package, lib/core/package-info.js PACKAGE_FILES) */
export const DELETE_LIST_FILE = 'delete-list.json';
/** Name before 16.12.2026 (E2-Rest): read when only it exists; data-names.js renames it at start (the name is data: lib/core/legacy/data-files.json) */
const OLD_LIST_FILE = /** @type {string} */ (Object.keys(E2_FILES).find((old) => E2_FILES[old] === DELETE_LIST_FILE));
/** Previous readable version, in case the file breaks while it is written (power failure) */
const BEFORE_FILE = 'delete-list.before.json';
/** Every deletion as its own line (append only): safety net in case the main file breaks */
const LOG_FILE = 'delete-list.log';
/** Setting with the ID of this installation (random, created at the first start) */
const ID_KEY = 'installation_id';
const KINDS = new Set(['guest', 'customer', 'wish']);
/** Old form of the entries (lib/db/legacy/delete-list.json): field names and kinds, old -> new */
const OLD_FORM = JSON.parse(fs.readFileSync(fileURLToPath(new URL('./legacy/delete-list.json', import.meta.url)), 'utf8'));
/** Upper limit when reading (protection against a huge file slipped into a package); 1 entry is about 200 bytes */
const FILE_MAX_BYTES = 64 * 1024 * 1024;
const SALT_BYTES = 16;
/** Table whose numbers a kind of entry names */
const KIND_TABLE = { guest: 'users', customer: 'customers', wish: 'wishes' };

/**
 * @typedef {({ kind: 'guest', id: number, name_check: string, salt?: string }
 *   | { kind: 'customer', id: number, customer_no: string|null, projects?: number[] }
 *   | { kind: 'wish', id: number, gateway_ref?: string }) & { at?: string, inst?: string }} Deletion
 */

/**
 * An entry in the other form: field names (and the kind) moved old <-> new. Anything that is no object comes back unchanged; a field that exists
 * in both forms keeps the value of the target field.
 * @param {any} entry stored entry
 * @param {boolean} back true: new -> old, false: old -> new
 * @returns {any}
 */
function entryForm(entry, back) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry;
  const fields = back ? Object.fromEntries(Object.entries(OLD_FORM.fields).map(([old, now]) => [now, old])) : OLD_FORM.fields;
  const kinds = back ? Object.fromEntries(Object.entries(OLD_FORM.kinds).map(([old, now]) => [now, old])) : OLD_FORM.kinds;
  /** @type {Record<string, any>} */
  const out = {};
  for (const [key, value] of Object.entries(entry)) {
    const target = Object.hasOwn(fields, key) ? fields[key] : key;
    if (target !== key && Object.hasOwn(entry, target)) continue; // exists in both forms: the target field wins
    out[target] = value;
  }
  const kindField = back ? String(Object.keys(OLD_FORM.fields).find((old) => OLD_FORM.fields[old] === 'kind')) : 'kind'; // the field that holds the kind
  if (typeof out[kindField] === 'string' && Object.hasOwn(kinds, out[kindField])) out[kindField] = kinds[out[kindField]];
  return out;
}

/**
 * Check value of a name (so that another person created later under the same number is not hit). With salt:
 * HMAC; without salt (entries before audit run 6): plain SHA-256.
 * @param {unknown} name
 * @param {string} [salt] hex
 * @returns {string}
 */
export const namedChecksum = (name, salt) => {
  const text = String(name ?? '').trim().toLowerCase();
  return (salt ? crypto.createHmac('sha256', Buffer.from(salt, 'hex')) : crypto.createHash('sha256')).update(text).digest('hex');
};

/**
 * Read one list file; entries in the old form are turned into the new form.
 * @param {string} file
 * @returns {Deletion[]|null} null = no file; throws when it exists but is unreadable
 */
function fileRead(file) {
  const st = statOf(file);
  if (!st) return null; // no file = nothing deleted yet
  if (st.size > FILE_MAX_BYTES) throw new Error('Löschliste zu groß');
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(j)) throw new Error('Löschliste hat ein falsches Format');
  return j.map((e) => entryForm(e, false)).filter(valid);
}
/** Usable entry? @param {any} e @returns {boolean} */
const valid = (e) => !!e && typeof e === 'object' && KINDS.has(e.kind) && Number.isInteger(e.id);

/** Size and time of a file. @param {string} file @returns {import('node:fs').Stats|null} null = no such file */
function statOf(file) {
  try { return fs.statSync(file); } catch { return null; /* no file: the caller decides */ }
}

/**
 * Read the log (one line per deletion; broken lines, such as the last one after a power failure, are skipped).
 * @param {string} dir
 * @returns {Deletion[]}
 */
function logRead(dir) {
  const file = path.join(dir, LOG_FILE);
  const st = statOf(file);
  if (!st) return [];
  if (st.size > FILE_MAX_BYTES) throw new Error('Löschliste zu groß');
  return fs.readFileSync(file, 'utf8').split('\n').map((line) => entryForm(jsonOr(line, null), false)).filter(valid);
}

/** Unite two lists (every entry once, order of the first). @param {Deletion[]} a @param {Deletion[]} b @returns {Deletion[]} */
function unite(a, b) {
  const known = new Set(a.map(entryKey));
  return [...a, ...b.filter((e) => !known.has(entryKey(e)))];
}

/**
 * Read the list in the data folder: main file plus log. If the main file is broken, it is rebuilt from the previous version and the log
 * (the broken one stays as "delete-list.broken-....json"). If the previous version is unreadable too, that is an error (never "empty").
 * @param {string} dir data folder
 * @returns {Deletion[]}
 */
export function deleteListRead(dir) {
  const log = logRead(dir);
  try {
    return unite(fileRead(path.join(dir, DELETE_LIST_FILE)) ?? fileRead(path.join(dir, OLD_LIST_FILE)) ?? [], log);
  } catch (err) {
    console.error('Löschliste unlesbar, baue sie aus voriger Fassung und Protokoll neu auf:', /** @type {Error} */ (err).message);
    let before;
    try { before = fileRead(path.join(dir, BEFORE_FILE)) ?? []; } catch {
      throw new Error('Die Löschliste (delete-list.json) ist beschädigt, nichts geändert. Hol sie aus einer Sicherung.');
    }
    const list = unite(before, log);
    fs.copyFileSync(path.join(dir, DELETE_LIST_FILE), path.join(dir, `delete-list.broken-${Date.now()}.json`));
    deleteListWrite(dir, list);
    return list;
  }
}

/** Write the list: keep the current file as the previous version, replace it atomically. @param {string} dir @param {Deletion[]} list @returns {void} */
function deleteListWrite(dir, list) {
  const file = path.join(dir, DELETE_LIST_FILE), tmp = `${file}.tmp`;
  const old = path.join(dir, OLD_LIST_FILE);
  if (!fs.existsSync(file) && fs.existsSync(old)) fs.renameSync(old, file); // only the old name exists: it moves, so no second list stays behind
  fs.writeFileSync(tmp, JSON.stringify(list));
  try { fileRead(file); fs.copyFileSync(file, path.join(dir, BEFORE_FILE)); } catch { /* no or broken file: the previous version stays */ }
  fs.renameSync(tmp, file);
}

/** Key for merging (the same entry from two lists only once). @param {Deletion} e @returns {string} */
const entryKey = (e) => `${e.kind === 'guest' ? `g:${e.id}:${e.name_check}` : e.kind === 'customer' ? `k:${e.id}:${e.customer_no ?? ''}`
  : `w:${e.id}`}@${e.inst ?? ''}`;

/**
 * Merge the list of a restored package with the own one (never replace it, otherwise newer deletions would be lost).
 * @param {string} dir data folder
 * @param {string} file list from the package
 * @returns {number} entries that are new
 */
export function deleteListMerge(dir, file) {
  const own = deleteListRead(dir);
  let foreign;
  try { foreign = fileRead(file) ?? []; } catch (err) {
    console.error('Löschliste im Paket unlesbar, übersprungen:', /** @type {Error} */ (err).message);
    return 0;
  }
  const all = unite(own, foreign);
  if (all.length > own.length) deleteListWrite(dir, all);
  return all.length - own.length;
}

/** ID of this installation (setting installation_id); it is created when missing. @param {import('../core/types.js').Db} db @returns {string} */
function installationId(db) {
  const r = /** @type {{ value: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(ID_KEY));
  try { const k = r && JSON.parse(r.value); if (typeof k === 'string' && k) return k; } catch { /* unreadable: a new one */ }
  const fresh = crypto.randomBytes(8).toString('hex');
  settingSet(db, ID_KEY, fresh);
  return fresh;
}

/**
 * Never give out a deleted number again: raise the counters above every entry. A backup older than the deletion brings a lower counter, and after a damaged
 * database there is no current one to keep (lib/db/trash.js counterKeepUp); the next guest or wish would then get a number that counts as deleted.
 * @param {import('../core/types.js').Db} db
 * @param {Deletion[]} entries
 * @returns {void}
 */
function numbersAbove(db, entries) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'sqlite_sequence'").get()) return;
  for (const [kind, table] of Object.entries(KIND_TABLE)) {
    const top = entries.reduce((max, e) => (e.kind === kind && Number.isSafeInteger(e.id) ? Math.max(max, e.id) : max), 0);
    const now = db.prepare('SELECT seq FROM sqlite_sequence WHERE name = ?').get(table);
    if (!top || (now && now.seq >= top)) continue;
    if (now) db.prepare('UPDATE sqlite_sequence SET seq = ? WHERE name = ?').run(top, table);
    else db.prepare('INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)').run(table, top);
  }
}

/**
 * Create the delete list.
 * @param {{ db: import('../core/types.js').Db, DATA_DIR: string, HttpError?: import('../core/types.js').HttpErrorClass, transaction: Function,
 *   deleteGuestData: (id: number) => void, protocol?: (e: { kind: string, accountNo: number, notice?: string }) => void }} deps
 *   HttpError: message 409 instead of 500
 *   when the list cannot be written; protocol: line in the deletion log for every deletion that runs again after a restore (f3d3-4)
 * @returns {{ rememberGuest: (id: number, name: string) => void, rememberCustomer: (id: number, customerNo: string|null, projects?: number[]) => void,
 *   rememberWish: (id: number) => void, applyList: (restored?: Map<number, Record<string, any>>) => number, guestIds: () => number[] }}
 */
export function createDeleteList({ db, DATA_DIR, HttpError, transaction, deleteGuestData: guestDataDelete, protocol: log = () => {} }) {
  installationId(db); // right at the start, so that even backups without any deletion carry it
  /** Entries of this installation; those without an ID (before audit run 7) always count. @returns {Deletion[]} */
  const ownEntries = () => { const id = installationId(db); return deleteListRead(DATA_DIR).filter((e) => !e.inst || e.inst === id); };
  try { numbersAbove(db, ownEntries()); } catch (e) { console.error('Löschliste:', /** @type {Error} */ (e).message); } // the start goes on; a deletion reports it again
  /**
   * Note a deletion. Throws when the list cannot be written; callers note BEFORE deleting or in the same transaction, so that no deletion
   * stays without an entry.
   * @param {Deletion} entry
   * @returns {void}
   */
  function remember(entry) {
    const full = { ...entry, inst: installationId(db), at: new Date().toISOString() };
    try {
      deleteListWrite(DATA_DIR, [...deleteListRead(DATA_DIR), full]);
    } catch (err) {
      const text = `Nicht gelöscht: ${/** @type {Error} */ (err).message}`;
      throw HttpError ? new HttpError(409, text) : new Error(text);
    }
    // Safety net: append the same deletion as a line (if that fails, it is in the main file anyway)
    try { fs.appendFileSync(path.join(DATA_DIR, LOG_FILE), `${JSON.stringify(full)}\n`); } catch (e) {
      console.error('Löschliste-Protokoll:', /** @type {Error} */ (e).message);
    }
  }
  /**
   * Mark the wish number in the gateway as deleted again after a restore (f11-2): otherwise the next sync creates it again from the gateway, and the
   * deletion there is not repeated. The mark is open, the next pass sends the delete command (it can be repeated).
   * @param {unknown} ref
   * @returns {void}
   */
  function gatewayBrandSet(ref) {
    if (typeof ref !== 'string' || !REF_FORM.test(ref)) return;
    db.exec(DELETED_TABLE);
    db.prepare('INSERT OR IGNORE INTO gateway_deleted (ref, created_at) VALUES (?, ?)').run(ref, new Date().toISOString());
  }
  /**
   * Number of the wish in the gateway, if it is linked to it.
   * @param {number} id
   * @returns {{ gateway_ref?: string }}
   */
  function gatewayRefFrom(id) {
    if (!db.prepare('PRAGMA table_info(wishes)').all().some((c) => c.name === 'gateway_ref')) return {};
    const r = db.prepare('SELECT gateway_ref AS r FROM wishes WHERE id = ?').get(id)?.r;
    return r ? { gateway_ref: String(r) } : {};
  }
  /**
   * Delete a deleted wish again (with photos, files and history) if the restore brought it back.
   * The same number is the same wish: counters never fall.
   * @param {{ id: number }} e
   * @returns {number} 1 = deleted
   */
  function wishAgain(e) {
    gatewayBrandSet(/** @type {any} */ (e).gateway_ref);
    if (!db.prepare('SELECT 1 FROM wishes WHERE id = ?').get(e.id)) return 0;
    wishTraceKeep(db, e.id);
    wishFilesRemove(DATA_DIR, e.id);
    historyDelete(db, e.id);
    db.prepare('DELETE FROM wishes WHERE id = ?').run(e.id);
    return 1;
  }
  /**
   * Delete a deleted guest again: the account if it is back (with the same name) and in any case the wishes, photos and files.
   * Accounts no longer come back from a backup on restore (A1-01), the wishes do.
   * There is no foreign person with the same number: counters never fall on restore (trash.js counters kept up, numbersAbove).
   * @param {{ id: number, name_check: string, salt?: string }} e
   * @returns {number} 1 = something deleted
   */
  function guestAgain(e) {
    const u = db.prepare('SELECT id, name, role FROM users WHERE id = ?').get(e.id);
    if (u && (newValue('users', 'role', u.role) !== 'guest' || namedChecksum(u.name, e.salt) !== e.name_check)) return 0; // somebody else: do not touch
    if (u) { db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id); db.prepare('DELETE FROM users WHERE id = ?').run(u.id); }
    const wishes = db.prepare('SELECT COUNT(*) AS n FROM wishes WHERE user_id = ?').get(e.id)?.n || wishTraces(db, e.id).length;
    if (wishes) guestDataDelete(e.id);
    return u || wishes ? 1 : 0;
  }
  /**
   * Anonymize an anonymized customer again. A restore can bring back projects and prints of an older state while the customer row stays
   * anonymized (it has invoices): then the name comes from the restored row.
   * @param {{ id: number, customer_no: string|null, projects?: number[] }} e
   * @param {Map<number, Record<string, any>>} [restored] customer rows as the backup brought them
   * @returns {number} 1 = anonymized
   */
  function customerAgain(e, restored) {
    /** Has the row the name of an anonymized customer? @param {any} row @returns {boolean} */
    const gone = (row) => /^Anonymisiert /.test(String(row.name || ''));
    const c = db.prepare('SELECT * FROM customers WHERE id = ?').get(e.id);
    if (!c || String(c.customer_no ?? '') !== String(e.customer_no ?? '')) return 0;
    const was = gone(c) ? restored?.get(e.id) : c;
    if (!was || gone(was) || String(was.customer_no ?? '') !== String(e.customer_no ?? '')) return 0;
    customerAnonymizeDb(db, transaction, was, e.projects);
    return 1;
  }
  /**
   * Apply all noted deletions again (after a restore, in its transaction). Unreadable list: error, the restore is then taken back.
   * @param {Map<number, Record<string, any>>} [restored] customer rows as the backup brought them
   * @returns {number} number of entries deleted or anonymized again
   */
  function apply(restored) {
    let n = 0;
    // only entries of this data: after a restore the settings hold the ID of the restored installation (lib/db/trash.js keeps the
    // current one when the backup had none yet); entries without an ID (before audit run 7) always count
    const entries = ownEntries();
    numbersAbove(db, entries);
    for (const e of entries) {
      const again = e.kind === 'guest' ? guestAgain(e) : e.kind === 'customer' ? customerAgain(e, restored) : wishAgain(e);
      n += again;
      // f3d3-4: every deletion that ran again is in the deletion log (only kind and number, never a name)
      if (again) log({ kind: 'restored', accountNo: Number(e.id),
        notice: `Nach dem Zurückspielen einer Sicherung erneut gelöscht (${e.kind === 'guest' ? 'Gast' : e.kind === 'customer' ? 'Kunde' : 'Wunsch'} Nr. ${e.id})` });
    }
    if (n) console.log(`Löschliste: ${n} Löschung(en) nach dem Zurückspielen erneut angewendet`);
    return n;
  }
  /**
   * Numbers of the guests on the list that belong to this installation (for "rebuild the gateway" and the comparison: these guests never come back).
   * A number that meanwhile belongs to somebody else does not count: before numbersAbove a restore could give it out again.
   * @returns {number[]}
   */
  function guestsIds() {
    const nameOf = db.prepare('SELECT name FROM users WHERE id = ?');
    /** Is the number still that of the deleted guest? @param {any} e @returns {boolean} */
    const same = (e) => { const u = nameOf.get(e.id); return !u || namedChecksum(u.name, e.salt) === e.name_check; };
    return ownEntries().filter((e) => e.kind === 'guest' && same(e)).map((e) => Number(e.id));
  }
  return {
    guestIds: guestsIds,
    /** Note a guest (once per number and name). @param {number} id @param {string} name @returns {void} */
    rememberGuest: (id, name) => {
      // np-4: the same guest (number and name) is on the list only once, even if gateway and app both report it
      let known = false;
      try {
        known = deleteListRead(DATA_DIR).some((e) => e.kind === 'guest' && e.id === id && (e.inst ?? '') === installationId(db)
          && e.name_check === namedChecksum(name, e.salt));
      } catch { /* unreadable: remember() reports the error as before */ }
      if (known) return;
      const salt = crypto.randomBytes(SALT_BYTES).toString('hex');
      remember({ kind: 'guest', id, salt, name_check: namedChecksum(name, salt) });
    },
    rememberCustomer: (id, customerNo, projects = []) => remember({ kind: 'customer', id, customer_no: customerNo,
      ...(projects.length ? { projects } : {}) }),
    rememberWish: (id) => remember({ kind: 'wish', id, ...gatewayRefFrom(id) }),
    applyList: apply,
  };
}

/**
 * The way back for one list file: write it in the old form. A missing or unreadable file stays as it is; run again, it changes nothing.
 * @param {string} file list file
 * @returns {number} entries turned
 */
function listFileBack(file) {
  let list;
  try { list = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return 0; /* no file or unreadable: left alone */ }
  if (!Array.isArray(list)) return 0;
  const turned = list.map((e) => entryForm(e, true));
  if (JSON.stringify(turned) === JSON.stringify(list)) return 0;
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(turned));
  fs.renameSync(`${file}.tmp`, file);
  return list.length;
}

/**
 * The way back for the log (one entry per line): write the lines in the old form.
 * @param {string} log log file
 * @returns {number} lines turned
 */
function logBack(log) {
  let lines;
  try { lines = fs.readFileSync(log, 'utf8').split('\n'); } catch { return 0; /* no log */ }
  const turnedLines = lines.map((line) => {
    const entry = jsonOr(line, null);
    return entry === null ? line : JSON.stringify(entryForm(entry, true));
  });
  if (turnedLines.join('\n') === lines.join('\n')) return 0;
  fs.writeFileSync(`${log}.tmp`, turnedLines.join('\n'));
  fs.renameSync(`${log}.tmp`, log);
  return lines.filter(Boolean).length;
}

/**
 * The way back: turn the delete list files in the data folder into the old form that a previous version (before NAMES_VERSION 16) reads only. Without
 * this the previous version would filter every new entry out as invalid and deleted people could come back. Files that are missing or unreadable
 * stay as they are (the next start rebuilds them). Run again, it changes nothing.
 * @param {string} dir data folder
 * @returns {number} entries turned into the old form
 */
export function deleteListBack(dir) {
  const files = [DELETE_LIST_FILE, BEFORE_FILE, OLD_LIST_FILE].map((name) => listFileBack(path.join(dir, name)));
  return files.reduce((sum, n) => sum + n, 0) + logBack(path.join(dir, LOG_FILE));
}
