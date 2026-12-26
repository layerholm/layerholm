// "What was entered by hand wins": the hotend detection must not quietly undo a change the user made in the app while the printer still
// reports the hotend taken out. Per serial number the app remembers (settings row "hotend_holds", survives a restart) how the row looked
// after the last report. If it looks different now and the report would change it back, someone changed it by hand: the report is held.
// Holding ends when the printer reports another hotend at that place or no longer reports this one for a minute. If it keeps reporting it
// (10 minutes, or after a new print) the app asks instead of rebooking: "it is in there" or "my entry is right".
import { storedMap } from '../core/stored-map.js';

/** @typedef {import('../core/types.js').Db} Db */
/** @typedef {import('../core/types.js').DbRow} DbRow */
/**
 * What is remembered per serial number.
 * @typedef {object} Hold
 * @property {number|null} pid printer that reports it
 * @property {Record<string, any>} row place and status after the last report
 * @property {number} [since] since when (ms) the report has been held
 * @property {number} [job] newest print of the printer when holding began
 * @property {boolean} [kept] the user said their entry is right
 * @property {number} [gone] since when (ms) the printer no longer reports it
 * @property {{ tool_slot: number, changer: 0|1, compartment: number|null }} [at] place the printer reports while held
 */

// ask after ten minutes; not reported for one minute = out (a toolchange may hide a hotend for a moment)
const ASK_AFTER_MS = 600000, GONE_AFTER_MS = 60000;
const HELD_FIELDS = ['printer_id', 'tool_slot', 'changer', 'slot_compartment', 'status'];

/** The remembered fields of a row. @param {DbRow} row @returns {Record<string, any>} */
const snapshot = (row) => Object.fromEntries(HELD_FIELDS.map((k) => [k, row[k] ?? null]));
/** Do both rows look the same? @param {Record<string, any>} a @param {DbRow} b @returns {boolean} */
const looksSame = (a, b) => HELD_FIELDS.every((k) => (a[k] ?? null) === (b[k] ?? null));

/** Does this report sit where the remembered hotend was (or is reported while held)? @param {Hold} entry @param {Record<string, any>} h @returns {boolean} */
function reportedAt(entry, h) {
  const at = entry.at ?? { tool_slot: entry.row.tool_slot, compartment: entry.row.changer ? entry.row.slot_compartment : null };
  return h.tool_slot === at.tool_slot && h.compartment === at.compartment;
}

/**
 * The store of remembered hotends.
 * @param {Db} db
 */
export function createHotendHolds(db) {
  const map = storedMap(db, 'hotend_holds');
  /** Newest print of a printer. @param {number} pid @returns {number} */
  const newestJob = (pid) => Number(db.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM printer_jobs WHERE printer_id = ?').get(pid)?.id);

  /**
   * The report matches the row (or has just been written): remember it as it is now.
   * @param {string} sn
   * @param {number} pid
   * @param {DbRow} row
   * @returns {void}
   */
  const applied = (sn, pid, row) => map.set(sn, { pid, row: snapshot(row) });

  /**
   * The user is about to change this hotend: remember how it looks, unless it is remembered already.
   * @param {string} sn
   * @param {DbRow} row row before the change
   * @returns {void}
   */
  function beforeHand(sn, row) {
    if (map.get(sn) === undefined) map.set(sn, { pid: row.printer_id ?? null, row: snapshot(row) });
  }

  /** Was the row changed by hand since the last report? @param {string} sn @param {DbRow} row @returns {boolean} */
  function changedByHand(sn, row) {
    const hold = map.get(sn);
    return !!hold && !looksSame(hold.row, row);
  }

  /**
   * Keep holding: note where the printer reports it and tell whether it is time to ask.
   * @param {string} sn
   * @param {number} pid
   * @param {Hold['at']} at
   * @returns {boolean} true = ask now
   */
  function hold(sn, pid, at) {
    const entry = map.get(sn), now = Date.now();
    const next = { ...entry, pid, at, since: entry.since ?? now, job: entry.job ?? newestJob(pid) };
    delete next.gone;
    map.set(sn, next);
    return !next.kept && (now - next.since >= ASK_AFTER_MS || newestJob(pid) > next.job);
  }

  /**
   * Forget the hotends this printer no longer reports.
   * @param {number} pid
   * @param {Array<{ sn: string, tool_slot: number, changer: 0|1, compartment: number|null }>} list reported now (serial numbers normalised)
   * @returns {string[]} serial numbers that are released
   */
  function release(pid, list) {
    if (!list.length) return [];
    const seen = new Set(list.map((h) => h.sn)), released = [];
    for (const [sn, entry] of map.entries()) {
      if (seen.has(sn) || (entry.pid !== null && entry.pid !== pid)) continue;
      const replaced = list.some((h) => reportedAt(entry, h));
      if (replaced || (entry.gone !== undefined && Date.now() - entry.gone >= GONE_AFTER_MS)) { map.delete(sn); released.push(sn); continue; }
      if (entry.gone === undefined) map.set(sn, { ...entry, gone: Date.now() });
    }
    return released;
  }

  return {
    applied, beforeHand, changedByHand, hold, release,
    get: (sn) => map.get(sn),
    /** Nothing remembered (any more) = nothing to keep; half an entry would break the next report. @param {string} sn @returns {void} */
    keep: (sn) => { const entry = map.get(sn); if (entry) map.set(sn, { ...entry, kept: true }); },
    drop: (sn) => map.delete(sn),
  };
}
