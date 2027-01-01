// Coming back from the trash: what someone else has taken meanwhile. A taken name or serial number refuses with 409 (the entry stays in the
// trash); a taken lid, chip or place stays with its present owner, the returned item comes without it, and the answer says so.
import { multicolorText } from '../core/terms.js';
import { occupantsOf } from '../printers/hotend-place.js';
import { HttpError } from '../http/http-error.js';
import { nameKey } from '../util/name-key.js';
import { slotLabel, isAppSlotPlace, checkLargeAms } from './slot-place.js';

/** @typedef {import('../core/types.js').Db} Db */
/** @typedef {Record<string, any>} Row row about to be inserted; adjusted in place */

/** A storage location with this name exists again (the database itself only ignores A to Z case). @param {Db} db @param {Row} row @returns {string[]} */
function location(db, row) {
  if (row.parent_id && !db.prepare('SELECT 1 FROM locations WHERE id = ?').get(row.parent_id)) row.parent_id = null;
  // the list is by name meanwhile („Nach Name sortieren“): the old position must not put this place in front
  if (row.position != null && !db.prepare('SELECT 1 FROM locations WHERE position IS NOT NULL').get()) row.position = null;
  if (!db.prepare('SELECT name FROM locations').all().some((r) => nameKey(r.name) === nameKey(row.name))) return [];
  throw new HttpError(409, `Den Lagerort „${row.name}“ gibt es schon wieder. Benenne den neuen um oder lösche ihn, dann hol den alten zurück.`);
}

/** The slot of a spool: unit gone, smaller or taken. @param {Db} db @param {Row} row @returns {string|null} note */
function slotTaken(db, row) {
  if (!row.ams_unit_id || row.ams_slot == null || row.status === 'empty') return null;
  const unit = db.prepare('SELECT name, slots FROM ams_units WHERE id = ?').get(row.ams_unit_id);
  if (!unit || row.ams_slot > Number(unit.slots)) return multicolorText('Die Mehrfarb-Einheit mit diesem Fach gibt es nicht mehr. Die Rolle liegt im Lager.');
  const other = db.prepare("SELECT 1 FROM spools WHERE ams_unit_id = ? AND ams_slot = ? AND status <> 'empty'").get(row.ams_unit_id, row.ams_slot);
  if (other) return 'Das Fach ist inzwischen belegt. Die Rolle liegt im Lager.';
  // the unit may have another name by now: the place the app wrote follows it, one typed by hand stays
  const renamed = isAppSlotPlace(row.location) && String(row.location).split(' · ')[0] !== unit.name;
  if (renamed) row.location = slotLabel(String(unit.name), Number(unit.slots), Number(row.ams_slot));
  return null;
}

/** The compartment of a spool, taken meanwhile or gone: it comes back at the place without one. @param {Db} db @param {Row} row @returns {string|null} note */
function binTaken(db, row) {
  if (!row.bin || row.ams_unit_id || row.status === 'empty') return null;
  const place = db.prepare('SELECT id, name, bins FROM locations WHERE id = ?').get(row.bin_place);
  if (!place || nameKey(place.name) !== nameKey(row.location)) return null; // the number does not count without its place
  const taken = db.prepare(`SELECT 1 FROM spools WHERE bin_place = ? AND bin = ? AND status <> 'empty' AND ams_unit_id IS NULL AND namekey(location) = namekey(?)`)
    .get(place.id, row.bin, place.name);
  if (!taken && row.bin <= Number(place.bins || 0)) return null;
  const why = taken ? 'ist inzwischen belegt' : 'gibt es nicht mehr';
  return `Fach ${row.bin} ${why}. Die Rolle liegt ohne Fach in „${place.name}“.`;
}

/** Slot, lid and chip of a spool. @param {Db} db @param {Row} row @returns {string[]} */
function spool(db, row) {
  const notes = [], slot = slotTaken(db, row);
  if (slot) { row.ams_unit_id = null; row.ams_slot = null; row.location = row.prev_location ?? null; notes.push(slot); }
  const bin = binTaken(db, row);
  if (bin) { row.bin = null; row.bin_place = null; notes.push(bin); }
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
  Object.assign(row, { status: 'stock', tool_slot: null, changer: 0, slot_compartment: null, missing: null });
  return [`Der Platz im Drucker ist inzwischen belegt. Die Düse „${row.name}“ liegt im Lager.`];
}

/** Only one plate per printer is in it. @param {Db} db @param {Row} row @returns {string[]} */
function plate(db, row) {
  if (!row.is_default || !db.prepare('SELECT 1 FROM plates WHERE is_default = 1 AND COALESCE(printer_id, 0) = ?').get(row.printer_id || 0)) return [];
  row.is_default = 0;
  return [`Im Drucker liegt inzwischen eine andere Druckplatte. „${row.name}“ kommt ohne „im Drucker“ zurück.`];
}

/** A variant needs its product, otherwise it would come back into nothing. @param {Db} db @param {Row} row @returns {string[]} */
function variant(db, row) {
  if (db.prepare('SELECT 1 FROM products WHERE id = ?').get(row.product_id)) return [];
  throw new HttpError(409, 'Das Produkt dieser Variante gibt es nicht mehr. Hol zuerst das Produkt zurück.');
}

/** An own kind whose name is taken again. @param {Db} db @param {Row} row @returns {string[]} */
function ownKind(db, row) {
  if (!db.prepare('SELECT name FROM own_kinds').all().some((r) => nameKey(r.name) === nameKey(row.name))) return [];
  throw new HttpError(409, `Die Art „${row.name}“ gibt es schon wieder. Benenne die neue um oder lösche sie, dann hol die alte zurück.`);
}

/** A large AMS comes back only where it may be created (lib/db/slot-place.js). @param {Db} db @param {Row} row @returns {string[]} */
function amsUnit(db, row) {
  checkLargeAms(db, row);
  return [];
}

const CHECKS = { ams_units: amsUnit, locations: location, spools: spool, hotends: nozzle, plates: plate, product_variants: variant, own_kinds: ownKind };

/**
 * Fit a row from the trash into what exists now.
 * @param {Db} db
 * @param {string} table
 * @param {Row} row adjusted in place
 * @returns {string[]} notes for the person
 * @throws {HttpError} 409 if the name or serial number is taken
 */
export const fitIn = (db, table, row) => (Object.hasOwn(CHECKS, table) ? CHECKS[/** @type {keyof typeof CHECKS} */ (table)](db, row) : []);
