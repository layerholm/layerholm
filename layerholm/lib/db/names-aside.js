// Database › tables, columns and settings that were put aside. Until the beta, a rename that found the old and the new name side by side renamed the
// one in the way to <name>_aside_YYYYMMDD and dropped nothing. Installations that had this keep what was set aside:
// tables are noted in the setting names_aside, columns and settings carry the date in their name, so they are found by name. 'Mehr › Status' lists
// them (lib/db/names-hints.js), `names-rollback.js --drop-aside` drops them after the owner has looked at them, tables also go on their own.
import { settingSet } from '../core/setting-save.js';
import { tableExists } from '../util/util.js';
import { BEFORE_DAYS, DAY_MS } from './names-before.js';

/** Setting with the list of tables put aside */
export const ASIDE_SETTING = 'names_aside';

/** Name of something put aside: <old name>_aside_YYYYMMDD[_n] */
const ASIDE_NAME = /^(.+)_aside_(\d{4})(\d{2})(\d{2})(?:_\d+)?$/;

/**
 * A table set aside: old table, rows, new name, day.
 * @typedef {{ table: string, rows: number, to: string, at: string }} AsideEntry
 */

/**
 * What was put aside: a column of a table or a setting row.
 * @typedef {{ kind: 'column', table: string, name: string, was: string, at: string } | { kind: 'setting', name: string, was: string, at: string }} AsideItem
 */

/**
 * Split an aside name.
 * @param {string} name table name, column name or setting key
 * @returns {{ was: string, at: string }|null} old name and day (YYYY-MM-DD), null when the name does not fit
 */
function asideSplit(name) {
  const m = ASIDE_NAME.exec(name);
  if (!m) return null;
  const [, was, year, month, day] = m;
  return { was, at: `${year}-${month}-${day}` };
}

/**
 * Old tables that were set aside and still exist.
 * @param {import('../core/types.js').Db} db
 * @returns {AsideEntry[]}
 */
export function namesAsideList(db) {
  try {
    const row = /** @type {{ value: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(ASIDE_SETTING));
    const list = row ? JSON.parse(row.value) : [];
    return Array.isArray(list) ? list.filter((e) => e && typeof e.to === 'string' && asideSplit(e.to) && tableExists(db, e.to)) : [];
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
    const part = asideSplit(name);
    if (!part || now - Date.parse(part.at) <= days * DAY_MS) continue;
    db.exec(`DROP TABLE "${name}"`);
    dropped.push(name);
  }
  if (dropped.length) {
    const rest = namesAsideList(db);
    if (rest.length) settingSet(db, ASIDE_SETTING, rest); else db.prepare('DELETE FROM settings WHERE key = ?').run(ASIDE_SETTING);
  }
  return dropped;
}

/**
 * Columns that were moved aside.
 * @param {import('../core/types.js').Db} db database (reading is enough)
 * @returns {AsideItem[]}
 */
export function asideColumns(db) {
  const rows = /** @type {{ tbl: string, col: string }[]} */ (db.prepare(`SELECT m.name AS tbl, p.name AS col FROM sqlite_master m, pragma_table_info(m.name) p
    WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND p.name LIKE '%\\_aside\\_%' ESCAPE '\\' ORDER BY m.name, p.cid`).all());
  /** @type {AsideItem[]} */
  const items = [];
  for (const r of rows) {
    const part = asideSplit(r.col);
    if (part) items.push({ kind: 'column', table: r.tbl, name: r.col, ...part });
  }
  return items;
}

/**
 * Setting rows that were moved aside (the values stay in the database and are never listed).
 * @param {import('../core/types.js').Db} db database (reading is enough)
 * @returns {AsideItem[]}
 */
export function asideSettings(db) {
  if (!tableExists(db, 'settings')) return [];
  const keys = /** @type {{ key: string }[]} */ (db.prepare("SELECT key FROM settings WHERE key LIKE '%\\_aside\\_%' ESCAPE '\\' ORDER BY key").all());
  /** @type {AsideItem[]} */
  const items = [];
  for (const { key } of keys) {
    const part = asideSplit(key);
    if (part) items.push({ kind: 'setting', name: key, ...part });
  }
  return items;
}

/**
 * Drop the columns (a column that SQLite cannot drop, for example one inside an index, stays and is named in `failed`) and setting rows.
 * @param {import('../core/types.js').Db} db database
 * @returns {{ columns: number, settings: number, failed: string[] }}
 */
export function asideDropMore(db) {
  const done = { columns: 0, settings: 0, failed: /** @type {string[]} */ ([]) };
  for (const c of asideColumns(db)) {
    if (c.kind !== 'column') continue;
    try { db.exec(`ALTER TABLE "${c.table}" DROP COLUMN "${c.name}"`); done.columns++; } catch { done.failed.push(`${c.table}.${c.name}`); /* index or trigger in the way */ }
  }
  for (const s of asideSettings(db)) {
    db.prepare('DELETE FROM settings WHERE key = ?').run(s.name);
    done.settings++;
  }
  return done;
}
