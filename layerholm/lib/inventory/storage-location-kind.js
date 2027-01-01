// Storage location kind "accessories and spare parts" (locations.only_accessories = 1): such a location takes no filament (e.g. drawer of the Panda station).
// The check covers creating and changing storage locations and spools; server.js wraps it around createRecord and updateRecord.
// Paths that write past the API (import, scanner) are caught by the trigger in lib/db/schema.js: the spool's location then stays empty.
import { HttpError } from '../http/http-error.js';
import { checkedKind, withKnownKinds, withSpoolKind } from './own-kinds.js';

/** Is the value a switched-on checkbox (as the table API reads it)? @param {unknown} v @returns {boolean} */
const isOn = (v) => v === true || v === 1 || v === '1' || v === 'true' || v === 'on';

/** The status rules of a place, in the order they are stored in (public/locations.js LOCATIONS_STATUS_VALUES) */
export const STATUS_RULES = ['new', 'opened', 'refill_new', 'sample'];

/**
 * Field „only_status“ of a storage location as it is stored: a comma list of known rules in fixed order; unknown values are dropped.
 * @param {Record<string, any>} body storage location (create or change)
 * @returns {Record<string, any>} body, unchanged without the field
 */
function withKnownStatus(body) {
  if (!('only_status' in body)) return body;
  const given = String(body.only_status ?? '').split(',').map((v) => v.trim());
  return { ...body, only_status: STATUS_RULES.filter((v) => given.includes(v)).join(',') };
}

/**
 * Checks for the storage location kind "accessories and spare parts".
 * @param {{ db: import('../core/types.js').Db }} deps
 * @returns {{ forCreate: Function, forChange: Function, checkPlace: Function, checkSpool: Function }}
 */
