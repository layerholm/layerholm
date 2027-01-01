// Ranges of the number fields in TABLES (lib/db/tables.js). One place says what may be empty, zero or negative.
import { HttpError } from '../http/http-error.js';
import { strictNumber } from '../core/input-values.js';
import { fieldLabel } from '../util/field-labels.js';

/** Largest quantity (grams, watts, hours); a roll of 99 999 999 999 g was stored before (F9d-08) */
const MAX_QUANTITY = 10_000_000;
/** Largest count of pieces */
const MAX_PIECES = 100_000;
/** Nozzle size in mm */
const SIZE_RANGE = { min: 0.05, max: 10 };
/** Importance of a shopping entry */
const PRIO_RANGE = { min: 1, max: 5 };
/** Places a location takes in the one it lies in, and places of a multicolor unit */
const PARENT_SLOTS_MAX = 1000;
/** at most this many slots a unit has (AMS 3H: 9) */
export const UNIT_SLOTS_MAX = 12;
/** A discount may take the whole price, not more */
const MARGIN_MIN_PCT = -100;

/** Desiccant of a dry box: grams, days until a change, humidity in percent (0 = no reminder) */
const DESICCANT_MAX_G = 100_000, DESICCANT_MAX_DAYS = 3650;
/** Days a spool has spent packed airtight: a hundred years */
const AIRTIGHT_MAX_DAYS = 36_500;

/** Allowed ranges per field, "table.field" wins over "field"; fields without an entry take any number
 * @type {Record<string, { min?: number, max?: number }>} */
const RANGES = {
  'spools.weight_g': { min: 1, max: MAX_QUANTITY }, 'hotends.size': SIZE_RANGE, 'shopping.qty': { min: 1, max: MAX_PIECES },
  prio: PRIO_RANGE, 'locations.parent_slots': { min: 0, max: PARENT_SLOTS_MAX }, 'locations.capacity': { min: 0 }, 'locations.product_store': { min: 0, max: 2 },
  'ams_units.slots': { min: 1, max: UNIT_SLOTS_MAX },
  'projects.margin_pct': { min: MARGIN_MIN_PCT, max: MAX_PIECES }, quote_qty: { min: 1, max: MAX_PIECES }, quote_labor_h: { min: 0, max: MAX_PIECES },
  quote_rate: { min: 0 }, quote_round: { min: 0 }, quote_packaging: { min: 0 }, tool_slot: { min: 0 }, slot_compartment: { min: 0 },
  printer_id: { min: 0 }, parent_id: { min: 0 }, group_id: { min: 0 }, customer_id: { min: 0 }, project_id: { min: 0 }, reel_id: { min: 0 },
  remaining_g: { min: 0, max: MAX_QUANTITY }, tare_g: { min: 0, max: MAX_QUANTITY }, lifetime_hours: { min: 0, max: MAX_QUANTITY },
  power_w: { min: 0, max: MAX_QUANTITY },
  desiccant_g: { min: 0, max: DESICCANT_MAX_G }, desiccant_days: { min: 0, max: DESICCANT_MAX_DAYS }, desiccant_rh: { min: 0, max: 100 },
  airtight_days: { min: 0, max: AIRTIGHT_MAX_DAYS },
};

/** Columns without "empty": a change must not clear them (on create the defaults fill them) */
const NEVER_EMPTY = new Set(['spools.weight_g', 'shopping.qty', 'locations.sort', 'ams_units.slots', 'ams_units.sort', 'printers.lifetime_hours',
  'printers.power_w']);


/**
 * Check a cleaned number of a table record against its range. A value the record already has passes: forms send every field back, and an
 * old entry outside today's limits must stay editable.
 * @param {string} table table of TABLES
 * @param {string} field column
 * @param {unknown} number cleaned value (null = empty)
 * @param {Record<string, unknown>} [existing] the record that is being changed (none on create)
 * @returns {void}
 * @throws {HttpError} 400 outside the range or when a needed value was cleared
 */
export function checkTableNumber(table, field, number, existing) {
  if (existing && existing[field] === number) return;
  if (number === null && existing && NEVER_EMPTY.has(`${table}.${field}`)) throw new HttpError(400, `${fieldLabel(field)} darf nicht leer sein`);
  const range = RANGES[`${table}.${field}`] || RANGES[field];
  if (range && typeof number === 'number') strictNumber(number, fieldLabel(field), range);
}
