// Store the remaining weight of a spool and deduct filament – one rule for all paths (concept Dec 1, F1): book and rebook
// a print (lib/printing/prints-capture.js, lib/printing/prints-rebooking.js), replacement spool (lib/core/fallback-role.js), Spoolman sync (lib/inventory/spoolman.js),
// trash (lib/db/trash.js),
// rewinding (lib/http/routes-stock.js). Before, Spoolman and trash rounded to whole grams, the print to 0.1 g – the remainder differed
// depending on the path. The usage log (usage_log) is still written by the caller, because the paths log differently.
import { round2 } from '../util/util.js';

/**
 * Remaining weight to 0.01 g (displayed to 0.1 g). Rounded to whole grams, the remainder drifted with many small prints
 * (0.4 g deducted → remainder unchanged), to 0.1 g still for tiny amounts below 0.05 g (multicolor print: 5 × 0.04 g → remainder equal –
 * check run 9, F9b-07); the usage log calculates exactly.
 * @param {number} grams
 * @returns {number}
 */
export const restRound = (grams) => round2(grams);

/**
 * Store the remainder of a spool. A new spool counts as opened from now on, opened on the day of the first use
 * (this date is needed by the rebooking in lib/printing/prints-rebooking.js creditSpool to make it "new" again).
 * @param {import('../core/types.js').Db} db
 * @param {import('../core/types.js').DbRow} spool state before the change (id, status)
 * @param {number|null} rest new remainder in grams (null = unknown)
 * @param {string} date YYYY-MM-DD
 * @returns {void}
 */
export function remainingSave(db, spool, rest, date) {
  const saved = rest === null ? null : restRound(rest);
  if (spool.status === 'new') {
    db.prepare("UPDATE spools SET remaining_g = ?, status = 'opened', opened_at = ? WHERE id = ?").run(saved, date, spool.id);
  } else db.prepare('UPDATE spools SET remaining_g = ? WHERE id = ?').run(saved, spool.id);
}

/**
 * Deduct filament from a spool; the remainder never falls below 0.
 * @param {import('../core/types.js').Db} db
 * @param {import('../core/types.js').DbRow} spool state before the change (id, status)
 * @param {number} grams amount to deduct
 * @param {number|null} before remainder before (effRemaining), null = unknown
 * @param {string} date YYYY-MM-DD
 * @returns {number|null} remainder afterwards, to cent precision (for the log), null = unknown
 */
export function spoolCharge(db, spool, grams, before, date) {
  const after = before === null ? null : Math.max(0, round2(before - grams));
  remainingSave(db, spool, after, date);
  return after;
}
/**
 * SQL condition "counts as consumption" for usage_log: deductions (delta_g < 0), but not those of a deleted print
 * whose filament was booked back – its credit (source 'print-undo') is positive and would otherwise never be offset by the
 * reports (only negative rows) (check run 9, F9-02). If the print is restored from the trash,
 * the credit disappears (lib/db/trash.js) and the deduction counts again.
 * @param {string} [a] table alias with dot, e.g. 'u.' (default: table name – without a prefix the subquery would refer to itself)
 * @returns {string}
 */
export const consumptionCounts = (a = 'usage_log.') => `${a}delta_g < 0 AND NOT (${a}source = 'print' AND EXISTS (SELECT 1 FROM usage_log rueck
  WHERE rueck.print_id = ${a}print_id AND rueck.spool_id = ${a}spool_id AND rueck.source = 'print-undo'))`;

/**
 * A hand correction upward takes back what the hand entry before it took too much ("used up" undone, a mistyped
 * remainder): the latest deduction entered by hand shrinks by the raise, or goes. Prints are never touched, so the
 * consumption cannot turn negative.
 * @param {import('../core/types.js').Db} db
 * @param {number} spoolId
 * @param {number} grams by how much the remainder went up
 * @param {number} [after] only entries after this line of the usage log
 * @returns {number} the part of the raise that the hand entry does not explain
 */
export function handEntryLift(db, spoolId, grams, after = 0) {
  const last = db.prepare("SELECT id, delta_g FROM usage_log WHERE spool_id = ? AND id > ? AND source IN ('manual', 'empty') AND delta_g < 0 ORDER BY id DESC LIMIT 1")
    .get(spoolId, after);
  if (!last) return grams;
  const lifted = Math.min(grams, -last.delta_g);
  if (round2(lifted + Number(last.delta_g)) >= 0) db.prepare('DELETE FROM usage_log WHERE id = ?').run(last.id);
  else db.prepare('UPDATE usage_log SET delta_g = ?, remaining_after = ROUND(remaining_after + ?, 2) WHERE id = ?').run(round2(Number(last.delta_g) + lifted), lifted, last.id);
  return round2(grams - lifted);
}

/**
 * Was the spool corrected by hand, weighed or booked out after this line of the usage log?
 * @param {import('../core/types.js').Db} db
 * @param {number} spoolId
 * @param {number} line id in usage_log
 * @returns {boolean}
 */
export const handSince = (db, spoolId, line) => !!db.prepare("SELECT 1 FROM usage_log WHERE spool_id = ? AND id > ? AND source NOT IN ('print', 'print-undo')")
  .get(spoolId, line);

/**
 * The usage line of one position: of the print's lines on this spool the one closest to these grams.
 * @param {any} db
 * @param {number} printId
 * @param {number} spoolId
 * @param {number} grams
 * @returns {number|undefined}
 */
export const printLineOf = (db, printId, spoolId, grams) => db.prepare(`SELECT id FROM usage_log WHERE print_id = ? AND spool_id = ? AND source = 'print'
  ORDER BY ABS(delta_g + ?) LIMIT 1`).get(printId, spoolId, grams)?.id;
