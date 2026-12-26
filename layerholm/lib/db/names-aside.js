// Database › names, columns and settings that were put aside (D1 of the field-name plan, R11).
// When an old and a new name stand side by side, the one in the way is renamed to <name>_aside_YYYYMMDD and nothing is dropped:
//   column: columnAside in lib/db/names-migration.js (forward) and lib/db/names-steps.js (way back), setting: settingAside in names-steps.js.
// Tables are noted in the setting names_aside (names-migration.js). Columns and settings carry the date in their name, so they are found by name:
// 'Mehr › Status' lists them (lib/db/names-hints.js) and `names-rollback.js --drop-aside` drops them after the owner has looked at them.
import { RULES } from './names-migration.js';

/** Name of something put aside: <old name>_aside_YYYYMMDD[_n] */
const ASIDE_NAME = /^(.+)_aside_(\d{4})(\d{2})(\d{2})(?:_\d+)?$/;

/**
 * What was put aside: a column of a table or a setting row.
 * @typedef {{ kind: 'column', table: string, name: string, was: string, at: string } | { kind: 'setting', name: string, was: string, at: string }} AsideItem
 */

/**
 * Split an aside name; only a name whose start is a known old name counts (a package or a user cannot make the app list or drop other things).
 * @param {string} name column name or setting key
 * @param {Set<string>} known old names from the rename tables
 * @returns {{ was: string, at: string }|null} old name and day (YYYY-MM-DD), null when the name does not fit
 */
function asideSplit(name, known) {
  const m = ASIDE_NAME.exec(name);
  if (!m) return null;
  const [, was, year, month, day] = m;
  return known.has(was) ? { was, at: `${year}-${month}-${day}` } : null;
}

/**
 * Columns that the rename moved aside.
 * @param {import('../core/types.js').Db} db database (reading is enough)
 * @param {import('./names-migration.js').NameRules} [rules] rename tables
 * @returns {AsideItem[]}
 */
export function asideColumns(db, rules = RULES) {
  const known = new Set(Object.values(rules.columns).flatMap((map) => Object.keys(map)));
  const rows = /** @type {{ tbl: string, col: string }[]} */ (db.prepare(`SELECT m.name AS tbl, p.name AS col FROM sqlite_master m, pragma_table_info(m.name) p
    WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND p.name LIKE '%\\_aside\\_%' ESCAPE '\\' ORDER BY m.name, p.cid`).all());
  /** @type {AsideItem[]} */
  const items = [];
  for (const r of rows) {
    const part = asideSplit(r.col, known);
    if (part) items.push({ kind: 'column', table: r.tbl, name: r.col, ...part });
  }
  return items;
}

/**
 * Setting rows that the way back moved aside (the values stay in the database and are never listed).
 * @param {import('../core/types.js').Db} db database (reading is enough)
 * @param {import('./names-migration.js').NameRules} [rules] rename tables
 * @returns {AsideItem[]}
 */
export function asideSettings(db, rules = RULES) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'settings'").get()) return [];
  const known = new Set(Object.keys(rules.settings));
  const keys = /** @type {{ key: string }[]} */ (db.prepare("SELECT key FROM settings WHERE key LIKE '%\\_aside\\_%' ESCAPE '\\' ORDER BY key").all());
  /** @type {AsideItem[]} */
  const items = [];
  for (const { key } of keys) {
    const part = asideSplit(key, known);
    if (part) items.push({ kind: 'setting', name: key, ...part });
  }
  return items;
}

/**
 * Drop what was put aside: columns (a column that SQLite cannot drop, for example one inside an index, stays and is named in `failed`) and setting rows.
 * @param {import('../core/types.js').Db} db database
 * @param {import('./names-migration.js').NameRules} [rules] rename tables
 * @returns {{ columns: number, settings: number, failed: string[] }}
 */
export function asideDropMore(db, rules = RULES) {
  const done = { columns: 0, settings: 0, failed: /** @type {string[]} */ ([]) };
  for (const c of asideColumns(db, rules)) {
    if (c.kind !== 'column') continue;
    try { db.exec(`ALTER TABLE "${c.table}" DROP COLUMN "${c.name}"`); done.columns++; } catch { done.failed.push(`${c.table}.${c.name}`); /* index or trigger in the way */ }
  }
  for (const s of asideSettings(db, rules)) {
    db.prepare('DELETE FROM settings WHERE key = ?').run(s.name);
    done.settings++;
  }
  return done;
}
