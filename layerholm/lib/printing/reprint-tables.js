// Tables of the reprint of missing parts (feature `reprint_missing`, lib/printing/reprint.js). Only new tables: an older version ignores them.
// The queue reuses numbers of deleted entries, so both tables keep the creation time of the entry next to its number.

/** Latest answer whose open reprint is this entry, with the wish and the row the pieces belong to. */
const WISH_REPRINT_SQL = `SELECT r.print_id, e.qty, COALESCE(e.wish_part_id, (SELECT id FROM wish_parts WHERE wish_id = w.id ORDER BY position, id)) AS part
  FROM planned_prints e JOIN print_reprints r ON r.planned_id = e.id AND r.planned_created = e.created_at AND r.again = 1
  JOIN wishes w ON w.id = e.wish_id AND w.status = 'accepted' WHERE e.id = ? AND e.done = 0 ORDER BY r.at DESC, r.print_id DESC`;

/**
 * The open reprint of a wish is deleted: the answer keeps the row and the open pieces (again = 2, planned_id = row of the parts list), so the row does
 * not count them as printed and the question comes back.
 * @param {import('../core/types.js').Db} db
 * @param {number} id queue entry
 * @returns {void}
 */
function wishReprintGone(db, id) {
  const at = db.prepare(WISH_REPRINT_SQL).get(id);
  if (!at?.part) return;
  db.prepare("UPDATE print_reprints SET again = 2, planned_id = ?, planned_created = '', missing = ? WHERE print_id = ?").run(at.part, at.qty, at.print_id);
}

/**
 * A queue entry is about to be deleted. If it was a reprint that is still open, its pieces are missing again: the question comes back (within the usual
 * days). A print without a wish forgets the answer; a wish keeps it for the pieces (wishReprintGone).
 * @param {import('../core/types.js').Db} db
 * @param {number} id queue entry
 * @returns {void}
 */
export function reprintEntryGone(db, id) {
  wishReprintGone(db, id);
  db.prepare(`DELETE FROM print_reprints WHERE again = 1 AND EXISTS (SELECT 1 FROM planned_prints e WHERE e.id = ?
    AND e.id = print_reprints.planned_id AND e.created_at = print_reprints.planned_created AND e.done = 0 AND e.wish_id IS NULL)`).run(id);
}

/** Create the tables. @param {import('../core/types.js').Db} db @returns {void} */
export function createReprintTables(db) {
  // which entry a finished job ticked off (queueDone), so that the pieces can go back to exactly this entry
  db.exec(`CREATE TABLE IF NOT EXISTS queue_ticks (job_id INTEGER PRIMARY KEY, planned_id INTEGER NOT NULL, planned_created TEXT NOT NULL,
    at TEXT NOT NULL)`);
  // answer "queue" (again = 1) or "no" (again = 0) for a print that lost parts; 2: the queued reprint of a wish was deleted, asked again.
  // 3: the queued reprint was taken back because the print was rated good; failed again, it is asked anew.
  // For a wish, "no" and 2 keep the row of the parts list in planned_id (lib/guests/wish-given.js)
  db.exec(`CREATE TABLE IF NOT EXISTS print_reprints (print_id INTEGER PRIMARY KEY, again INTEGER NOT NULL, planned_id INTEGER, planned_created TEXT,
    missing INTEGER, at TEXT NOT NULL)`);
  // made: the answer created its queue entry (deleting the print removes it again, lib/printing/reprint-withdraw.js)
  // counted: for a print with a plate count, how many pieces "yes" really took off the row of the wish (NULL = `missing`)
  for (const column of ['made', 'counted']) {
    if (!db.prepare('PRAGMA table_info(print_reprints)').all().some((c) => c.name === column)) db.exec(`ALTER TABLE print_reprints ADD COLUMN ${column} INTEGER`);
  }
}
