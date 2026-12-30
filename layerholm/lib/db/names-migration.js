// Database › names (R32 stage 2, E1b3: plus the stored values, lib/db/values-migration.js):
// Setting keys, tables, columns, indexes and triggers carry English names.
// An installation with the old German names migrates at start (once, one transaction, safe to repeat on every start):
//   settings.key → SETTING_RENAMES · tables → TABLE_RENAMES · columns → COLUMN_RENAMES (ALTER TABLE … RENAME) · old triggers/indexes are dropped
//   (setupSchema creates them under the new name). Afterwards PRAGMA user_version equals NAMES_VERSION.
// Version 3 (F3): the document types of invoices (invoices.type, data.type, text blocks) are English too.
// Version 4 (E1e): the keys of the feature switches too (setting ui, field features, lib/core/feature-names.js).
// Version 5 (D1): table 'unkosten' → overhead_contributions, 'users.dauerhaft' → permanent, 'users.kennwort_stark' → password_strong.
// Version 21: the kind of a mail template that fits every document is 'all' (lib/db/values-json.js).
// Version 22: the reasons the app writes into empty_spool_log and parts_log itself are English words (layerholm/legacy/values-p9.json).
// Version 6 (D2): twelve stock columns: 'customers.kundenart' → customer_type, 'hotends.platz/platz_fach/wechsler/vermisst' → tool_slot/slot_compartment/changer/missing,
//   locations: three columns to materials/only_status/only_accessories, printers.camera_url,
//   'purchase_receipt_devices.beleg_id/inklusive' → receipt_id/included, 'spools.wiegen_g' → weigh_g.
// Version 7 (D3): 24 columns of the wishes and their messages: 'wishes.gast_antwort/gast_hinweis/gesehen/farben_mehr/zweck/wunsch_bis/abhol_hinweis/abholbereit'/
//   'foto_fertig/foto_fertig_gesendet/termin_*/pforte_*/gast_gelesen_bis', 'wish_messages.von/pforte_id', 'wish_images.pforte_id/message_pforte_id' (see COLUMN_RENAMES).
//   The columns named like a key of the sync table carry its English name (shared/sync-names.js); the wire does not change.
// Version 8 (D4): the gateway part of the app database: 24 columns of gateway_guests, gateway_deletion, gateway_deletion_log, gateway_block_pending,
//   gateway_delete_pending, gateway_delete_times and gateway_inquiry_open; table 'pforte_dateien' → gateway_files (6 columns), 'pforte_geloescht' → gateway_deleted (1 column).
//   The gateway database and the wire do not change (the names of shared/sync-names.js stay the wire names).
// Version 9 (K1): the fields of the setting backup_encryption inside its JSON text: 'an/schluessel/seit' → enabled/key/since, the German fields stay as an echo
//   (a previous version must never see the encryption as off, lib/auth/backup-setting.js). The setting key and the packages are unchanged except that the
//   field 'art' of layerholm-migration.json is `kind` now (lib/core/package-info.js; both are read).
// Version 10 (J1): five setting keys of the scale and the device id ('scale_geraete' → scale_devices, 'scale_lager' → scale_stock, 'scale_leser_key' → scale_reader_key,
//   'scale_stufe2' → scale_level2, 'geraet_kennung' → device_id) and the field 'zuletzt' of every entry of scale_devices (→ last_seen, lib/db/values-json.js).
//   What the scale firmware sends or reads does not change (the keys are server settings only).
// Version 12 ('appspeicher'): setting 'update_stand' is update_state, its fields 'geprueft_ms', 'geprueft', 'fehler' are checked_ms, checked_at, error (lib/db/values-json.js).
// Version 13 ('namen2'): the keys of the setting 'pforte_katalog' (advice catalog) are English (questions, answers, points, exclusions, follow_up, short; lib/db/values-json.js).
//   The gateway database moves the same keys of its catalog and of the suggestion of every wish (VALUES_VERSION of the gateway).
// Names added later carry their version (TABLE_SINCE, COLUMN_SINCE, SETTING_SINCE); the rollback renames them back step by step (lib/db/names-steps.js).
// server.js creates the backup before the switch (beforeUpdateTryEncrypted, one copy for update and switch); if it fails, the app does not start.
// Rollback to the old version: lib/db/names-rollback.js restores that copy (without it the old version does not know the new names).
// Old backups stay restorable: when restoring (lib/db/trash.js), oldTableName/oldColumnName read the old names from the backup,
// settingsRename renames the keys. Unchanged (stage 3): columns that appear as API fields or in the sync with the gateway.

