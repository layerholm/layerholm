// Tables of the job slip (feature `job_slip`, lib/billing/job-slip.js). One slip per project: the shipping details and its own copy of the steps.
// Only new tables: an older version of the app ignores them. No foreign keys on purpose, the trash (lib/db/tables-routes.js) and the backup restore
// bring rows back in any order. The project number is never given out twice (AUTOINCREMENT).

/** Create the tables of the job slips. @param {import('../core/types.js').Db} db @returns {void} */
export function createSlipTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS project_slips (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL UNIQUE, created_at TEXT NOT NULL,
    carrier TEXT, tracking_no TEXT, shipped_on TEXT)`);
  // kind: 'printed' | 'packed' | 'handover' | 'own'. manual = the person set this mark against what the app counts
  db.exec(`CREATE TABLE IF NOT EXISTS slip_steps (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, position INTEGER NOT NULL,
    kind TEXT NOT NULL, name TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, manual INTEGER NOT NULL DEFAULT 0, done_at TEXT, done_by TEXT)`);
  db.exec('CREATE INDEX IF NOT EXISTS slip_steps_project ON slip_steps(project_id, position)');
}

/**
 * The rows of a deleted project, taken out so that they go into the trash with it.
 * @param {import('../core/types.js').Db} db
 * @param {string} table table of the deleted record
 * @param {number} id its number
 * @returns {Record<string, any[]>} rows for the trash entry
 */
export function takeSlipRows(db, table, id) {
  if (table !== 'projects') return {};
  /** @type {Record<string, any[]>} */
  const rows = {};
  for (const name of ['project_slips', 'slip_steps']) {
    const found = db.prepare(`SELECT * FROM ${name} WHERE project_id = ? ORDER BY id`).all(id);
    if (!found.length) continue;
    rows[name] = found;
    db.prepare(`DELETE FROM ${name} WHERE project_id = ?`).run(id);
  }
  return rows;
}

/**
 * Remove carrier and tracking number of these projects (anonymizing a customer or a guest).
 * @param {import('../core/types.js').Db} db
 * @param {number[]} ids projects
 * @param {(text: unknown) => string} [rename] takes names out of the step names
 * @returns {void}
 */
export function solveSlips(db, ids, rename) {
  if (!ids.length || !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'project_slips'").get()) return;
  const marks = ids.map(() => '?').join(',');
  db.prepare(`UPDATE project_slips SET carrier = NULL, tracking_no = NULL, shipped_on = NULL WHERE project_id IN (${marks})`).run(...ids);
  if (!rename) return;
  const set = db.prepare('UPDATE slip_steps SET name = ? WHERE id = ?');
  for (const step of db.prepare(`SELECT id, name FROM slip_steps WHERE project_id IN (${marks})`).all(...ids)) set.run(rename(step.name), step.id);
}
