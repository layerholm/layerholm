// Varieties without case sensitivity (concept Dec 1, F2, owner's decision): "Bambu PLA Rot" and "bambu pla rot" are
// the same variety. Before, the table sorts distinguished the spelling (UNIQUE without NOCASE), but part of the code did not – the
// profile (temperatures, minimum stock) was found or not depending on the view.
// Entry points: varietiesDuplicate (before the start: is a backup needed?) and varietiesWithoutLargeSmall (step in lib/db/schema.js migrate).
// Why rebuild the table: SQLite cannot change the collation of a column. With COLLATE NOCASE on manufacturer, material
// and color, every query on sorts compares without case, and UNIQUE prevents new duplicates. NOCASE applies to A–Z;
// umlauts (capital and small a-umlaut) are still distinguished by SQLite – hardly anyone spells them differently.

/** Columns that determine the variety */
const NAME_COLUMNS = ['manufacturer', 'material', 'color'];

/**
 * Is sorts already created without case sensitivity?
 * @param {import('../core/types.js').Db} db
 * @returns {boolean|null} null = the table does not exist yet
 */
function alreadySwitched(db) {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'sorts'").get();
  if (!row) return null;
  return /COLLATE NOCASE/i.test(String(row.sql));
}

/**
 * Are there varieties that differ only in spelling? Then the next start merges them – the caller creates
 * the "state before" beforehand (server.js).
 * @param {import('../core/types.js').Db} db
 * @returns {boolean}
 */
export function varietiesDuplicate(db) {
  if (alreadySwitched(db) !== false) return false;
  return !!db.prepare(`SELECT 1 FROM sorts GROUP BY lower(trim(manufacturer)), lower(trim(material)), lower(trim(color))
    HAVING COUNT(*) > 1 LIMIT 1`).get();
}

/** A value counts as empty (then a duplicate variety fills it). @param {unknown} v @returns {boolean} */
const empty = (v) => v === null || v === undefined || v === '';

/**
 * Merge extra fields (JSON): values of the kept variety win.
 * @param {unknown[]} values extra column, kept variety first
 * @returns {string|null}
 */
function mergedExtra(values) {
  const objects = values.map((w) => { try { return w ? JSON.parse(String(w)) : null; } catch { return null; /* broken JSON does not count */ } })
    .filter((o) => o && typeof o === 'object' && !Array.isArray(o));
  const raw = values.find((w) => !empty(w));
  if (!objects.length) return raw === undefined || raw === null ? null : String(raw);
  return JSON.stringify(Object.assign({}, ...objects.reverse()));
}

/**
 * Merge a group of identical varieties into one row: the oldest (smallest id) stays; empty fields are filled by the next duplicate variety,
 * notes are appended (without repetition), extra fields merged.
 * @param {Record<string, any>[]} group sorted by id
 * @param {string[]} columns all columns of sorts
 * @returns {Record<string, any>}
 */
function merge(group, columns) {
  const [keep, ...other] = group;
  const line = { ...keep };
  for (const s of columns) {
    if (s === 'id' || NAME_COLUMNS.includes(s)) continue;
    if (s === 'notes') line.notes = [...new Set(group.map((g) => String(g.notes ?? '').trim()).filter(Boolean))].join('\n') || keep.notes;
    else if (s === 'extra') line.extra = mergedExtra(group.map((g) => g.extra));
    else if (empty(line[s])) line[s] = other.map((g) => g[s]).find((v) => !empty(v)) ?? line[s];
  }
  return line;
}

/**
 * Write variety rows into a table and merge duplicates in the process – when converting (below) and when restoring an
 * older backup that still contains duplicates (lib/db/trash.js; otherwise the restore would fail on UNIQUE).
 * @param {import('../core/types.js').Db} db
 * @param {string} target table, e.g. "sorts" or "main.sorts"
 * @param {Record<string, any>[]} rows rows sorted by id
 * @param {string[]} columns columns to write
 * @returns {number} number of merged (dropped) duplicate varieties
 */
export function varietiesWrite(db, target, rows, columns) {
  const groups = new Map();
  for (const row of rows) {
    const key = NAME_COLUMNS.map((s) => String(row[s] ?? '').trim().toLowerCase()).join('|');
    groups.set(key, [...(groups.get(key) || []), row]);
  }
  const insert = db.prepare(`INSERT INTO ${target} (${columns.map((s) => `"${s}"`).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`);
  for (const group of groups.values()) {
    const line = merge(group, columns);
    insert.run(...columns.map((s) => line[s] ?? null));
  }
  return rows.length - groups.size;
}

/** The start could not back up the state before merging (encrypted): merge nothing this time (K1c) */
let mergeBlocked = false;
/**
 * Block merging for this run: without a backed-up state the start does not change the varieties, the next start tries again.
 * @returns {void}
 */
export function varietiesMergeBlock() { mergeBlocked = true; }

/**
 * Rebuild the table sorts without case sensitivity and merge duplicates (runs in the transaction of migrate()).
 * Repeatable: if the table is already converted, nothing happens.
 * @param {import('../core/types.js').Db} db
 * @returns {number} number of merged (removed) duplicate varieties
 */
export function varietiesWithoutLargeSmall(db) {
  if (mergeBlocked || alreadySwitched(db) !== false) return 0;
  const sql = String(db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'sorts'").get()?.sql);
  let replaced = 0;
  const newSql = sql.replace(/^CREATE TABLE (IF NOT EXISTS )?["`]?sorts["`]?\s*\(/i, 'CREATE TABLE sorts_new (')
    .replace(/\b(manufacturer|material|color) TEXT NOT NULL/g, (m) => { replaced++; return `${m} COLLATE NOCASE`; });
  if (replaced !== NAME_COLUMNS.length || !newSql.startsWith('CREATE TABLE sorts_new (')) throw new Error('Tabelle sorts: unerwarteter Aufbau, Umstellung abgebrochen');
  const columns = db.prepare('PRAGMA table_info(sorts)').all().map((c) => String(c.name));
  const rows = db.prepare('SELECT * FROM sorts ORDER BY id').all();
  db.exec(newSql);
  const removed = varietiesWrite(db, 'sorts_new', rows, columns);
  db.exec('DROP TABLE sorts; ALTER TABLE sorts_new RENAME TO sorts;');
  if (removed) console.log(`Sorten: ${removed} Doppel-Sorte(n) ohne Groß-/Kleinschreibung zusammengeführt (Stand vorher gesichert)`);
  return removed;
}