/** Version of this migration (PRAGMA user_version of the app database) */
export const NAMES_VERSION = 23;

/** Rename history up to NAMES_VERSION 13 as data (old name -> new name, plus the version of each step): lib/db/legacy/names-history.json */
const HISTORY = JSON.parse(fs.readFileSync(new URL('./legacy/names-history.json', import.meta.url), 'utf8'));

/** Renames of the packages of the English-names work (layerholm/legacy/names-p<N>.json, merged by shared/legacy-files.js) */
const EXTRA = legacyNames(fileURLToPath(new URL('../../legacy/', import.meta.url)));

/**
 * Per-table maps of history and extra entries merged (an entry of the extra part wins).
 * @param {Record<string, Record<string, any>>} base history
 * @param {Record<string, Record<string, any>>} extra extra entries
 * @returns {Record<string, Record<string, any>>}
 */
function mergeTables(base, extra) {
  return Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(extra)])].map((t) => [t, Object.freeze({ ...base[t], ...extra[t] })]));
}

/** Setting key old → new (column settings.key) */
export const SETTING_RENAMES = Object.freeze({ ...HISTORY.settings, ...EXTRA.settings });

/**
 * The old name of a setting (before the rename to English), or the name itself if it never had another one. A start before the migration still
 * finds the setting under the old name.
 * @param {string} name current name of the setting
 * @returns {string}
 */
export const oldSettingName = (name) => Object.keys(SETTING_RENAMES).find((old) => SETTING_RENAMES[/** @type {keyof typeof SETTING_RENAMES} */ (old)] === name) ?? name;

/** Table old → new */
export const TABLE_RENAMES = Object.freeze({ ...HISTORY.tables, ...EXTRA.tables });

/** Columns old → new, per table under its new name */
export const COLUMN_RENAMES = Object.freeze(mergeTables(HISTORY.columns, EXTRA.columns));

/** NAMES_VERSION of the first English table and column names (R32 stage 2); an entry without a SINCE entry counts from here */
export const TABLES_VERSION = 1;

/**
 * Steps after TABLES_VERSION: the NAMES_VERSION whose update introduced the new name of an entry (P0a). The way back to a previous version
 * (`--values-back`, lib/db/names-steps.js) renames back every entry whose number is higher than the NAMES_VERSION of that version. An entry that is
 * missing here counts as TABLES_VERSION. Rule: every column is renamed once, directly to its final name (a second hop would break old backups).
 * Table: old table name → version. Column: table (new name) → old column name → version. Setting: old key → version.
 */
export const TABLE_SINCE = /** @type {Record<string, number>} */ (Object.freeze({ ...HISTORY.tableSince, ...EXTRA.tableSince }));
export const COLUMN_SINCE = Object.freeze(mergeTables(HISTORY.columnSince, EXTRA.columnSince));
export const SETTING_SINCE = /** @type {Record<string, number>} */ (Object.freeze({ ...HISTORY.settingSince, ...EXTRA.settingSince }));

/**
 * What the forward and the backward move work from: version, the three rename tables and their SINCE tables (tests pass their own).
 * @typedef {{ version: number, tables: Record<string, string>, columns: Record<string, Record<string, string>>, settings: Record<string, string>,
 *   tableSince: Record<string, number>, columnSince: Record<string, Record<string, number>>, settingSince: Record<string, number> }} NameRules
 */
/** @type {NameRules} */
export const RULES = Object.freeze({
  version: NAMES_VERSION, tables: TABLE_RENAMES, columns: COLUMN_RENAMES, settings: SETTING_RENAMES,
  tableSince: TABLE_SINCE, columnSince: COLUMN_SINCE, settingSince: SETTING_SINCE,
});

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { legacyNames } from '../../shared/legacy-files.js';
import { settingSet } from '../core/setting-save.js';
import { BEFORE_DAYS, DAY_MS } from './names-before.js';
import { valuesMigrationNeeded, valuesRename, defaultsRename } from './values-migration.js';
import { plural } from '../util/util.js';

/** Triggers and indexes with old names: dropped, setupSchema creates them again under the new name (lib/db/legacy/names-history.json) */
const OLD_OBJECTS = Object.freeze(HISTORY.oldObjects);

/** new table name → old */
const TABLE_OLD = Object.freeze(Object.fromEntries(Object.entries(TABLE_RENAMES).map(([old, now]) => [now, old])));

/**
 * Old name of a table (for backups from before R32).
 * @param {string} table new name
 * @returns {string} old name, equal to the new one if the table was never renamed
 */
