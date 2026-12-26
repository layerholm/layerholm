// Empty weight of a spool's core: the roll's own value, otherwise the manufacturer's value (for the scale).
import { DEFAULT_SPOOL_G, isSampleSize } from '../util/util.js';

/**
 * Determine the empty weight of a roll.
 * @param {{ db: import('../core/types.js').Db, dbTare?: Function }} x dbTare = empty weight according to the filament database
 * @returns {(spool: any) => number|null} grams or null if unknown
 */
export function createEmptySpool(x) {
  const { db } = x;
  /**
   * Empty weight of the spool: the roll's own value, otherwise the manufacturer's value.
   * @param {any} spool spool
   * @returns {number|null} grams or null if unknown
   */
  return (spool) => {
    if (spool.tare_g !== null && spool.tare_g !== undefined) return Number(spool.tare_g);
    if (isSampleSize(spool.weight_g)) return 0; // no spool: gross weight is filament weight
    const makerKey = String(spool.manufacturer || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const rollWeight = Math.round(Number(spool.weight_g) || DEFAULT_SPOOL_G);
    /** Same manufacturer (ignoring case and special characters)? @param {any} row @returns {boolean} */
    const sameMaker = (row) => String(row.manufacturer).toLowerCase().replace(/[^a-z0-9]/g, '') === makerKey;
    // 1 kg: manufacturer value; other roll sizes (3 kg, 5 kg …): own value for exactly this size
    const own = rollWeight === DEFAULT_SPOOL_G ? db.prepare('SELECT manufacturer, grams FROM spool_tare').all().find(sameMaker)
      : db.prepare('SELECT manufacturer, grams FROM spool_tare_size WHERE weight_g = ?').all(rollWeight).find(sameMaker);
    const tare = own || (x.dbTare && x.dbTare(spool.manufacturer, rollWeight) != null ? { grams: x.dbTare(spool.manufacturer, rollWeight) } : null);
    return tare && tare.grams !== null ? Number(tare.grams) : null;
  };
}

/** a measurement may be at most this far below the empty weight (g): load-cell noise, otherwise the spool is missing */
const UNDER_EMPTY_MAX_G = 30;
/** the remainder may exceed the nominal weight of the roll by at most this factor */
const OVER_NAME_FACTOR = 1.1;

/**
 * Can the measurement be booked as remainder? A remainder above the nominal weight of the roll or a measurement clearly below the empty weight (spool missing)
 * is not booked (a2cd2-02: 19999 g on a 1 kg roll, 0 g without a spool).
 * @param {number} grams gross weight
 * @param {number} tare empty weight
 * @param {any} spool roll
 * @returns {string|null} reason why it is not booked, otherwise null
 */
export function bookReason(grams, tare, spool) {
  if (grams < tare - UNDER_EMPTY_MAX_G) return 'Messung liegt unter dem Leergewicht (Spule fehlt?)';
  if (grams - tare > (Number(spool.weight_g) || DEFAULT_SPOOL_G) * OVER_NAME_FACTOR) return 'Rest über dem Nenngewicht der Rolle';
  return null;
}
