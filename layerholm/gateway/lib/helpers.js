// Small helpers of the gateway: transaction, write event, read and set settings, random IDs.
// Entry points: inTransaction, writeEvent, setting, setSetting, newId.
import crypto from 'node:crypto';
import { RequestError } from './sync.js';

const ID_BYTES = 8;
const SQLITE_FULL = 13;
/** Maximum number of events not yet fetched: whoever fills it (e.g. by changing passwords) gets 503 until the app has fetched them. */
export const EVENT_OPEN_MAX = 20000;

/** Singular or plural word for a count: plural(1, 'Tag', 'Tage') is 'Tag'; 0 takes the plural.
 * @param {unknown} n
 * @param {string} one
 * @param {string} many
 * @returns {string} */
export const plural = (n, one, many) => (Number(n) === 1 ? one : many);

/**
 * Run a function in a transaction; on an error it is rolled back and the error is passed on.
 * @template T
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {() => T} f
 * @returns {T}
 */
export function inTransaction(db, f) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = f();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    // If COMMIT fails on a full disk, SQLite has already ended the transaction: the ROLLBACK must not hide the original error (bt3d3-05)
    try { db.exec('ROLLBACK'); } catch { /* no transaction open anymore */ }
    throw platesError(e);
  }
}

/**
 * If SQLite reports "disk full" (SQLITE_FULL = 13), it becomes an understandable error (503) with a line in the service log; everything else stays as it is.
 * @param {unknown} e
 * @returns {unknown}
 */
export function platesError(e) {
  const err = /** @type {any} */ (e);
  if (!err || (err.errcode !== SQLITE_FULL && !/database or disk is full/i.test(String(err.message)))) return e;
  console.error(`${new Date().toISOString()} gateway disk_full (Die Platte des Gast-Zugangs ist voll: nichts mehr schreibbar, bitte Platz schaffen)`);
  return Object.assign(new RequestError(503, 'Der Gast-Zugang kann gerade nicht speichern. Versuche es später noch einmal.'), { diskFull: true });
}

/**
 * Is the error "disk full" (ENOSPC, EDQUOT, SQLite full)? (bt11-2, bt11-13)
 * @param {unknown} e
 * @returns {boolean}
 */
export function isPlateFull(e) {
  const err = /** @type {any} */ (e);
  return Boolean(err) && (err.diskFull === true || err.code === 'ENOSPC' || err.code === 'EDQUOT' || err.errcode === SQLITE_FULL);
}

/**
 * Put an event for the app into the queue.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} kind e.g. account_created
 * @param {Record<string, unknown>} payload small details, no secrets; account_id and ref also land in the columns account_id and wish_ref.
 *   The stored text carries the payload keys as given.
 * @param {number} now seconds
 * @returns {void}
 * @throws {RequestError} 503 if too many events are waiting for the app
 */
export function writeEvent(db, kind, payload, now) {
  const pendingEvents = db.prepare('SELECT COUNT(*) AS n FROM events WHERE acked = 0').get();
  if (Number(pendingEvents?.n) >= EVENT_OPEN_MAX) throw new RequestError(503, 'Gerade zu viel los. Versuche es später noch einmal.');
  db.prepare('INSERT INTO events (kind, wish_ref, account_id, payload, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(kind, typeof payload.ref === 'string' ? payload.ref : null, typeof payload.account_id === 'string' ? payload.account_id : null,
      JSON.stringify(payload), now);
}

/**
 * Event "account changed": the app updates its encrypted capsule of the account.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {Record<string, any>} account row of the account (id, ext_id)
 * @param {number} now seconds
 * @returns {void}
 */
export function accountChanged(db, account, now) {
  writeEvent(db, 'account_changed', { account_id: String(account.id), ext_id: account.ext_id }, now);
}

/**
 * Read a setting (the app sets it by command).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} key
 * @param {string} defaults
 * @returns {string}
 */
export function setting(db, key, defaults) {
  const z = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return z ? String(z.value) : defaults;
}

/**
 * Set a setting.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} key
 * @param {string} value
 * @returns {void}
 */
export function setSetting(db, key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value);
}

/** Setting key of each feature the app can switch */
const FEATURE_KEYS = { pickup: 'feature_pickup', catalog: 'feature_catalog', images: 'feature_images', dates: 'feature_dates' };

/**
 * Is a feature of the app switched on (M8: pickup, catalog; guest photos: guest_images; wish date: dates)? The app reports it
 * with the command features_set; without a report it counts as "off".
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {'pickup'|'catalog'|'images'|'dates'} name
 * @returns {boolean}
 */
export function functionOn(db, name) {
  return setting(db, FEATURE_KEYS[name], '0') === '1';
}

/**
 * Does the gateway accept new print wishes? The app reports with features_set whether it shows wishes (feature "print wishes"); without a report it counts as "on"
 * (older app, freshly built gateway), only an explicit "off" blocks (l12d2-1).
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {boolean}
 */
export function wishesOn(db) {
  return setting(db, 'feature_wishes', '1') !== '0';
}

/**
 * May a guest choose several colors for a wish (feature "wish_multicolor")? Without a report it counts as "on" (older app).
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {boolean}
 */
export function multicolorOn(db) {
  return setting(db, 'feature_multicolor', '1') !== '0';
}

/**
 * Random ID (16 hex characters).
 * @returns {string}
 */
export function newId() {
  return crypto.randomBytes(ID_BYTES).toString('hex');
}


/**
 * Empty the journal; if the database is in use right now, it is left for the next time.
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {boolean} succeeded
 */
export function walClear(db) {
  try {
    const r = /** @type {Record<string, any>|undefined} */ (db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get());
    return r?.busy === 0;
  } catch { return false; } // database in use or closed: the next run tries again
}
