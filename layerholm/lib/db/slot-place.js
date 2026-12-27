// Place text of a roll in the AMS (`AMS A · Fach 2`), written into spools.location
import { HttpError } from '../http/http-error.js';
import { amsLetter } from '../core/terms.js';

/**
 * Storage location text of an AMS compartment.
 * @param {string} unitName
 * @param {number} slot slot (from 1)
 * @returns {string} `AMS A · Fach 2` or only the name for one compartment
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

/** Marker in settings: the numbered names were changed once; a name typed in after that stays, also "AMS 1" */
const LETTERS_DONE = 'ams_letters';
/** Name the app gave an AMS until 27.12.2026: type, number, perhaps the printer in brackets */
const NUMBERED_NAME = /^(AMS(?: 2 Pro| Lite| HT| 3H| 3P)?) (\d+)( \(.*\))?$/i;

/**
 * New name of an AMS; the rolls in it whose place carries the old name go along.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} unit row of ams_units
 * @param {string} name
 * @returns {void}
 */
function renameUnit(db, unit, name) {
  db.prepare('UPDATE ams_units SET name = ? WHERE id = ?').run(name, unit.id);
  const inUnit = db.prepare('SELECT id, ams_slot, location FROM spools WHERE ams_unit_id = ?').all(unit.id);
  const update = db.prepare('UPDATE spools SET location = ? WHERE id = ?');
  for (const s of inUnit.filter((x) => x.location === slotLabel(unit.name, unit.slots, x.ams_slot))) update.run(slotLabel(name, unit.slots, s.ams_slot), s.id);
}

/**
 * Once: `AMS 2 Pro 1` becomes `AMS 2 Pro A`, as Bambu Studio and the printer call it, together with the place of the rolls in it.
 * Other names stay. A large AMS loses its number ("AMS 3P 34"): that was the id of the printer, there is only one.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
export function letterAmsNames(db) {
  if (db.prepare('SELECT 1 FROM settings WHERE key = ?').get(LETTERS_DONE)) return;
  const units = db.prepare('SELECT id, name, slots FROM ams_units ORDER BY id').all();
  const taken = new Set(units.map((u) => u.name.toLowerCase()));
  for (const unit of units) {
    const [, kind, number, printer = ''] = NUMBERED_NAME.exec(unit.name) || [];
    if (!kind || Number(number) < 1) continue;
    const name = /3[HP]$/i.test(kind) ? `${kind}${printer}` : `${kind} ${amsLetter(Number(number))}${printer}`;
    if (taken.has(name.toLowerCase())) continue;
    taken.add(name.toLowerCase());
    renameUnit(db, unit, name);
  }
  db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, '\"1\"')").run(LETTERS_DONE);
}
