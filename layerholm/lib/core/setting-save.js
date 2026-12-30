// Save a setting (table settings: key → JSON text): one version instead of 43 copies of the SQL statement
// (concept 01.12., stage 3). Entry points: settingSet (value is saved as JSON), settingRawSet (already
// stored text, e.g. when restoring an earlier state). Reading stays with getSettings/settingsView in the core.
// As before without a cache: whoever caches settings discards the cache themselves.

/** Create or overwrite (one key per row) */
const UPSERT = 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value';

/**
 * Save a setting; the value is stored as JSON.
 * @param {import('./types.js').Db} db
 * @param {string} key
 * @param {unknown} value
 * @returns {import('node:sqlite').StatementResultingChanges}
 */
export const settingSet = (db, key, value) => db.prepare(UPSERT).run(key, JSON.stringify(value));

/**
 * A small map kept in one settings row (JSON object): state of a running process that has to survive a restart.
 * @param {import('./types.js').Db} db
 * @param {string} key settings key
 * @returns {{ get: (id: string) => any, set: (id: string, value: unknown) => void, delete: (id: string) => void }}
 */
export function settingMap(db, key) {
  /** The whole map. @returns {Record<string, any>} */
  const read = () => {
    const row = /** @type {{ value: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(key));
    return row ? JSON.parse(row.value) : {};
  };
  /** Store a changed map. @param {(all: Record<string, any>) => void} change */
  const update = (change) => { const all = read(); change(all); settingSet(db, key, all); };
  /** One entry. @param {string} id @returns {any} */
  const get = (id) => read()[id];
  /** Store one entry. @param {string} id @param {unknown} value */
  const set = (id, value) => update((all) => { all[id] = value; });
  /** Remove one entry, without a write if there is none. @param {string} id */
  const remove = (id) => { if (id in read()) update((all) => { delete all[id]; }); };
  return { get, set, delete: remove };
}
/**
 * Delete settings (back to the default), one helper instead of DELETE FROM settings in many places (audit run 9, J9-10).
 * @param {import('./types.js').Db} db
 * @param {...string} keys keys
 * @returns {void}
 */
export function settingDelete(db, ...keys) {
  if (keys.length) db.prepare(`DELETE FROM settings WHERE key IN (${keys.map(() => '?').join(', ')})`).run(...keys);
}
/**
 * Save a setting with ready-made JSON text (restore a state, values from a backup).
 * @param {import('./types.js').Db} db
 * @param {string} key
 * @param {string} text stored JSON text
 * @returns {import('node:sqlite').StatementResultingChanges}
 */
export const settingRawSet = (db, key, text) => db.prepare(UPSERT).run(key, text);

/**
 * Prepared statement for several settings in a row (`.run(key, jsonText)`), e.g. all fields of a form.
 * @param {import('./types.js').Db} db
 * @returns {import('./types.js').DbStatement}
 */
export const settingInstruction = (db) => db.prepare(UPSERT);
/**
 * Settings with secrets are recognized by name (…_pass, …_token, …_secret, …_key, …_code): a pattern instead of a list,
 * so a new key neither goes to the browser (lib/core/settings.js) nor brings back a deleted or changed secret when an older
 * backup is restored (lib/db/trash.js, audit run 9, J9-01).
 */
export const SECRET_KEY = /(_pass|_password|_token|_secret|_key|_code)$/;
