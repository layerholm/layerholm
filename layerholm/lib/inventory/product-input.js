// Check what comes in for finished products (lib/inventory/product-routes.js): product, variants, parts and bookings. Nothing is replaced
// silently: an unreadable number or date is refused with a message.
import { readText, strictNumber } from '../core/input-values.js';
import { HttpError } from '../http/http-error.js';
import { checkText } from '../http/text-limits.js';
import { MOVE_KINDS } from './product-stock.js';

/** Largest quantity of one booking or assignment (protection against typos). */
export const MAX_QTY = 100000;
/** Most variants or parts of one product. */
const MAX_LIST = 60;
const NOTE_MAX = 300;
const SKU_MAX = 60;
const COLOR_RE = /^#[0-9a-f]{6}$/i;
/** Highest price of one piece and heaviest piece (protection against typos). */
const MAX_PRICE = 100000;
const MAX_GRAMS = 100000;
/** Weight of one piece in grams, null if empty. @param {unknown} value @returns {number|null} */
const grams = (value) => strictNumber(value, 'Gewicht je Stück', { min: 0, max: MAX_GRAMS });

/** Whole number from min on, null if empty. @param {unknown} value @param {string} label @param {number} [min] @returns {number|null} */
export const whole = (value, label, min = 0) => strictNumber(value, label, { min, max: MAX_QTY, whole: true });

/** A list of objects from the input. @param {unknown} value @param {string} label @returns {Record<string, any>[]} */
function listOf(value, label) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_LIST || value.some((x) => !x || typeof x !== 'object')) throw new HttpError(400, `${label}: höchstens ${MAX_LIST} Einträge`);
  return value;
}

/** One variant of the input. @param {Record<string, any>} v @returns {Record<string, any>} */
function variantInput(v) {
  const color = String(v.color_hex ?? '').trim();
  if (color && !COLOR_RE.test(color)) throw new HttpError(400, 'Farbfeld: bitte eine Farbe wie #ff0000');
  return { id: Number(v.id) || 0, name: checkText(v.name ?? '', 'name') || '', color_hex: color || null, min_stock: whole(v.min_stock, 'Mindestbestand'),
    sku: readText(v.sku, SKU_MAX) };
}

/** One part of the input. @param {Record<string, any>} p @returns {Record<string, any>} */
function partInput(p) {
  const name = checkText(p.name ?? '', 'name');
  if (!name) throw new HttpError(400, 'Jedes Teil braucht einen Namen');
  return { id: Number(p.id) || 0, name, per_product: whole(p.per_product, 'Stück je Produkt', 1) ?? 1, piece_g: grams(p.piece_g) };
}

/**
 * Product with its variants and parts.
 * @param {Record<string, any>} body
 * @returns {{ name: string, note: string|null, model_id: number|null, auto_file: number, piece_g: number|null, variants: Record<string, any>[],
 *   parts: Record<string, any>[] }}
 * @throws {HttpError} 400
 */
export function productInput(body) {
  const name = checkText(body.name ?? '', 'name');
  if (!name) throw new HttpError(400, 'Das Produkt braucht einen Namen');
  return { name, note: readText(body.note, NOTE_MAX), model_id: Number(body.model_id) > 0 ? Math.round(Number(body.model_id)) : null,
    auto_file: body.auto_file === true || body.auto_file === 1 ? 1 : 0, piece_g: grams(body.piece_g), variants: listOf(body.variants, 'Varianten').map(variantInput),
    parts: listOf(body.parts, 'Teile').map(partInput) };
}

/** A date YYYY-MM-DD, empty means today. @param {unknown} value @param {string} today @returns {string} */
function dayInput(value, today) {
  const text = String(value ?? '').trim();
  if (!text) return today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(text))) throw new HttpError(400, 'Datum: bitte ein gültiges Datum');
  return text;
}

/**
 * A booking by hand. Only `correction` may be negative.
 * @param {Record<string, any>} body
 * @param {string} today
 * @returns {{ variant_id: number, kind: string, qty: number, date: string, project_id: number|null, note: string|null, location_id: number|null, unit_cost: number|null }}
 *   unit_cost: price per piece of opening stock (optional; empty = unknown)
 * @throws {HttpError} 400
 */
export function moveInput(body, today) {
  const kind = String(body.kind ?? '');
  if (!MOVE_KINDS.includes(kind)) throw new HttpError(400, 'Unbekannte Art der Buchung');
  const qty = whole(body.qty, 'Menge', kind === 'correction' ? -MAX_QTY : 1);
  if (!qty) throw new HttpError(400, kind === 'correction' ? 'Menge: bitte eine Zahl ungleich 0' : 'Menge: bitte eine ganze Zahl ab 1');
  const price = kind === 'opening' ? strictNumber(body.unit_cost, 'Kosten je Stück', { min: 0, max: MAX_PRICE }) : null;
  return { variant_id: Number(body.variant_id) || 0, kind, qty, date: dayInput(body.date, today), project_id: Number(body.project_id) || null,
    note: readText(body.note, NOTE_MAX), location_id: Number(body.location_id) || null, unit_cost: price };
}
