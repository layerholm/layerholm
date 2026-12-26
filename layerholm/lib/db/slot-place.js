// Place text of a roll in the AMS (`AMS 1 · Fach 2`), written into spools.location
import { HttpError } from '../http/http-error.js';

/**
 * Storage location text of an AMS compartment.
 * @param {string} unitName
 * @param {number} slot slot (from 1)
 * @returns {string} `AMS 1 · Fach 2` or only the name for one compartment
 */
export function slotLabel(unitName, slots, slot) {
  return slots > 1 ? `${unitName} · Fach ${slot}` : unitName;
}

/** A name shaped like slotLabel(): a storage location must not be called like that, or rolls there and in the slot look the same. @param {string} name */
export const isSlotPlaceName = (name) => /·\s*(Fach|Slot)\s*\d+\s*$/i.test(name);

/**
 * Refuse a new name shaped like a slot.
 * @param {string|undefined} name new name of a storage location
 * @param {string} [old] its name so far (a location that already has such a name stays saveable)
 * @throws {HttpError} 400 on a name shaped like a slot
 */
export function refuseSlotPlaceName(name, old) {
  if (name && name !== old && isSlotPlaceName(name)) throw new HttpError(400, 'Namen wie „Gerät · Fach 2“ vergibt die App selbst für Fächer. Wähle einen anderen Namen');
}

/**
 * Up to 23.12.2026 the storage location of a roll in the AMS was called `AMS 1 · Slot 2`, now `AMS 1 · Fach 2` as everywhere in the app.
 * Only the text the app wrote itself changes; a place typed by hand stays.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
export function relabelSlotPlaces(db) {
  const unitName = '(SELECT name FROM ams_units WHERE id = spools.ams_unit_id)';
  db.exec(`UPDATE spools SET location = ${unitName} || ' · Fach ' || ams_slot
    WHERE ams_unit_id IS NOT NULL AND location = ${unitName} || ' · Slot ' || ams_slot`);
}
