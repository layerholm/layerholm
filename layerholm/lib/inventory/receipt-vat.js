// Goods receipt with VAT details (feature "purchase_vat"): each line and the shipping say whether they were typed with or without VAT. The
// pieces get the amount paid in price and the amount without VAT beside it, both split to the cent, so the sums match the line.
import { cleanVatMode, cleanVatPct, netOf, priceParts } from './vat-price.js';

const CENTS = 100;
/** An amount in whole cents. @param {number} euros @returns {number} */
const cents = (euros) => Math.round(euros * CENTS);

/** @typedef {{ mode: 'gross'|'net', pct: number }} Vat */

/**
 * What a line or the shipping says, null = nothing (or the feature is off).
 * @param {{ on: boolean, pct: number }} config vatConfig(db)
 * @param {unknown} mode
 * @param {unknown} pct
 * @returns {Vat|null}
 */
export function readVat(config, mode, pct) {
  const kind = config.on ? cleanVatMode(mode) : null;
  return kind ? { mode: kind, pct: cleanVatPct(pct, config.pct) } : null;
}

/**
 * A typed amount as paid and without VAT; unchanged and without net amount if it says nothing.
 * @param {number} typed
 * @param {Vat|null} vat
 * @returns {{ total: number, net: number|null }}
 */
export function paidAndNet(typed, vat) {
  if (!vat) return { total: typed, net: null };
  const parts = priceParts(typed, vat.mode, vat.pct);
  return { total: Number(parts.price), net: parts.price_net };
}

/**
 * Put kind, rate and the net share on the pieces of one line.
 * @param {{ rec: any }[]} units pieces of the line
 * @param {number[]} netCents net amount per piece
 * @param {Vat} vat
 * @returns {void}
 */
export function markUnits(units, netCents, vat) {
  units.forEach((unit, i) => Object.assign(unit.rec, { vat_mode: vat.mode, vat_pct: vat.pct, price_net: netCents[i] / CENTS }));
}

/**
 * The net part of each shipping share. Shipping that says nothing counts, for a piece with a rate, at that rate.
 * @param {{ rec: any }[]} units
 * @param {number[]} shares paid share per piece in cents
 * @param {number[]|null} netShares net share per piece in cents, if the shipping says something
 * @returns {void}
 */
export function addShippingNet(units, shares, netShares) {
  units.forEach((unit, i) => {
    if (!unit.rec.vat_mode) return;
    const share = netShares ? netShares[i] : cents(netOf(shares[i] / CENTS, unit.rec.vat_pct));
    unit.rec.price_net = (cents(unit.rec.price_net) + share) / CENTS;
  });
}

/**
 * The shipping columns of a goods receipt: paid amount, net amount, kind and rate.
 * @param {number} typed
 * @param {Vat|null} vat
 * @returns {{ shipping: number, shipping_net?: number|null, shipping_vat_mode?: string, shipping_vat_pct?: number }}
 */
export function shippingColumns(typed, vat) {
  if (!vat) return { shipping: typed };
  const { total, net } = paidAndNet(typed, vat);
  return { shipping: total, shipping_net: net, shipping_vat_mode: vat.mode, shipping_vat_pct: vat.pct };
}

/**
 * The amount paid for a typed amount of a draft (order not booked yet).
 * @param {{ on: boolean, pct: number }} config vatConfig(db)
 * @param {number} typed
 * @param {unknown} mode
 * @param {unknown} pct
 * @returns {number}
 */
export const paidOf = (config, typed, mode, pct) => paidAndNet(typed, readVat(config, mode, pct)).total;

/**
 * A stored amount as it would be typed again. Without VAT only if typing it gives the amount paid to the cent, else as paid.
 * @param {{ on: boolean }} config vatConfig(db); off = the amount paid, nothing else
 * @param {number} paid
 * @param {{ mode?: any, pct?: any, net?: any }} stored
 * @returns {{ typed: number, mode: 'gross'|'net'|null, pct: number|null }}
 */
export function asTyped(config, paid, { mode, pct, net }) {
  if (!config.on || !mode) return { typed: paid, mode: null, pct: null };
  const exact = mode === 'net' && net !== null && net !== undefined && Number(priceParts(net, 'net', pct || 0).price) === paid;
  return exact ? { typed: net, mode: 'net', pct } : { typed: paid, mode: 'gross', pct };
}

/**
 * Two shipping amounts of drafts as one. Typed the same way they add up as typed, otherwise as paid amounts.
 * @param {{ on: boolean, pct: number }} config
 * @param {{ amount: number, mode?: any, pct?: any }} a
 * @param {{ amount: number, mode?: any, pct?: any }} b
 * @returns {{ amount: number, mode: any, pct: any }}
 */
export function joinShipping(config, a, b) {
  /** Two amounts added to the cent. @param {number} x @param {number} y @returns {number} */
  const sum = (x, y) => (cents(x) + cents(y)) / CENTS;
  if ((a.mode || null) === (b.mode || null) && (a.pct ?? null) === (b.pct ?? null)) return { amount: sum(a.amount, b.amount), mode: a.mode, pct: a.pct };
  return { amount: sum(paidOf(config, a.amount, a.mode, a.pct), paidOf(config, b.amount, b.mode, b.pct)), mode: 'gross', pct: a.mode ? a.pct : b.pct };
}
