// Place text of a roll in the AMS (`AMS A · Fach 2`), written into spools.location
import { HttpError } from '../http/http-error.js';
import { amsLetter, largeUnitOf, LARGE_UNITS } from '../core/terms.js';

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

/** Did the app write this place: a slot, or the numbered name of a unit with one slot (given until 27.12.2026)? @param {unknown} place */
export const isAppSlotPlace = (place) => typeof place === 'string' && (isSlotPlaceName(place) || /^AMS HT \d+( \(.*\))?$/i.test(place));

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
  relabelUnit(db, unit, { ...unit, name });
}

/**
 * A unit gets more slots (the printer reports them): the places the app wrote for its rolls follow, e.g. `Externe Spule · Fach 1`.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} unit row of ams_units
 * @param {number} slots new number of slots, more than before
 * @returns {void}
 */
export function growUnit(db, unit, slots) {
  db.prepare('UPDATE ams_units SET slots = ? WHERE id = ?').run(slots, unit.id);
  relabelUnit(db, unit, { ...unit, slots });
}

/**
 * A large AMS only on its model (lib/core/terms.js LARGE_UNITS), one per printer. Only a new choice is checked, so saved records stay editable.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} rec new unit or change
 * @param {Record<string, any>} [existing] the unit before the change
 * @returns {void}
 * @throws {HttpError} 400 if the type does not fit the printer
 */
export function checkLargeAms(db, rec, existing) {
  const unit = { ...existing, ...rec };
  const model = Object.keys(LARGE_UNITS).find((m) => LARGE_UNITS[/** @type {keyof typeof LARGE_UNITS} */ (m)].type === unit.type);
  if (!model || (existing && !['type', 'printer_id'].some((k) => k in rec && rec[k] !== existing[k]))) return;
  const main = firstPrinter(db);
  const printer = db.prepare('SELECT id, model FROM printers WHERE id = ?').get(unit.printer_id ?? main?.id ?? null);
  const fits = largeUnitOf(printer?.model);
  if (fits !== undefined && fits?.type !== unit.type) throw new HttpError(400, `${unit.type} passt nur zum ${model}.`);
  const types = Object.values(LARGE_UNITS).map((l) => l.type);
  const others = db.prepare('SELECT type FROM ams_units WHERE COALESCE(printer_id, ?) = ? AND id <> ?').all(main?.id ?? null, printer?.id ?? null, existing?.id ?? 0);
  if (others.some((o) => types.includes(o.type))) throw new HttpError(400, 'Dieser Drucker hat schon ein großes AMS. Je Drucker passt nur eines.');
}

/** The printer a unit without one belongs to. @param {import('../core/types.js').Db} db */
const firstPrinter = (db) => db.prepare('SELECT id FROM printers ORDER BY active DESC, id LIMIT 1').get();

/**
 * A printer gets another model: a large AMS that cannot sit on it goes to the trash like a removed unit, everything else stays.
 * An unknown model removes nothing.
 * @param {{ db: import('../core/types.js').Db, trash: any }} core
 * @param {Record<string, any>} before stored row of the printer
 * @param {Record<string, any>} sets columns about to change
 * @returns {{ removed_units?: string[] }} names of the removed units
 * @throws {HttpError} 400 while rolls lie in such a unit (as for removing a unit)
 */
export function removeMisfitUnits({ db, trash }, before, sets) {
  const model = sets.model, fits = largeUnitOf(model);
  if (!('model' in sets) || model === before.model || fits === undefined) return {};
  const types = Object.values(LARGE_UNITS).map((l) => l.type).filter((type) => type !== fits?.type);
  const own = db.prepare('SELECT * FROM ams_units WHERE COALESCE(printer_id, ?) = ?').all(firstPrinter(db)?.id ?? null, before.id);
  const units = own.filter((u) => types.includes(u.type));
  const loaded = units.find((u) => db.prepare("SELECT 1 FROM spools WHERE ams_unit_id = ? AND status <> 'empty'").get(u.id));
  if (loaded) throw new HttpError(400, `„${loaded.name}“ passt nicht zum ${model}. Nimm zuerst alle Rollen heraus und speichere dann noch einmal.`);
  for (const unit of units) {
    trash.putRow('ams_units', unit);
    db.prepare('DELETE FROM ams_units WHERE id = ?').run(unit.id);
  }
  return units.length ? { removed_units: units.map((u) => u.name) } : {};
}

