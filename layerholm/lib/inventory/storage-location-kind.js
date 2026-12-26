// Storage location kind "accessories and spare parts" (locations.only_accessories = 1): such a location takes no filament (e.g. drawer of the Panda station).
// The check covers creating and changing storage locations and spools; server.js wraps it around createRecord and updateRecord.
// Paths that write past the API (import, scanner) are caught by the trigger in lib/db/schema.js: the spool's location then stays empty.
import { HttpError } from '../http/http-error.js';

/** Is the value a switched-on checkbox (as the table API reads it)? @param {unknown} v @returns {boolean} */
const isOn = (v) => v === true || v === 1 || v === '1' || v === 'true' || v === 'on';

/**
 * Checks for the storage location kind "accessories and spare parts".
 * @param {{ db: import('../core/types.js').Db }} deps
 * @returns {{ forCreate: Function, forChange: Function, checkPlace: Function, checkSpool: Function }}
 */
export function createStorageLocationKind({ db }) {
  /** Location by name, ignoring case. @param {unknown} name @returns {any} */
  const placeNamed = (name) => (name ? db.prepare('SELECT * FROM locations WHERE namekey(name) = namekey(?1) ORDER BY name = ?1 DESC').get(String(name)) : null);

  /**
   * Spool: the storage location must not be a location for accessories and spare parts.
   * @param {Record<string, any>} body spool (create or change)
   * @returns {void}
   * @throws {Error} HttpError 400 if the location takes only accessories
   */
  function checkSpool(body) {
    const place = placeNamed(body.location);
    if (place && place.only_accessories) throw new HttpError(400, `„${place.name}“ ist ein Ort für Zubehör und Ersatzteile. Filament kommt dort nicht hinein`);
  }

  /**
   * Storage location: an accessories location may lie inside a filament location (drawer of the Panda station), but a filament location not inside an accessories location.
   * A location with spools or filament sublocations does not become an accessories location.
   * @param {any} so previous location (null when creating)
   * @param {Record<string, any>} body change
   * @returns {void}
   * @throws {Error} HttpError 400 on a violation
   */
  function checkPlace(so, body) {
    const accessoriesOnly = 'only_accessories' in body ? isOn(body.only_accessories) : !!(so && so.only_accessories);
    const parentId = 'parent_id' in body ? Number(body.parent_id) || null : so && so.parent_id;
    const parent = parentId ? db.prepare('SELECT only_accessories FROM locations WHERE id = ?').get(parentId) : null;
    if (!accessoriesOnly && parent && parent.only_accessories) throw new HttpError(400, 'Ein Filament-Lagerort kann nicht in einem Ort für Zubehör und Ersatzteile liegen');
    if (!so || !accessoriesOnly || so.only_accessories) return;
    const line = /** @type {any} */ (db.prepare("SELECT COUNT(*) AS n FROM spools WHERE namekey(location) = namekey(?) AND status <> 'empty'").get(so.name));
    const spools = line.n;
    const wie = spools === 1 ? 'liegt noch 1 Rolle' : `liegen noch ${spools} Rollen`;
    if (spools) throw new HttpError(400, `In „${so.name}“ ${wie}. Lager sie erst um, dann kann der Ort nur Zubehör aufnehmen`);
    if (db.prepare('SELECT 1 FROM locations WHERE parent_id = ? AND only_accessories = 0').get(so.id)) {
      throw new HttpError(400, `Unter „${so.name}“ liegen noch Filament-Lagerorte. Ein Ort für Zubehör und Ersatzteile kann keine enthalten`);
    }
  }

  /**
   * createRecord with the check in front.
   * @param {(table: string, body: Record<string, any>) => any} raw createRecord from createTablesCreate
   * @returns {(table: string, body: Record<string, any>) => any}
   */
  const makeForCreate = (raw) => (table, body) => {
    if (table === 'locations') checkPlace(null, body);
    if (table === 'spools') checkSpool(body);
    return raw(table, body);
  };
  /**
   * updateRecord with the check in front.
   * @param {(table: string, id: number, body: Record<string, any>) => any} raw updateRecord from createTablesChange
   * @returns {(table: string, id: number, body: Record<string, any>) => any}
   */
  const makeForChange = (raw) => (table, id, body) => {
    if (table === 'locations') checkPlace(db.prepare('SELECT * FROM locations WHERE id = ?').get(id) || null, body);
    if (table === 'spools') checkSpool(body);
    return raw(table, id, body);
  };
  return { forCreate: makeForCreate, forChange: makeForChange, checkPlace, checkSpool };
}