// Coming back from the trash: what someone else has taken meanwhile. A taken name or serial number refuses with 409 (the entry stays in the
// trash); a taken lid, chip or place stays with its present owner, the returned item comes without it, and the answer says so.
import { multicolorText } from '../core/terms.js';
import { occupantsOf } from '../printers/hotend-place.js';
import { HttpError } from '../http/http-error.js';
import { nameKey } from '../util/name-key.js';

/** @typedef {import('../core/types.js').Db} Db */
/** @typedef {Record<string, any>} Row row about to be inserted; adjusted in place */

/** A storage location with this name exists again (the database itself only ignores A to Z case). @param {Db} db @param {Row} row @returns {string[]} */
function location(db, row) {
  if (row.parent_id && !db.prepare('SELECT 1 FROM locations WHERE id = ?').get(row.parent_id)) row.parent_id = null;
  if (!db.prepare('SELECT name FROM locations').all().some((r) => nameKey(r.name) === nameKey(row.name))) return [];
  throw new HttpError(409, `Den Lagerort „${row.name}“ gibt es schon wieder. Benenne den neuen um oder lösche ihn, dann hol den alten zurück.`);
}

/** The slot of a spool: unit gone, smaller or taken. @param {Db} db @param {Row} row @returns {string|null} note */
function slotTaken(db, row) {
  if (!row.ams_unit_id || row.ams_slot == null || row.status === 'empty') return null;
  const unit = db.prepare('SELECT slots FROM ams_units WHERE id = ?').get(row.ams_unit_id);
  if (!unit || row.ams_slot > Number(unit.slots)) return multicolorText('Die Mehrfarb-Einheit mit diesem Fach gibt es nicht mehr. Die Rolle liegt im Lager.');
  const other = db.prepare("SELECT 1 FROM spools WHERE ams_unit_id = ? AND ams_slot = ? AND status <> 'empty'").get(row.ams_unit_id, row.ams_slot);
  return other ? 'Das Fach ist inzwischen belegt. Die Rolle liegt im Lager.' : null;
}

/** Slot, lid and chip of a spool. @param {Db} db @param {Row} row @returns {string[]} */
function spool(db, row) {
  const notes = [], slot = slotTaken(db, row);
  if (slot) { row.ams_unit_id = null; row.ams_slot = null; row.location = row.prev_location ?? null; notes.push(slot); }
  if (row.cap_no && db.prepare('SELECT 1 FROM spools WHERE cap_no = ?').get(row.cap_no)) {
    notes.push(`Deckel ${row.cap_no} steckt inzwischen auf einer anderen Rolle. Die Rolle kommt ohne Deckel zurück.`);
    row.cap_no = null;
  }
  if (row.rfid && row.status !== 'empty' && db.prepare("SELECT 1 FROM spools WHERE rfid = ? AND status <> 'empty'").get(row.rfid)) {
    notes.push('Der Chip gehört inzwischen zu einer anderen Rolle. Die Rolle kommt ohne Chip zurück.');
    row.rfid = null;
  }
  return notes;
}

/** Serial number and place of a nozzle. @param {Db} db @param {Row} row @returns {string[]} */
function nozzle(db, row) {
  const same = row.serial ? db.prepare('SELECT name FROM hotends WHERE serial = ?').get(row.serial) : null;
  if (same) throw new HttpError(409, `Die Seriennummer ${row.serial} steht inzwischen bei der Düse „${same.name}“. Ändere oder lösche sie dort, dann hol die alte zurück.`);
  if (row.status !== 'installed' || !occupantsOf(db, row, row.id).length) return [];
  Object.assign(row, { status: 'stock', printer_id: null, tool_slot: null, changer: 0, slot_compartment: null, missing: null });
  return [`Der Platz im Drucker ist inzwischen belegt. Die Düse „${row.name}“ liegt im Lager.`];
}

/** Only one plate per printer is in it. @param {Db} db @param {Row} row @returns {string[]} */
function plate(db, row) {
  if (!row.is_default || !db.prepare('SELECT 1 FROM plates WHERE is_default = 1 AND COALESCE(printer_id, 0) = ?').get(row.printer_id || 0)) return [];
  row.is_default = 0;
  return [`Im Drucker liegt inzwischen eine andere Druckplatte. „${row.name}“ kommt ohne „im Drucker“ zurück.`];
}

const CHECKS = { locations: location, spools: spool, hotends: nozzle, plates: plate };

/**
 * Fit a row from the trash into what exists now.
 * @param {Db} db
 * @param {string} table
 * @param {Row} row adjusted in place
 * @returns {string[]} notes for the person
 * @throws {HttpError} 409 if the name or serial number is taken
 */
export const fitIn = (db, table, row) => (Object.hasOwn(CHECKS, table) ? CHECKS[/** @type {keyof typeof CHECKS} */ (table)](db, row) : []);