export function oldTableName(table) {
  return TABLE_OLD[table] || table;
}

/**
 * Old name of a column (for backups from before R32).
 * @param {string} table new table name
 * @param {string} column new column name
 * @returns {string} old name, equal to the new one if the column was never renamed
 */
export function oldColumnName(table, column) {
  const map = /** @type {Record<string, string>} */ (COLUMN_RENAMES[/** @type {keyof typeof COLUMN_RENAMES} */ (table)] || {});
  return Object.keys(map).find((old) => map[old] === column) || column;
}

/**
 * New name of a table (for trash entries and packages from before the switch).
 * @param {string} table old or new name
 * @returns {string} new name, equal to the given one if the table was never renamed
 */
export function newTableName(table) {
  return Object.hasOwn(TABLE_RENAMES, table) ? TABLE_RENAMES[/** @type {keyof typeof TABLE_RENAMES} */ (table)] : table;
}

/**
 * New name of a column (for trash entries from before the switch).
 * @param {string} table new table name
 * @param {string} column old or new column name
 * @returns {string} new name, equal to the given one if the column was never renamed
 */
export function newColumnName(table, column) {
  const map = /** @type {Record<string, string>} */ (COLUMN_RENAMES[/** @type {keyof typeof COLUMN_RENAMES} */ (table)] || {});
  return Object.hasOwn(map, column) ? map[column] : column;
}

/**
 * Is there an object of this type with this name?
 * @param {import('../core/types.js').Db} db
 * @param {string} type 'table' | 'trigger' | 'index'
 * @param {string} name Name
 * @param {string} [schema] 'main' (default) or 'bk'
 * @returns {boolean}
 */
export function objectExists(db, type, name, schema = 'main') {
  return !!db.prepare(`SELECT 1 FROM ${schema}.sqlite_master WHERE type = ? AND name = ?`).get(type, name);
}

/**
 * Does the database still carry old names that a migration changes (table without a new sibling, column without a new one, setting key)? Then the start
 * saves the state before it migrates. If old and new table lie side by side (rollback without restoring), this is no migration with a
 * backup: namesMigrate sets the old data aside or drops it if it is empty; so "yes" does not stay permanently.
 * @param {import('../core/types.js').Db} db
 * @param {NameRules} [rules] the rename tables (tests pass their own)
 * @returns {boolean}
 */
export function namesMigrationNeeded(db, rules = RULES) {
  if (Object.entries(rules.tables).some(([old, now]) => objectExists(db, 'table', old) && !objectExists(db, 'table', now))) return true;
  if (objectExists(db, 'table', 'settings') && Object.keys(rules.settings).some((k) => db.prepare('SELECT 1 FROM settings WHERE key = ?').get(k))) return true;
  if (Object.entries(rules.columns).some(([table, map]) => objectExists(db, 'table', table) && columnsOld(db, table, map, true).length > 0)) return true;
  return valuesMigrationNeeded(db);
}

/**
 * Columns of a table that still carry the old name (and whose new name is missing; with both also those whose new name sits next to it).
 * @param {import('../core/types.js').Db} db
 * @param {string} table table (new name)
 * @param {Record<string, string>} map old → new
 * @param {boolean} [both] also count old columns next to which the new one already exists (R11)
 * @returns {string[]} old names
 */
function columnsOld(db, table, map, both = false) {
  const have = new Set(db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => c.name));
  return Object.keys(map).filter((old) => have.has(old) && (both || !have.has(map[old])));
}

/** Keywords whose values never appear in the log (passwords, keys) */
const SECRET_RE = /key|pass|encryption|verschl|schluessel|secret|token/i;

/**
 * Value for the log: shortened, not at all for secret keys.
 * @param {string} key setting key
 * @param {unknown} value value
 * @returns {string}
 */
function valueShow(key, value) {
  if (SECRET_RE.test(key)) return '(Wert nicht ausgegeben)';
  const text = String(value);
  return text.length > SHOW_MAX ? `${text.slice(0, SHOW_MAX)}…` : text;
}
/** this many characters of a discarded value appear in the log */
const SHOW_MAX = 80;

/**
 * Old and new key both exist: the new one wins, the old one is dropped; a differing old value goes to the log.
 * @param {import('../core/types.js').Db} db
 * @param {string} old old key
 * @param {string} now new key
 * @param {unknown} differs old value if it differs from the new one, else null
 * @returns {void}
 */
