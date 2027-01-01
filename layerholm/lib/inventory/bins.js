// Fixed compartments of a storage location (feature "bins"): locations.bins = how many, locations.bin_columns = how many in a row.
// A roll lies in one (spools.bin) or only at the place. spools.bin_place names the place the number belongs to: once the roll is
// booked elsewhere the number no longer counts, and a trigger in the database removes it (lib/db/schema.js).
import { HttpError } from '../http/http-error.js';
import { movingAs } from './spool-moves.js';
import { multicolorText } from '../core/terms.js';

/** @typedef {import('../core/types.js').Db} Db */
/** @typedef {Record<string, any>} Row */

export const BIN_MAX = 200;
/** A label or QR code of one compartment: "B12-3" = compartment 3 of the place with the number 12 */
const BIN_CODE_RE = /^B(\d{1,9})-(\d{1,3})$/i;

/** @param {Db} db @param {unknown} name @returns {Row|undefined} */
const placeNamed = (db, name) => (name ? db.prepare('SELECT * FROM locations WHERE namekey(name) = namekey(?1) ORDER BY name = ?1 DESC').get(String(name)) : undefined);

/** The roll in a compartment (not used up, not in the AMS). @param {Db} db @param {Row} place @param {number} bin @param {number} [but] roll left out @returns {Row|undefined} */
function occupant(db, place, bin, but = 0) {
  return db.prepare(`SELECT * FROM spools WHERE bin_place = ? AND bin = ? AND id <> ? AND status <> 'empty' AND ams_unit_id IS NULL
    AND namekey(location) = namekey(?)`).get(place.id, bin, but, place.name);
}

/** Highest compartment of a place with a roll in it, 0 = all free. @param {Db} db @param {Row} place @returns {number} */
function highestUsed(db, place) {
  return Number(db.prepare(`SELECT MAX(bin) AS m FROM spools WHERE bin_place = ? AND status <> 'empty' AND ams_unit_id IS NULL
    AND namekey(location) = namekey(?)`).get(place.id, place.name)?.m || 0);
}

/** A whole number from 0 to the limit, empty = 0. @param {unknown} v @param {number} max @param {string} label @returns {number} */
function count(v, max, label) {
  const n = v === null || v === undefined || v === '' ? 0 : typeof v === 'number' || typeof v === 'string' ? Number(v) : NaN; // true and [1] are no numbers
  if (!Number.isInteger(n) || n < 0 || n > max) throw new HttpError(400, `${label}: eine ganze Zahl von 0 bis ${max}`);
  return n;
}

/** Number of compartments and row width of a place, checked; fewer than occupied is refused. @param {Db} db @param {Row} body @param {Row|undefined} old */
function checkPlace(db, body, old) {
  const out = { ...body };
  if ('bins' in body) out.bins = count(body.bins, BIN_MAX, 'Fächer');
  if ('bin_columns' in body) out.bin_columns = count(body.bin_columns, BIN_MAX, 'Fächer je Reihe');
  if (old && 'bins' in body) {
    const used = highestUsed(db, old);
    if (out.bins < used) throw new HttpError(400, `Fach ${used} ist noch belegt. Lagere die Rolle erst um`);
  }
  return out;
}

/**
 * The compartment of a roll as it is stored: number and the place it belongs to. A compartment that is taken needs `bin_ok`,
 * the roll that lay there then lies at the place without one, or with `swap_with` (its number) takes the old place of this one.
 * @param {Db} db
 * @param {Row} body
 * @param {Row|undefined} old roll before the change
 * @returns {{ body: Row, displaced: number|null }}
 */
