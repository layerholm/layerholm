// Set versus single spools in the price comparison: a shop link can sell a set of several spools (pack_qty, default 1).
// The comparison calculates per link: how many packs are needed for the quantity, what one spool costs and what one kilo costs.
import { fieldLabel } from '../util/field-labels.js';

/** largest set a link may describe (spools per pack) */
export const PACK_MAX = 100;
/** grams per kilo */
const GRAMS_PER_KG = 1000;
/** Cents per euro (round prices to 2 decimals) */
const CENT = 100;
/** Round a number to 2 decimals. @param {number} x @returns {number} */
const cents = (x) => Math.round(x * CENT) / CENT;

/**
 * Check the pack size: whole number from 1 to PACK_MAX. Empty, 0, negative or text is rejected.
 * @param {unknown} value input
 * @param {string} field field name for the error message
 * @param {new (status: number, message: string) => Error} HttpError error class (400)
 * @returns {number} spools per pack
 */
export function cleanPackQty(value, field, HttpError) {
  const text = String(value ?? '').trim();
  const n = /^\d+$/.test(text) ? Number(text) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > PACK_MAX) throw new HttpError(400, `„${fieldLabel(field)}“: ganze Zahl von 1 bis ${PACK_MAX} (Rollen je Packung)`);
  return n;
}

/** Pack size from the database, invalid = 1. @param {unknown} value @returns {number} */
export const packOf = (value) => (Number.isInteger(Number(value)) && Number(value) >= 1 ? Number(value) : 1);

/**
 * What a link costs for the wanted quantity: packs, spools included, surplus, price per spool and per kilo.
 * @param {number} price price of one pack in €
 * @param {number} packQty spools per pack
 * @param {number} qty wanted spools
 * @param {number|null} weightG weight of one spool in g, null = unknown
 * @returns {{ packs: number, surplus: number, per_spool: number, per_kg: number|null }}
 */
export function packFigures(price, packQty, qty, weightG) {
  const packs = Math.max(1, Math.ceil(qty / packQty));
  const spoolPrice = price / packQty;
  const perKg = weightG && weightG > 0 ? (spoolPrice * GRAMS_PER_KG) / weightG : null;
  return { packs, surplus: packs * packQty - qty, per_spool: cents(spoolPrice), per_kg: perKg === null ? null : cents(perKg) };
}

/** The goods receipt adds "(4 Stück)" to the name of several pieces */
const COUNTED_NAME = /^(.*) \((\d+) Stück\)$/;
/** Before this day the pieces stood only in the name (the column pack_qty is filled since then) */
const PIECES_STORED_SINCE = '2026-11-28';

/**
 * Name and pieces of an expense. The pieces come from pack_qty; a count in the name is only read for bookings from before the column.
 * @param {{ description?: unknown, pack_qty?: number, created_at?: unknown }} expense
 * @returns {{ name: string, pieces: number }}
 */
export function expensePieces(expense) {
  const text = String(expense.description ?? ''), counted = text.match(COUNTED_NAME), stored = expense.pack_qty > 1 ? expense.pack_qty : 1;
  if (!counted) return { name: text, pieces: stored };
  if (stored > 1) return { name: Number(counted[2]) === stored ? counted[1] : text, pieces: stored };
  const old = String(expense.created_at ?? '') < PIECES_STORED_SINCE;
  return old ? { name: counted[1], pieces: Number(counted[2]) || 1 } : { name: text, pieces: 1 };
}