function settingBoth(db, old, now, differs) {
  db.prepare('DELETE FROM settings WHERE key = ?').run(old);
  if (differs === null) return;
  console.log(`WARNUNG: Einstellung „${now}“ steht neu und alt (${old}) mit verschiedenen Werten da. `
    + `Es gilt der neue Wert; der alte war: ${valueShow(`${old}${now}`, differs)}`);
}

/**
 * Rename setting keys. If the new key already exists, it wins and the old entry is dropped. If the old value differs
 * (the previous version changed it after a rollback), key and old value go to the log; secret values stay out.
 * Runs in the caller's transaction.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, string>} [renames] old → new (tests pass their own)
 * @returns {number} number of renamed keys
 */
export function settingsRename(db, renames = SETTING_RENAMES) {
  if (!objectExists(db, 'table', 'settings')) return 0;
  let n = 0;
  for (const [old, now] of Object.entries(renames)) {
    const was = /** @type {{ value: unknown }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(old));
    if (!was) continue;
    const have = /** @type {{ value: unknown }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(now));
    if (have) settingBoth(db, old, now, was.value === have.value ? null : was.value);
    else db.prepare('UPDATE settings SET key = ? WHERE key = ?').run(now, old);
    n++;
  }
  return n;
}

/**
 * Rename tables if the old one exists and the new one is missing. If both exist (the previous version ran on this database after a rollback),
 * the migration never discards silently: if the old one is empty or part of the new one, it is dropped; otherwise it is set aside under a name with a date
 * and reported in `aside`.
 * @param {import('../core/types.js').Db} db
 * @param {() => void} step checkpoint after each step (tests abort here)
 * @param {AsideEntry[]} aside collects what was set aside
 * @param {Record<string, string>} [renames] old → new
 * @returns {number} number of renamed tables
 */
function tablesRename(db, step, aside, renames = TABLE_RENAMES) {
  let n = 0;
  for (const [old, now] of Object.entries(renames)) {
    if (!objectExists(db, 'table', old)) continue;
    if (objectExists(db, 'table', now)) { tableBoth(db, old, now, aside); step(); continue; }
    db.exec(`ALTER TABLE "${old}" RENAME TO "${now}"`);
    n++; step();
  }
  return n;
}

/**
 * What was set aside: old table, rows, new name, day.
 * @typedef {{ table: string, rows: number, to: string, at: string }} AsideEntry
 */

/**
 * Old and new table lie side by side.
 * @param {import('../core/types.js').Db} db
 * @param {string} old old name
 * @param {string} now new name
 * @param {AsideEntry[]} aside collecting list
 * @returns {void}
 */
export function tableBoth(db, old, now, aside) {
  const rows = Number(/** @type {{ n: number }} */ (db.prepare(`SELECT COUNT(*) AS n FROM "${old}"`).get()).n);
  if (rows === 0 || tablePart(db, old, now)) {
    db.exec(`DROP TABLE "${old}"`);
    console.log(`Hinweis: Alte Tabelle „${old}“ (${rows} ${plural(rows, 'Zeile', 'Zeilen')}, ${rows ? 'alles auch in' : 'leer neben'} „${now}“) entfernt.`);
    return;
  }
  const at = new Date().toISOString().slice(0, DAY_LENGTH);
  let to = `${old}_aside_${at.replace(/-/g, '')}`;
  for (let i = 2; objectExists(db, 'table', to); i++) to = `${old}_aside_${at.replace(/-/g, '')}_${i}`;
  db.exec(`ALTER TABLE "${old}" RENAME TO "${to}"`);
  aside.push({ table: old, rows, to, at });
  console.log(`WARNUNG: Alte Tabelle „${old}“ hat ${rows} ${plural(rows, 'Zeile, die', 'Zeilen, die')} in „${now}“ ${plural(rows,
      'fehlt. Sie liegt', 'fehlen. Sie liegt')} jetzt als „${to}“ beiseite und geht nicht verloren. `
    + 'Prüfe den Inhalt (Mehr › Status & Updates zeigt den Hinweis), übernimm, was du brauchst, und lösche die Tabelle danach: node lib/db/names-rollback.js --drop-aside. '
    + `Sonst löscht die App sie nach ${BEFORE_DAYS} Tagen von selbst.`);
}
/** Length of YYYY-MM-DD */
export const DAY_LENGTH = 10;

/**
 * Is every row of the old table already in the new one? (Columns compared by position; if the layout differs, the answer is no)
 * @param {import('../core/types.js').Db} db
 * @param {string} old old name
 * @param {string} now new name
 * @returns {boolean}
 */
function tablePart(db, old, now) {
  try {
    return Number(/** @type {{ n: number }} */ (db.prepare(`SELECT COUNT(*) AS n FROM (SELECT * FROM "${old}" EXCEPT SELECT * FROM "${now}")`).get()).n) === 0;
  } catch { return false; /* different table layout: not comparable, so "not contained" */ }
}

/**
 * Rename columns if the old one exists and the new one is missing.
 * @param {import('../core/types.js').Db} db
 * @param {() => void} step checkpoint after each step
 * @param {Record<string, Record<string, string>>} [renames] table → old → new
 * @returns {number} number of renamed columns
 */
function columnsRename(db, step, renames = COLUMN_RENAMES) {
  let n = 0;
  for (const [table, map] of Object.entries(renames)) {
    if (objectExists(db, 'table', table)) n += tableColumnsRename(db, table, map, step);
  }
  return n;
}

/**
 * Rename columns of a table.
 * @param {import('../core/types.js').Db} db
 * @param {string} table table (new name)
 * @param {Record<string, string>} map old → new
 * @param {() => void} step checkpoint after each step
 * @returns {number} number of renamed columns
 */
function tableColumnsRename(db, table, map, step) {
  let n = 0;
  for (const old of columnsOld(db, table, map, true)) {
    const now = map[old];
    if (columnsOf(db, table).includes(now)) { columnAside(db, table, old, now); step(); continue; }
    db.exec(`ALTER TABLE "${table}" RENAME COLUMN "${old}" TO "${now}"`);
    n++; step();
  }
  return n;
}

/**
 * Column names of a table.
 * @param {import('../core/types.js').Db} db
 * @param {string} table table
 * @returns {string[]}
 */
export function columnsOf(db, table) {
  return /** @type {{ name: string }[]} */ (db.prepare(`PRAGMA table_info("${table}")`).all()).map((c) => c.name);
}

/**
 * Old and new column stand side by side (R11: the previous version ran on the renamed database and `addCol` made the old one again). Nothing is
 * overwritten and nothing is dropped: the column that is in the way is renamed to <name>_aside_YYYYMMDD (its data stays readable) and the log says so.
 * @param {import('../core/types.js').Db} db
 * @param {string} table table
 * @param {string} column the column to put aside
 * @param {string} other the column with the other name (named in the log)
 * @returns {string} the name the column has now
 */
export function columnAside(db, table, column, other) {
  const have = new Set(columnsOf(db, table)), day = new Date().toISOString().slice(0, DAY_LENGTH).replace(/-/g, '');
  let to = `${column}_aside_${day}`;
  for (let i = 2; have.has(to); i++) to = `${column}_aside_${day}_${i}`;
  db.exec(`ALTER TABLE "${table}" RENAME COLUMN "${column}" TO "${to}"`);
  console.log(`WARNUNG: In „${table}“ standen die Spalten „${column}“ und „${other}“ nebeneinander. „${column}“ liegt jetzt als „${to}“ beiseite und geht nicht verloren. `
    + 'Prüfe den Inhalt, übernimm, was du brauchst, und lasse die Spalte dann einen Entwickler entfernen.');
  return to;
}

/**
 * Only a table that this migration could have set aside may be listed or dropped: the name must match the aside pattern
 * and its prefix must be an old table name from TABLE_RENAMES. The setting can come from an imported package (a12bd3-1).
 * @param {string} name
 * @returns {boolean}
 */
function asideTable(name) {
  const m = ASIDE_NAME.exec(name);
  return !!m && Object.hasOwn(TABLE_RENAMES, m[1]);
}

/** Setting with the list of old tables set aside (hint in More › Status) */
export const ASIDE_SETTING = 'names_aside';

/**
 * Record tables set aside in the setting (added to earlier ones). Runs in the migration transaction.
 * @param {import('../core/types.js').Db} db
 * @param {AsideEntry[]} aside newly set aside
 * @returns {void}
 */
export function asideNote(db, aside) {
  if (!aside.length || !objectExists(db, 'table', 'settings')) return;
  const list = [...namesAsideList(db), ...aside];
  settingSet(db, ASIDE_SETTING, list);
}

/**
 * Old tables that the migration set aside and that still exist.
 * @param {import('../core/types.js').Db} db
 * @returns {AsideEntry[]}
 */
export function namesAsideList(db) {
  try {
    const row = /** @type {{ value: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(ASIDE_SETTING));
    const list = row ? JSON.parse(row.value) : [];
    return Array.isArray(list) ? list.filter((e) => e && typeof e.to === 'string' && asideTable(e.to) && objectExists(db, 'table', e.to)) : [];
  } catch { return []; /* setting unreadable: no hint */ }
}

/**
 * Delete tables set aside (after the operator has checked them) and remove the hint.
 * @param {import('../core/types.js').Db} db
 * @returns {number} number of deleted tables
 */
export function namesAsideDrop(db) {
  const list = namesAsideList(db);
  for (const e of list) db.exec(`DROP TABLE "${e.to}"`);
  db.prepare('DELETE FROM settings WHERE key = ?').run(ASIDE_SETTING);
  return list.length;
}

/** Name of a table set aside: <old name>_aside_YYYYMMDD[_n] */
const ASIDE_NAME = /^(.+)_aside_(\d{4})(\d{2})(\d{2})(?:_\d+)?$/;

/**
 * Delete tables set aside that are older than the deadline (k12d2-5: they hold names and wishes that neither guest deletion nor data export reaches).
 * The search goes by the table name (the date is in it), not by the setting: if that is missing, the deadline applies anyway.
 * @param {import('../core/types.js').Db} db
 * @param {number} [now] point in time (ms)
 * @param {number} [days] deadline in days (BEFORE_DAYS, like the copies before an update)
 * @returns {string[]} deleted tables
 */
export function namesAsideExpire(db, now = Date.now(), days = BEFORE_DAYS) {
  const found = /** @type {{ name: string }[]} */ (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%\\_aside\\_%' ESCAPE '\\'").all());
  const dropped = [];
  for (const { name } of found) {
    const m = ASIDE_NAME.exec(name);
    if (!m || !Object.hasOwn(TABLE_RENAMES, m[1])) continue;
    const [, , year, month, day] = m;
    if (now - Date.parse(`${year}-${month}-${day}`) <= days * DAY_MS) continue;
    db.exec(`DROP TABLE "${name}"`);
    dropped.push(name);
  }
  if (dropped.length) {
    const rest = namesAsideList(db);
    if (rest.length) settingSet(db, ASIDE_SETTING, rest); else db.prepare('DELETE FROM settings WHERE key = ?').run(ASIDE_SETTING);
  }
  return dropped;
}

/** No checkpoint (normal case). @returns {void} */
function noStep() { /* nothing to do */ }

/** The counts of a switch in words. @param {{ settings: number, tables: number, columns: number, values: number }} done @returns {string} */
const migratedText = (done) => [[done.tables, 'Tabelle', 'Tabellen'], [done.columns, 'Spalte', 'Spalten'], [done.settings, 'Einstellung', 'Einstellungen'],
  [done.values, 'gespeicherter Wert', 'gespeicherte Werte']].map(([n, one, many]) => `${n} ${plural(n, String(one), String(many))}`).join(', ');

/**
 * Switch the database to the English names: one transaction (BEGIN IMMEDIATE … COMMIT), ROLLBACK on error, unchanged afterwards.
 * Runs before createCoreTables so the tables with the new name do not appear empty next to the old ones.
 * @param {import('../core/types.js').Db} db
 * @param {{ step?: () => void, rules?: NameRules }} [opt] step: checkpoint after each sub-step, rules: own renames (both for tests only)
 * @returns {{ settings: number, tables: number, columns: number, values: number, aside: AsideEntry[] }} aside: old tables that were set aside
 */
export function namesMigrate(db, { step = noStep, rules = RULES } = {}) {
  /** @type {{ settings: number, tables: number, columns: number, values: number, aside: AsideEntry[] }} */
  const done = { settings: 0, tables: 0, columns: 0, values: 0, aside: [] };
  db.exec('BEGIN IMMEDIATE');
  try {
    done.tables = tablesRename(db, step, done.aside, rules.tables);
    done.columns = columnsRename(db, step, rules.columns);
    for (const [type, name] of OLD_OBJECTS) db.exec(`DROP ${type.toUpperCase()} IF EXISTS "${name}"`);
    step();
    done.settings = settingsRename(db, rules.settings);
    done.values = valuesRename(db, step);
    defaultsRename(db);
    asideNote(db, done.aside);
    step();
    db.exec(`PRAGMA user_version = ${rules.version}`);
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* already rolled back – the actual error e counts */ }
    throw e;
  }
  if (done.settings + done.tables + done.columns + done.values) {
    console.log(`Namen auf Englisch umgestellt: ${migratedText(done)}`);
  }
  return done;
}
