// Database › names, the way back by steps (P0a of the field-name plan, R32 follow-up).
// Every new table, column or setting name carries the NAMES_VERSION whose update introduced it (TABLE_SINCE, COLUMN_SINCE, SETTING_SINCE in
// lib/db/names-migration.js; no entry = TABLES_VERSION). A previous version reads the names of its own NAMES_VERSION and the older ones. When it runs on a
// database with a later name, `addCol` and `CREATE TABLE IF NOT EXISTS` put an empty old column or table next to the new one and the data looks gone.
// So `--values-back` (lib/db/names-rollback.js, called by install.sh --rollback and rollback-windows.ps1 when no copy has to be restored) renames every
// entry back whose version is higher than the one of the previous version: one transaction, a copy of the running database first, nothing lost.
// Old and new name side by side (R11): the one in the way is put aside under <name>_aside_YYYYMMDD, never overwritten.
import { objectExists, columnsOf, columnAside, tableBoth, asideNote, RULES, TABLES_VERSION } from './names-migration.js';

/**
 * One rename on the way back.
 * @typedef {{ kind: 'table', from: string, to: string } | { kind: 'column', table: string, from: string, to: string } | { kind: 'setting', from: string, to: string }} NameStep
 */

/** Setting rows are put aside under this key when the old key is in the way */
const ASIDE_KEY = '_aside_';

/**
 * Plan: which new names are there that the previous version does not know?
 * @param {import('../core/types.js').Db} db database (reading is enough)
 * @param {number} known NAMES_VERSION of the previous version (below TABLES_VERSION a copy is restored instead, nothing to plan)
 * @param {import('./names-migration.js').NameRules} [rules] rename tables with their SINCE tables
 * @returns {NameStep[]} renames, in the order columns, tables, settings (a column goes back while its table still has the new name)
 */
export function stepsBackList(db, known, rules = RULES) {
  if (known < TABLES_VERSION) return [];
  return [...columnSteps(db, known, rules), ...tableSteps(db, known, rules), ...settingSteps(db, known, rules)];
}

/**
 * Columns of a later version that are there under the new name.
 * @param {import('../core/types.js').Db} db database
 * @param {number} known NAMES_VERSION of the previous version
 * @param {import('./names-migration.js').NameRules} rules rename tables
 * @returns {NameStep[]}
 */
function columnSteps(db, known, rules) {
  /** @type {NameStep[]} */
  const steps = [];
  for (const [table, map] of Object.entries(rules.columns)) {
    const have = objectExists(db, 'table', table) ? new Set(columnsOf(db, table)) : new Set();
    const later = Object.entries(map).filter(([old, now]) => (rules.columnSince[table]?.[old] ?? TABLES_VERSION) > known && have.has(now));
    for (const [old, now] of later) steps.push({ kind: 'column', table, from: now, to: old });
  }
  return steps;
}

/**
 * Tables of a later version that are there under the new name.
 * @param {import('../core/types.js').Db} db database
 * @param {number} known NAMES_VERSION of the previous version
 * @param {import('./names-migration.js').NameRules} rules rename tables
 * @returns {NameStep[]}
 */
function tableSteps(db, known, rules) {
  const later = Object.entries(rules.tables).filter(([old, now]) => (rules.tableSince[old] ?? TABLES_VERSION) > known && objectExists(db, 'table', now));
  return later.map(([old, now]) => ({ kind: 'table', from: now, to: old }));
}

/**
 * Setting keys of a later version that are there under the new key.
 * @param {import('../core/types.js').Db} db database
 * @param {number} known NAMES_VERSION of the previous version
 * @param {import('./names-migration.js').NameRules} rules rename tables
 * @returns {NameStep[]}
 */
function settingSteps(db, known, rules) {
  if (!objectExists(db, 'table', 'settings')) return [];
  const has = db.prepare('SELECT 1 FROM settings WHERE key = ?');
  const later = Object.entries(rules.settings).filter(([old, now]) => (rules.settingSince[old] ?? TABLES_VERSION) > known && has.get(now));
  return later.map(([old, now]) => ({ kind: 'setting', from: now, to: old }));
}

/**
 * A setting under the old key is in the way: it moves to <key>_aside_YYYYMMDD (the value stays), then the new key can take its place.
 * @param {import('../core/types.js').Db} db database (open transaction)
 * @param {string} key the old key that is in the way
 * @returns {string} the key the value has now
 */
