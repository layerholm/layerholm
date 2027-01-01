// The way of a roll (feature "spool_moves"): every change of place, compartment and AMS slot with time and way (hand, scan, AMS).
// The app writes it from temporary triggers, so that no path that moves a roll is left out and a previous version knows nothing of it.
// No names of persons. Per roll the newest entries are kept, older ones are only counted.

/** @typedef {import('../core/types.js').Db} Db */

export const MOVES_KEPT = 50;
/** @type {'hand'|'scan'|'ams'|null} how the change now running happens; null = not a move (renaming a place) */
let way = 'hand';

/** Run a synchronous change as this way. A way set further out stays. @template T @param {'scan'|'ams'|null} next @param {() => T} fn @returns {T} */
export function movingAs(next, fn) {
  const before = way;
  if (next === null || before === 'hand') way = next;
  try { return fn(); } finally { way = before; }
}

/** The compartment that counts, as SQL over NEW or OLD. @param {'NEW'|'OLD'} row @returns {string} */
const binSql = (row) => `(CASE WHEN ${row}.ams_unit_id IS NULL AND ${row}.bin_place =
  (SELECT id FROM main.locations WHERE name = ${row}.location COLLATE NOCASE) THEN ${row}.bin END)`;

/** A change worth an entry: another slot, another place outside the AMS, or another compartment at the same place */
const MOVED = `NEW.ams_unit_id IS NOT OLD.ams_unit_id OR NEW.ams_slot IS NOT OLD.ams_slot
  OR (NEW.ams_unit_id IS NULL AND NEW.location IS NOT OLD.location)
  OR (NEW.location IS OLD.location AND ${binSql('NEW')} IS NOT ${binSql('OLD')})`;

/** The newest entry of this roll from the same second and way: a swap is one step, not two */
const SAME_STEP = `spool_id = NEW.id AND at = datetime('now') AND way = move_way() AND id = (SELECT MAX(id) FROM main.spool_moves WHERE spool_id = NEW.id)`;

/**
 * Set up the writing of the way on this connection.
 * @param {Db} db after the tables are set up
 * @param {(key: string) => boolean} featOn
 * @returns {void}
 */
export function installSpoolMoves(db, featOn) {
  db.function('move_way', () => (featOn('spool_moves') ? way : null));
  db.exec(`CREATE TEMP TRIGGER IF NOT EXISTS spool_move AFTER UPDATE OF location, ams_unit_id, ams_slot, bin, bin_place ON main.spools
    WHEN move_way() IS NOT NULL AND (${MOVED})
    BEGIN
      UPDATE spool_moves SET location = NEW.location, bin = ${binSql('NEW')}, in_unit = NEW.ams_unit_id IS NOT NULL WHERE ${SAME_STEP};
      INSERT INTO spool_moves (spool_id, at, way, location, bin, in_unit)
        SELECT NEW.id, datetime('now'), move_way(), NEW.location, ${binSql('NEW')}, NEW.ams_unit_id IS NOT NULL
        WHERE NOT EXISTS (SELECT 1 FROM spool_moves WHERE ${SAME_STEP});
    END`);
  db.exec(`CREATE TEMP TRIGGER IF NOT EXISTS spool_move_limit AFTER INSERT ON main.spool_moves
    WHEN (SELECT COUNT(*) FROM main.spool_moves WHERE spool_id = NEW.spool_id) > ${MOVES_KEPT}
    BEGIN
      UPDATE spool_moves SET older = older + 1 + (SELECT older FROM spool_moves WHERE spool_id = NEW.spool_id ORDER BY id LIMIT 1)
        WHERE id = (SELECT id FROM spool_moves WHERE spool_id = NEW.spool_id ORDER BY id LIMIT 1 OFFSET 1);
      DELETE FROM spool_moves WHERE id = (SELECT id FROM spool_moves WHERE spool_id = NEW.spool_id ORDER BY id LIMIT 1);
    END`);
}

/** The way of a roll, newest first. @param {Db} db @param {number} spoolId @returns {Record<string, any>[]} */
export function spoolMoves(db, spoolId) {
  return db.prepare('SELECT at, way, location, bin, in_unit, older FROM spool_moves WHERE spool_id = ? ORDER BY id DESC').all(spoolId);
}
