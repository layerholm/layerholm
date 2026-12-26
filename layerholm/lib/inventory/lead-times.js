// Delivery time when reordering: per variety (column sorts.lead_days) and per shop (setting shop_lead_days, one line "shop: days").
// The variety applies first, then the shop with the best last price, otherwise the lead time from order_lead_days.

import { nameKey } from '../util/name-key.js';

export const LEAD_MAX_DAYS = 365;
export const LEAD_MIN_DAYS = 1;
const LEAD_ECHO = 60;
export const LEAD_SETTING_KEYS = ['shop_lead_days'];
const LEAD_MAX_LINES = 40;
const LEAD_MAX_TEXT = 2000;
const LEAD_LINE = /^(.{1,80}?)\s*[:=]\s*(\d{1,3})(?:\s*(?:Tage?|d))?$/i;

/**
 * Read lines "shop: days". Empty lines and lines with # do not count; invalid lines go into `bad`.
 * @param {unknown} text setting shop_lead_days
 * @returns {{ days: Map<string, number>, lines: string[], bad: string[] }} days per shop (lowercase), clean lines, invalid lines
 */
export function parseShopLeadTimes(text) {
  const days = new Map(), lines = [], bad = [];
  for (const raw of String(text ?? '').split(/\r?\n/).slice(0, LEAD_MAX_LINES)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = LEAD_LINE.exec(line), n = m ? Number(m[2]) : 0;
    if (!m || n < LEAD_MIN_DAYS || n > LEAD_MAX_DAYS) { bad.push(line.slice(0, LEAD_ECHO)); continue; }
    const shop = m[1].trim();
    days.set(nameKey(shop), n);
    lines.push(`${shop}: ${n}`);
  }
  return { days, lines, bad };
}

/**
 * Check the setting shop_lead_days and store it as clean lines.
 * @param {unknown} value input
 * @param {new (status: number, message: string) => Error} HttpError error class (400)
 * @returns {string} lines "shop: days"
 */
export function shopLeadTimesText(value, HttpError) {
  const text = String(value ?? '');
  if (text.length > LEAD_MAX_TEXT) throw new HttpError(400, `Lieferzeiten: höchstens ${LEAD_MAX_TEXT} Zeichen`);
  const { lines, bad } = parseShopLeadTimes(text);
  if (bad.length) {
    throw new HttpError(400, `Lieferzeit je Händler: „${bad[0]}“ passt nicht. Schreibe je Zeile „Händler: Tage“, zum Beispiel „Bambu Lab Shop: 5“ (1 bis ${LEAD_MAX_DAYS}).`);
  }
  return lines.join('\n');
}

/**
 * Choose the delivery time for a variety.
 * @param {{ sortDays?: number|null, shop?: string|null, shopDays: Map<string, number>, fallback: number }} x
 *   days of the variety, shop with the best price, days per shop, global lead time
 * @returns {{ days: number, source: 'sort'|'shop'|'default' }} days and where they come from
 */
export function leadDaysFor({ sortDays, shop, shopDays, fallback }) {
  if (sortDays) return { days: sortDays, source: 'sort' };
  const byShop = shop ? shopDays.get(nameKey(String(shop).trim())) : null;
  return byShop ? { days: byShop, source: 'shop' } : { days: fallback, source: 'default' };
}

/**
 * Look up the delivery time of a variety (own value, otherwise shop with the best last price, otherwise the lead time).
 * @param {(label: object) => { shop: string }[]} suppliersFor shops of the variety, best first
 * @param {{ manufacturer: string, material: string, color: string }} label variety (lower case)
 * @param {{ shopText: unknown, fallback: number, sort?: { lead_days?: number|null } }} rest setting shop_lead_days, lead time of the settings, profile of the variety
 * @returns {{ days: number, source: 'sort'|'shop'|'default' }} days and origin
 */
export function leadForSort(suppliersFor, label, { shopText, fallback, sort }) {
  const shopDays = parseShopLeadTimes(shopText).days;
  const best = shopDays.size && !(sort && sort.lead_days) ? suppliersFor(label)[0] : null;
  return leadDaysFor({ sortDays: sort && sort.lead_days, shop: best && best.shop, shopDays, fallback });
}

/**
 * Addition for the reason in the reorder suggestion: names the delivery time if the variety or shop has its own.
 * @param {{ days: number, source: string }} lead delivery time
 * @returns {string} empty or ", Lieferzeit N Tage"
 */
export const leadNote = (lead) => (lead.source === 'default' ? '' : `, Lieferzeit ${lead.days} ${lead.days === 1 ? 'Tag' : 'Tage'}`);