function settingAside(db, key) {
  const day = new Date().toISOString().slice(0, 'YYYY-MM-DD'.length).replace(/-/g, '');
  let to = `${key}${ASIDE_KEY}${day}`;
  for (let i = 2; db.prepare('SELECT 1 FROM settings WHERE key = ?').get(to); i++) to = `${key}${ASIDE_KEY}${day}_${i}`;
  db.prepare('UPDATE settings SET key = ? WHERE key = ?').run(to, key);
  console.log(`WARNUNG: Die Einstellung „${key}“ stand neben ihrem neuen Namen da. Sie liegt jetzt als „${to}“ beiseite und geht nicht verloren.`);
  return to;
}

/**
 * Do one rename back (the caller holds the transaction).
 * @param {import('../core/types.js').Db} db database
 * @param {NameStep} one the rename
 * @param {import('./names-migration.js').AsideEntry[]} aside tables put aside are listed here
 * @returns {void}
 */
function stepRun(db, one, aside) {
  if (one.kind === 'column') {
    if (columnsOf(db, one.table).includes(one.to)) columnAside(db, one.table, one.to, one.from);
    db.exec(`ALTER TABLE "${one.table}" RENAME COLUMN "${one.from}" TO "${one.to}"`);
  } else if (one.kind === 'table') {
    if (objectExists(db, 'table', one.to)) tableBoth(db, one.to, one.from, aside);
    db.exec(`ALTER TABLE "${one.from}" RENAME TO "${one.to}"`);
  } else {
    if (db.prepare('SELECT 1 FROM settings WHERE key = ?').get(one.to)) settingAside(db, one.to);
    db.prepare('UPDATE settings SET key = ? WHERE key = ?').run(one.to, one.from);
  }
}

/**
 * The keys of one trash entry back to the old names (an entry made since the update carries the new table and column names; the previous version
 * would put them back into a table it does not have). Entries that carry old names already stay.
 * @param {string} text stored data of the entry
 * @param {NameStep[]} steps renames of this way back
 * @returns {string|null} new text, null when nothing changes or the text is no entry
 */
function trashKeysBack(text, steps) {
  let entry;
  try { entry = JSON.parse(text); } catch { return null; /* unreadable entries stay hidden, as everywhere */ }
  if (!entry || typeof entry.rows !== 'object' || !entry.rows) return null;
  const rows = /** @type {Record<string, any[]>} */ ({});
  for (const [table, lines] of Object.entries(entry.rows)) {
    const columns = new Map(steps.filter((s) => s.kind === 'column' && s.table === table).map((s) => [s.from, s.to]));
    const name = steps.find((s) => s.kind === 'table' && s.from === table)?.to ?? table;
    rows[name] = Array.isArray(lines) ? lines.map((r) => (r && typeof r === 'object'
      ? Object.fromEntries(Object.entries(r).map(([k, v]) => [columns.get(k) ?? k, v])) : r)) : /** @type {any} */ (lines);
  }
  const next = JSON.stringify({ ...entry, rows });
  return next === text ? null : next;
}

/**
 * Trash entries: table and column keys back to the old names.
 * @param {import('../core/types.js').Db} db database (open transaction)
 * @param {NameStep[]} steps renames of this way back
 * @returns {number} entries changed
 */
function trashNamesBack(db, steps) {
  if (!steps.some((s) => s.kind !== 'setting') || !columnsOf(db, 'trash').includes('data')) return 0;
  const set = db.prepare('UPDATE trash SET data = ? WHERE id = ?');
  let n = 0;
  for (const t of /** @type {{ id: number, data: string }[]} */ (db.prepare('SELECT id, data FROM trash').all())) {
    const next = trashKeysBack(String(t.data), steps);
    if (next) { set.run(next, t.id); n++; }
  }
  return n;
}

/**
 * Rename every name back that the previous version does not know. Runs in the transaction of the caller; any error leaves the rollback to the caller.
 * @param {import('../core/types.js').Db} db database (open transaction)
 * @param {number} known NAMES_VERSION of the previous version
 * @param {{ rules?: import('./names-migration.js').NameRules, step?: () => void }} [opt] rules: own rename tables, step: checkpoint after each rename (tests abort here)
 * @returns {{ columns: number, tables: number, settings: number, trash: number }} renames done and trash entries changed
 */
export function stepsBack(db, known, { rules = RULES, step } = {}) {
  const steps = stepsBackList(db, known, rules), aside = /** @type {import('./names-migration.js').AsideEntry[]} */ ([]);
  const done = { columns: 0, tables: 0, settings: 0, trash: 0 };
  for (const one of steps) { stepRun(db, one, aside); done[/** @type {'columns'|'tables'|'settings'} */ (`${one.kind}s`)]++; step?.(); }
  done.trash = trashNamesBack(db, steps);
  asideNote(db, aside);
  return done;
}