/**
 * Places the app wrote for the rolls of a unit, after a change of its name or number of slots; places typed by hand stay.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} before row of ams_units
 * @param {Record<string, any>} after changed row
 * @returns {void}
 */
function relabelUnit(db, before, after) {
  const inUnit = db.prepare('SELECT id, ams_slot, location FROM spools WHERE ams_unit_id = ?').all(before.id);
  const update = db.prepare('UPDATE spools SET location = ? WHERE id = ?');
  for (const s of inUnit.filter((x) => x.location === slotLabel(before.name, before.slots, x.ams_slot))) update.run(slotLabel(after.name, after.slots, s.ams_slot), s.id);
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

/** The main printer: a unit without one belongs to it (same order as lib/printers/empty-record.js). */
export const MAIN_SQL = "SELECT id FROM printers ORDER BY active = 0, COALESCE(ip, '') = '', id LIMIT 1";
const PRINTER_SQL = `SELECT p.name, u.name AS unit FROM ams_units u JOIN printers p ON p.id = COALESCE(u.printer_id, (${MAIN_SQL})) WHERE u.id = ?
  AND EXISTS (SELECT 1 FROM ams_units o WHERE COALESCE(o.printer_id, (${MAIN_SQL})) <> p.id)`;

/**
 * A place in a unit as shown: with the printer in front as soon as another printer has a unit too ("H2D · AMS C · Fach 3"),
 * unless the unit carries the name of its printer already. "AMS C (H2D)", as the app names a second unit, reads "H2D · AMS C".
 * The stored text stays as it is.
 * @param {import('../core/types.js').Db} db
 * @param {number|null|undefined} unitId unit the spool lies in (none = a storage location, shown as it is)
 * @param {string|null|undefined} place text of the place or name of the unit
 * @returns {string}
 */
export function placeWithPrinter(db, unitId, place) {
  const own = unitId ? db.prepare(PRINTER_SQL).get(unitId) : null;
  if (!own) return place || '';
  const unit = String(own.unit), printer = String(own.name), given = unitBare(unit, printer) !== unit;
  const named = given || !unit.toLowerCase().includes(printer.toLowerCase());
  return [named && printer, given ? unitBare(String(place || ''), printer) : place].filter(Boolean).join(' · ');
}
/** The text without the "(printer)" the app appended to a unit name (same as stockUnitBare in the browser). @type {(text: string, printer: string) => string} */
function unitBare(text, printer) {
  const open = ` (${printer}`, at = text.indexOf(open), tail = /^( \d+)?\)/.exec(text.slice(at + open.length));
  return at >= 0 && tail ? text.slice(0, at) + (tail[1] || '') + text.slice(at + open.length + tail[0].length) : text;
}
/** Where a spool is, as shown. @type {(db: import('../core/types.js').Db, s: Record<string, any>) => string|null} */
export const shownPlace = (db, s) => (s.ams_unit_id ? placeWithPrinter(db, s.ams_unit_id, s.location) : s.location);

/**
 * Unit names and places for the bot, with the printer where several have one.
 * @param {import('../core/types.js').Db} db
 */
export function botPlaceData(db) {
  return {
    /** Name of a unit, null if it is gone. @param {number} id */
    ams_name(id) {
      const unit = id ? db.prepare('SELECT name FROM ams_units WHERE id = ?').get(id) : null;
      return unit ? placeWithPrinter(db, id, String(unit.name)) : null;
    },
    /** Where a spool is. @param {Record<string, any>} s */
    place_of: (s) => shownPlace(db, s),
  };
}

/** Name of a slot sensor in Home Assistant. @type {(db: import('../core/types.js').Db, u: Record<string, any>, slot: number) => string} */
export const haSlotName = (db, u, slot) => placeWithPrinter(db, u.id, u.slots > 1 ? `${u.name} Fach ${slot}` : u.name);

/** Turns a stored spool into one with the place as shown. @type {(db: import('../core/types.js').Db) => (s: Record<string, any>) => Record<string, any>} */
export const placedSpool = (db) => (s) => ({ ...s, location: shownPlace(db, s) });