function checkSpoolBin(db, body, old) {
  const { bin_place: sent, bin_ok: ok, ...out } = body;
  count(sent, Number.MAX_SAFE_INTEGER, 'Lagerort des Fachs'); // the app sets it itself, only text is refused
  if (!('bin' in out)) return { body: out, displaced: null };
  if (out.bin === null || out.bin === '' || Number(out.bin) === 0) return { body: { ...out, bin: null, bin_place: null }, displaced: null };
  const place = placeNamed(db, 'location' in out ? out.location : old?.location), bin = count(out.bin, BIN_MAX, 'Fach');
  if (!place || bin > Number(place.bins || 0)) throw new HttpError(400, 'Dieses Fach gibt es dort nicht');
  if (old?.ams_unit_id && !('location' in out)) throw new HttpError(400, multicolorText('Die Rolle steckt in einer Mehrfarb-Einheit'));
  const other = occupant(db, place, bin, old?.id || 0);
  // the same compartment as before (the edit window sends it along) asks nothing
  const kept = old && old.bin === bin && old.bin_place === place.id;
  if (other && !kept && !ok && Number(body.swap_with) !== other.id) {
    const what = [other.manufacturer, other.material, other.color].filter(Boolean).join(' ');
    throw Object.assign(new HttpError(409, `In Fach ${bin} liegt schon „${what}“`), { reason: 'bin_taken' });
  }
  return { body: { ...out, bin, bin_place: place.id }, displaced: other && !kept ? other.id : null };
}

/**
 * Wrap create and change of the generic tables with the rules of the compartments.
 * @param {{ db: Db, transaction: <T>(fn: () => T) => T }} deps
 */
export function createBins({ db, transaction }) {
  /** Take the roll out of its compartment (another one goes there). @param {number|null} id */
  const clear = (id) => { if (id) db.prepare('UPDATE spools SET bin = NULL, bin_place = NULL WHERE id = ?').run(id); };
  /** The other roll of a swap takes the place the first one left. @param {Function} change @param {number} id @param {Row|undefined} from */
  const swapBack = (change, id, from) => {
    const body = { location: from?.location || null, bin: from?.bin || null };
    const checked = checkSpoolBin(db, body, db.prepare('SELECT * FROM spools WHERE id = ?').get(id));
    change('spools', id, checked.body);
  };
  return {
    /** @param {Function} create @returns {Function} */
    forCreate: (create) => (/** @type {string} */ table, /** @type {Row} */ body) => {
      if (table === 'locations') return create(table, checkPlace(db, body, undefined));
      if (table !== 'spools') return create(table, body);
      const checked = checkSpoolBin(db, body, undefined);
      return transaction(() => { clear(checked.displaced); return create(table, checked.body); });
    },
    /** @param {Function} change @returns {Function} */
    forChange: (change) => (/** @type {string} */ table, /** @type {number} */ id, /** @type {Row} */ body) => {
      if (table === 'locations') return change(table, id, checkPlace(db, body, db.prepare('SELECT * FROM locations WHERE id = ?').get(id)));
      if (table !== 'spools') return change(table, id, body);
      const old = db.prepare('SELECT * FROM spools WHERE id = ?').get(id), checked = checkSpoolBin(db, body, old);
      /** The change itself, all or nothing; a swap sends the other roll to the old place. */
      const run = () => transaction(() => {
        clear(checked.displaced);
        const changed = change(table, id, checked.body);
        if (checked.displaced && Number(body.swap_with) === checked.displaced) swapBack(change, checked.displaced, old);
        return changed;
      });
      return body._way === 'scan' ? movingAs('scan', run) : run();
    },
  };
}

/** Name of the place and compartment behind a code "B12-3", null if there is none. @param {Db} db @param {unknown} code @returns {{ location: string, bin: number }|null} */
export function binOfCode(db, code) {
  const match = BIN_CODE_RE.exec(String(code || '').trim());
  if (!match) return null;
  const place = db.prepare('SELECT name, bins FROM locations WHERE id = ?').get(Number(match[1])), bin = Number(match[2]);
  return place && bin >= 1 && bin <= Number(place.bins || 0) ? { location: String(place.name), bin } : null;
}