export function createStorageLocationKind({ db }) {
  /** Location by name, ignoring case. @param {unknown} name @returns {any} */
  const placeNamed = (name) => (name ? db.prepare('SELECT * FROM locations WHERE namekey(name) = namekey(?1) ORDER BY name = ?1 DESC').get(String(name)) : null);

  /**
   * Spool: the storage location must not be a location for accessories and spare parts, nor one for finished products only. A roll that lies there
   * already (the place changed its kind) keeps its place.
   * @param {Record<string, any>} body spool (create or change)
   * @param {number} [id] roll being changed (none on create)
   * @returns {void}
   * @throws {Error} HttpError 400 if the location takes no filament
   */
  function checkSpool(body, id) {
    const place = placeNamed(body.location);
    if (place && place.only_accessories) throw new HttpError(400, `„${place.name}“ ist ein Ort für Zubehör und Ersatzteile. Filament kommt dort nicht hinein`);
    if (!place || place.product_store !== 1) return;
    const lies = id ? /** @type {any} */ (db.prepare('SELECT location FROM spools WHERE id = ?').get(id))?.location : null;
    if (placeNamed(lies)?.id !== place.id) throw new HttpError(400, `„${place.name}“ ist ein Produktlager für fertige Teile. Filament kommt dort nicht hinein`);
  }

  /** Does this place take filament? @param {Record<string, any>} place @returns {boolean} */
  const takesFilament = (place) => !isOn(place.only_accessories) && Number(place.product_store) !== 1;

  /**
   * A filament location does not lie inside a location that takes no filament.
   * @param {Record<string, any>} now the location as it will be
   * @returns {void}
   */
  function checkParent(now) {
    const parent = now.parent_id ? db.prepare('SELECT only_accessories, product_store FROM locations WHERE id = ?').get(now.parent_id) : null;
    if (!parent || !takesFilament(now) || takesFilament(parent)) return;
    const kind = parent.only_accessories ? 'Ort für Zubehör und Ersatzteile' : 'Produktlager';
    throw new HttpError(400, `Ein Filament-Lagerort kann nicht in einem ${kind} liegen`);
  }

  /**
   * Storage location: an accessories location may lie inside a filament location (drawer of the Panda station), but a filament location not inside an accessories location.
   * A location with spools or filament sublocations does not become an accessories location; it may become a product store (the app asks first), but
   * not one that holds filament sublocations.
   * @param {any} so previous location (null when creating)
   * @param {Record<string, any>} body change
   * @returns {void}
   * @throws {Error} HttpError 400 on a violation
   */
  function checkPlace(so, body) {
    const now = { ...so, ...body, parent_id: 'parent_id' in body ? Number(body.parent_id) || null : so && so.parent_id };
    const accessoriesOnly = isOn(now.only_accessories);
    checkParent(now);
    if (so && !accessoriesOnly && Number(now.product_store) === 1 && Number(so.product_store) !== 1) checkSublocations(so, 'Ein Produktlager');
    if (!so || !accessoriesOnly || so.only_accessories) return;
    const line = /** @type {any} */ (db.prepare("SELECT COUNT(*) AS n FROM spools WHERE namekey(location) = namekey(?) AND status <> 'empty'").get(so.name));
    const spools = line.n;
    const wie = spools === 1 ? 'liegt noch 1 Rolle' : `liegen noch ${spools} Rollen`;
    if (spools) throw new HttpError(400, `In „${so.name}“ ${wie}. Lager sie erst um, dann kann der Ort nur Zubehör aufnehmen`);
    checkSublocations(so, 'Ein Ort für Zubehör und Ersatzteile');
  }

  /** Refuse if filament locations lie inside. @param {any} so location @param {string} what the new kind, as subject @returns {void} */
  function checkSublocations(so, what) {
    if (db.prepare('SELECT 1 FROM locations WHERE parent_id = ? AND only_accessories = 0 AND COALESCE(product_store, 0) <> 1').get(so.id)) {
      throw new HttpError(400, `Unter „${so.name}“ liegen noch Filament-Lagerorte. ${what} kann keine enthalten`);
    }
  }

  /**
   * The two columns of the kind agree: a product store is never an accessories location, and choosing accessories ends the product store.
   * @param {Record<string, any>} body
   * @returns {Record<string, any>}
   */
  function withKind(body) {
    if (Number(body.product_store) > 0) return { ...body, only_accessories: false };
    return isOn(body.only_accessories) ? { ...body, product_store: 0 } : body;
  }

  /**
   * createRecord with the check in front.
   * @param {(table: string, body: Record<string, any>) => any} raw createRecord from createTablesCreate
   * @returns {(table: string, body: Record<string, any>) => any}
   */
  const makeForCreate = (raw) => (table, body) => {
    if (table === 'locations') checkPlace(null, body);
    if (table === 'spools') checkSpool(body);
    return raw(table, stored(table, body));
  };
  /**
   * The fields that are stored in their own form: status rules, own kinds of a place or spool, the name of an own kind.
   * @param {string} table
   * @param {Record<string, any>} body
   * @param {number} [id] record being changed (none on create)
   * @returns {Record<string, any>}
   */
  function stored(table, body, id) {
    if (table === 'locations') return withKnownKinds(db, withKnownStatus(withKind(body)));
    if (table === 'own_kinds') return checkedKind(db, body, id);
    if (table !== 'spools' && table !== 'shopping') return body;
    return withSpoolKind(db, body, id ? db.prepare(`SELECT custom_kind FROM ${table} WHERE id = ?`).get(id) || null : null);
  }
  /**
   * updateRecord with the check in front.
   * @param {(table: string, id: number, body: Record<string, any>) => any} raw updateRecord from createTablesChange
   * @returns {(table: string, id: number, body: Record<string, any>) => any}
   */
  const makeForChange = (raw) => (table, id, body) => {
    if (table === 'locations') checkPlace(db.prepare('SELECT * FROM locations WHERE id = ?').get(id) || null, body);
    if (table === 'spools') checkSpool(body, id);
    return raw(table, id, stored(table, body, id));
  };
  return { forCreate: makeForCreate, forChange: makeForChange, checkPlace, checkSpool };
}