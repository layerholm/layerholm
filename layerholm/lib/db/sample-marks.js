// Marks of the sample data. demo_rows (lib/core/demo.js) names the rows the sample data made. This module keeps a mark with its row when a backup is
// restored or an entry comes back from the trash, and marks the documents issued for a sample project. Invoices and payments are never sample data:
// the sample data makes none, a person issues them. So a mark never points to an invoice, and a restore deletes none.

/** Mark on documents of a sample project (user text, German). */
export const SAMPLE_MARK = 'Beispiel, keine echte Rechnung';
/** Tables no mark may point to. */
const NEVER_SAMPLE = ['invoices', 'payments', 'dunnings'];

/** Is there the table in this schema? @param {import('../core/types.js').Db} db @param {string} table @param {'main'|'bk'} [schema] @returns {boolean} */
export const hasTable = (db, table, schema = 'main') => !!db.prepare(`SELECT 1 FROM ${schema}.sqlite_master WHERE type = 'table' AND name = ?`).get(table);

/** All marks as "table:id". @param {import('../core/types.js').Db} db @returns {Set<string>} */
export const marksRead = (db) => new Set(hasTable(db, 'demo_rows')
  ? db.prepare('SELECT tbl, rid FROM demo_rows').all().map((r) => `${r.tbl}:${r.rid}`) : []);

/** Start of the file name of a test or sample document. @param {{ test?: unknown, sample?: unknown }} d @returns {string} */
export const fileMark = (d) => (d.test ? 'TEST_' : d.sample ? 'BEISPIEL_' : '');

/**
 * A line of a list made from the row `id` of `table`, marked `sample` when the sample data made that row.
 * @param {Set<string>} marks of marksRead
 * @param {string} table
 * @param {unknown} id
 * @param {any[]} cells the line
 * @returns {any[] & { sample?: true }}
 */
export const sampleLine = (marks, table, id, cells) => (marks.has(`${table}:${id}`) ? Object.assign(cells, { sample: /** @type {true} */ (true) }) : cells);

/**
 * Mark for the frozen data of a new document: a document of a sample project says so, a correction of such a document too.
 * A real document gets no field at all.
 * @param {import('../core/types.js').Db} db
 * @param {{ sample?: unknown, project_id?: unknown }} data
 * @returns {{ sample?: true }}
 */
export function sampleFlag(db, data) {
  if (data.sample) return { sample: true };
  if (data.project_id == null || !hasTable(db, 'demo_rows')) return {};
  return db.prepare("SELECT 1 FROM demo_rows WHERE tbl = 'projects' AND rid = ?").get(Number(data.project_id)) ? { sample: true } : {};
}

/**
 * The rows of a trash snapshot that are sample data.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any[]>} rows { table: [lines] }
 * @returns {string[]} "table:id"
 */
export function sampleRowsOf(db, rows) {
  const marks = marksRead(db);
  return Object.entries(rows).flatMap(([table, lines]) => lines.map((line) => `${table}:${line?.id}`)).filter((key) => marks.has(key));
}

/**
 * Note on trash entries without this list which of their rows are sample data, before the marks are replaced or removed.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
export function stampTrash(db) {
  if (!hasTable(db, 'trash') || !hasTable(db, 'demo_rows')) return;
  const update = db.prepare('UPDATE trash SET data = ? WHERE id = ?');
  for (const entry of /** @type {any[]} */ (db.prepare('SELECT id, data FROM trash').all())) {
    let data;
    try { data = JSON.parse(entry.data); } catch { continue; } // broken: stays as it is
    if (data.sample) continue;
    const sample = sampleRowsOf(db, data.rows || {});
    if (sample.length) update.run(JSON.stringify({ ...data, sample }), entry.id);
  }
}

/**
 * A row came back from the trash: its mark follows the entry, so a real row never inherits the mark left behind for this id.
 * @param {import('../core/types.js').Db} db
 * @param {string[]|undefined} sample list of the trash entry (entries from before this list leave the marks as they are)
 * @param {string} table
 * @param {number|undefined} id
 * @returns {void}
 */
export function markBack(db, sample, table, id) {
  if (!sample || id == null || !hasTable(db, 'demo_rows')) return;
  if (sample.includes(`${table}:${id}`)) db.prepare('INSERT OR IGNORE INTO demo_rows (tbl, rid) VALUES (?, ?)').run(table, id);
  else db.prepare('DELETE FROM demo_rows WHERE tbl = ? AND rid = ?').run(table, id);
}

/**
 * The marks of today, before the backup replaces them; also noted on the trash entries, which stay.
 * @param {import('../core/types.js').Db} db with the backup attached as `bk`
 * @returns {{ today: Set<string>, backupHasMarks: boolean }}
 */
export function marksBefore(db) {
  stampTrash(db);
  return { today: marksRead(db), backupHasMarks: hasTable(db, 'demo_rows', 'bk') };
}

/**
 * After the tables of a backup were taken over. The marks now are those of the backup; rows written back from today keep the mark they have today
 * (the backup may mark another row with this id). A backup without mark tables has no marks.
 * @param {import('../core/types.js').Db} db
 * @param {{ today: Set<string>, backupHasMarks: boolean, kept: Array<{ table: string, rows: any[] }> }} state
 * @returns {void}
 */
export function marksAfterRestore(db, { today, backupHasMarks, kept }) {
  if (!hasTable(db, 'demo_rows')) return;
  if (!backupHasMarks) db.exec(`DELETE FROM demo_rows;${hasTable(db, 'demo_meta') ? ' DELETE FROM demo_meta' : ''}`);
  for (const table of NEVER_SAMPLE) db.prepare('DELETE FROM demo_rows WHERE tbl = ?').run(table);
  for (const { table, rows } of kept) {
    for (const row of rows) markBack(db, today.has(`${table}:${row.id}`) ? [`${table}:${row.id}`] : [], table, row.id);
  }
}

/** Rows of a table that the sample data made. @param {import('../core/types.js').Db} db @param {string} table @returns {Set<number>} */
export const sampleIds = (db, table) => new Set(hasTable(db, 'demo_rows')
  ? db.prepare('SELECT rid FROM demo_rows WHERE tbl = ?').all(table).map((r) => Number(r.rid)) : []);

/** Did the sample data make this row? @param {import('../core/types.js').Db} db @param {string} table @param {unknown} id @returns {boolean} */
export const isSample = (db, table, id) => sampleIds(db, table).has(Number(id));

/** Start of the numbers of sample documents (user text, German): their own range, it never meets the real one. */
export const SAMPLE_PREFIX = 'BEISPIEL-';
const NUMBER_DIGITS = 3;

/**
 * Next number of a sample document. No counter is stored: after removing the sample data the range starts over.
 * @param {import('../core/types.js').Db} db
 * @param {string} year
 * @returns {string} prefix, year and a running number
 */
export function nextSampleNo(db, year) {
  const start = `${SAMPLE_PREFIX}${year}-`;
  const used = db.prepare('SELECT no FROM invoices WHERE no LIKE ?').all(`${start}%`).map((r) => Number(String(r.no).slice(start.length)) || 0);
  return `${start}${String(Math.max(0, ...used) + 1).padStart(NUMBER_DIGITS, '0')}`;
}
