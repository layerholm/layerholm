// Purchase prices with or without VAT (feature "purchase_vat", off by default). Every price column keeps the amount paid; beside it stand the kind
// it was typed in, the rate and the amount without VAT. Here is the one calculation both ways (cents, half up), which amount a calculation takes
// (setting price_vat_basis) and what a saved form means. public/vat.js has the same two calculations for the preview (tests/unit/vat-price).
import { isOn } from '../core/features.js';
import { VAT_TABLES } from '../db/vat-columns.js';
import { HttpError } from '../http/http-error.js';

/** Kinds a price can be typed in; '' or missing = not said */
export const VAT_MODES = ['gross', 'net'];
/** Rate as long as nothing else is set (percent) */
export const VAT_PCT_DEFAULT = 19;
/** The whole of a price in percent, and the highest rate that can be entered */
const PERCENT = 100;
/** The base of the decimal places */
const DECIMAL = 10;
/** Decimals of an amount; unit prices of small parts keep fractions of a cent */
const CENT_DIGITS = 2, UNIT_DIGITS = 5;

/** Decimals of the price of this table. @param {string} table @returns {number} */
export const priceDigits = (table) => (table === 'parts' ? UNIT_DIGITS : CENT_DIGITS);

/** Round half away from zero, without the float error of 1.005. @param {number} x @param {number} digits @returns {number} */
function roundAmount(x, digits) {
  const f = DECIMAL ** digits;
  return (Math.sign(x) * Math.round(Math.abs(x) * f * (1 + Number.EPSILON))) / f;
}
/** Amount with VAT. @param {number} net @param {number} pct rate in percent @param {number} [digits] @returns {number} */
export const grossOf = (net, pct, digits = CENT_DIGITS) => roundAmount((net * (PERCENT + pct)) / PERCENT, digits);
/** Amount without VAT. @param {number} gross @param {number} pct @param {number} [digits] @returns {number} */
export const netOf = (gross, pct, digits = CENT_DIGITS) => roundAmount((gross * PERCENT) / (PERCENT + pct), digits);

/**
 * The settings of this feature, read directly: the callers have the database only.
 * @param {import('../core/types.js').Db} db
 * @returns {{ on: boolean, net: boolean, mode: 'gross'|'net', pct: number }} net = calculations take the amount without VAT
 */
export function vatConfig(db) {
  /** One setting. @param {string} key @returns {any} */
  const read = (key) => {
    const value = db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value;
    try { return value === undefined ? undefined : JSON.parse(String(value)); } catch { return value; }
  };
  const on = isOn({ ui: read('ui') }, 'purchase_vat');
  const pct = Number(read('price_vat_pct') ?? VAT_PCT_DEFAULT);
  return { on, net: on && read('price_vat_basis') === 'net', mode: read('price_vat_mode') === 'net' ? 'net' : 'gross',
    pct: Number.isFinite(pct) ? pct : VAT_PCT_DEFAULT };
}

/**
 * The amount a calculation takes: paid, or without VAT if the setting says so and the entry says what it is. An entry without that stays as is.
 * @param {Record<string, any>} row with price, vat_mode, vat_pct, price_net
 * @param {boolean} net vatConfig(db).net
 * @returns {number|null|undefined}
 */
export function usedPrice(row, net) {
  if (!net || !row.vat_mode || row.price === null || row.price === undefined) return row.price;
  return row.price_net ?? netOf(row.price, row.vat_pct || 0);
}
/** A row with the amount a calculation takes in price. @template {Record<string, any>} T @param {T} row @param {boolean} net @returns {T} */
export const atUsedPrice = (row, net) => (net && row.vat_mode ? { ...row, price: usedPrice(row, net) } : row);

/** usedPrice as SQL. @param {boolean} net @param {string} [prefix] table alias with dot @returns {string} */
export const priceSql = (net, prefix = '') => (net
  ? `CASE WHEN ${prefix}vat_mode IS NULL THEN ${prefix}price ELSE COALESCE(${prefix}price_net,
    ROUND(${prefix}price * 100.0 / (100 + COALESCE(${prefix}vat_pct, 0)), 2)) END`
  : `${prefix}price`);

/** The amount as it was typed: without VAT if typed so. @param {Record<string, any>} row @returns {number|null|undefined} */
export const typedPrice = (row) => (row.vat_mode === 'net' && row.price_net !== null && row.price_net !== undefined ? row.price_net : row.price);

/** Kind from the input. @param {unknown} value @returns {'gross'|'net'|null} @throws {HttpError} 400 for another word */
export function cleanVatMode(value) {
  const mode = String(value ?? '').trim();
  if (mode && !VAT_MODES.includes(mode)) throw new HttpError(400, 'MwSt.: „mit“, „ohne“ oder leer');
  return /** @type {'gross'|'net'|null} */ (mode || null);
}
/** Rate from the input, comma allowed. @param {unknown} value @param {number} fallback when empty @returns {number} @throws {HttpError} 400 */
export function cleanVatPct(value, fallback) {
  const text = String(value ?? '').trim().replace('%', '').trim().replace(',', '.');
  const pct = text ? Number(text) : fallback;
  if (!Number.isFinite(pct) || pct < 0 || pct > PERCENT) throw new HttpError(400, 'MwSt.-Satz: eine Zahl von 0 bis 100');
  return pct;
}

/**
 * What a typed amount means: the amount paid and the one without VAT.
 * @param {number|null|undefined} typed
 * @param {'gross'|'net'|null} mode null = not said
 * @param {number} pct
 * @param {number} [digits]
 * @returns {{ price: number|null|undefined, price_net: number|null, vat_mode: 'gross'|'net'|null, vat_pct: number|null }}
 */
export function priceParts(typed, mode, pct, digits = CENT_DIGITS) {
  if (!mode || typed === null || typed === undefined) return { price: typed, price_net: null, vat_mode: null, vat_pct: null };
  const price = mode === 'net' ? grossOf(typed, pct, digits) : typed;
  return { price, price_net: mode === 'net' ? typed : netOf(typed, pct, digits), vat_mode: mode, vat_pct: pct };
}

/**
 * Put the VAT details of a form into the record to be saved. Without the field vat_mode the price stays the amount paid. Feature off: nothing.
 * @param {object} o
 * @param {import('../core/types.js').Db} o.db
 * @param {string} o.table
 * @param {Record<string, any>} o.body input
 * @param {Record<string, any>} o.rec cleaned record (is changed)
 * @param {Record<string, any>} [o.existing] stored record of a change
 * @returns {void}
 */
export function applyVat({ db, table, body, rec, existing }) {
  if (!body || !('vat_mode' in body) || !VAT_TABLES.includes(table)) return;
  const config = vatConfig(db);
  if (!config.on) return;
  const mode = cleanVatMode(body.vat_mode);
  const pct = mode ? cleanVatPct(body.vat_pct, existing?.vat_pct ?? config.pct) : 0;
  const typed = 'price' in rec ? rec.price : existing && typedPrice(existing);
  const parts = priceParts(typed, mode, pct, priceDigits(table));
  Object.assign(rec, parts);
  if (typed === undefined) delete rec.price;
}

/** Settings of the feature: what calculations take, how a new price is typed in by default, the usual rate */
export const VAT_SETTING_KEYS = ['price_vat_basis', 'price_vat_mode', 'price_vat_pct'];
/** A choice of the two kinds, anything else is "with VAT". @param {unknown} value @returns {'gross'|'net'} */
const kindSetting = (value) => (value === 'net' ? 'net' : 'gross');
/** Checks of these settings, for lib/core/settings.js */
export const VAT_NORMALIZERS = { price_vat_basis: kindSetting, price_vat_mode: kindSetting,
  price_vat_pct: (/** @type {unknown} */ value) => cleanVatPct(value, VAT_PCT_DEFAULT) };

/** The VAT columns of the CSV files (only while the feature is on): beside "Preis" and "Betrag", which stay the amounts paid. */
export const VAT_CSV_COLUMNS = /** @type {Array<[string, (r: Record<string, any>) => any]>} */ ([
  ['MwSt.-Art', (r) => (r.vat_mode === 'net' ? 'ohne' : r.vat_mode === 'gross' ? 'mit' : '')], ['MwSt. %', (r) => (r.vat_mode ? String(r.vat_pct).replace('.', ',') : '')],
  ['Netto €', (r) => (r.vat_mode && r.price_net !== null && r.price_net !== undefined ? Number(r.price_net).toFixed(2).replace('.', ',') : '')]]);

/**
 * What the VAT cells of an imported line say; the price cell is the amount paid. Nothing readable = nothing.
 * @param {{ mode: unknown, pct: unknown, net: number|null }} cells net = the amount without VAT, if the file has it
 * @param {number} price
 * @returns {{ vat_mode: 'gross'|'net', vat_pct: number, price_net: number }|{}}
 */
export function vatFromCells({ mode, pct, net }, price) {
  const word = String(mode ?? '').trim().toLowerCase();
  const kind = /^(ohne|netto|net)/.test(word) ? 'net' : /^(mit|brutto|gross)/.test(word) ? 'gross' : null;
  const rate = Number(String(pct ?? '').replace('%', '').replace(',', '.').trim() || VAT_PCT_DEFAULT);
  if (!kind || !price || !(rate >= 0 && rate <= PERCENT)) return {};
  return { vat_mode: kind, vat_pct: rate, price_net: net ?? netOf(price, rate) };
}

/**
 * Write what another record says about VAT (an imported line, a template) onto a new record.
 * @param {import('../core/types.js').Db} db
 * @param {string} table from VAT_TABLES
 * @param {number} id
 * @param {Record<string, any>|null|undefined} vat
 */
export function saveVat(db, table, id, vat) {
  if (!vat?.vat_mode || !VAT_TABLES.includes(table) || !vatConfig(db).on) return;
  db.prepare(`UPDATE ${table} SET vat_mode = ?, vat_pct = ?, price_net = ? WHERE id = ?`).run(vat.vat_mode, vat.vat_pct, vat.price_net, id);
}

/** Words that say the prices of a text are without VAT, and words that say they include it */
const NET_WORDS = new RegExp(['netto-?(preis|betrag)', '(einzelpreis|preis|summe|betrag)\\s*\\(?netto', 'zzgl\\.?[^\\n]{0,8}(mwst|ust|mehrwertsteuer|umsatzsteuer)',
  '(exkl\\.?|ohne)\\s+(mwst|ust|mehrwertsteuer)'].join('|'), 'i');
const GROSS_WORDS = /(inkl\.?|incl\.?|einschl\.?|enthalten[^\n]{0,4})[^\n]{0,12}(mwst|ust\b|mehrwertsteuer|umsatzsteuer)|bruttopreis/i;
const RATE_WORDS = /\b(\d{1,2})\s*%\s*(mwst|ust|mehrwertsteuer|umsatzsteuer)|(mwst|ust|mehrwertsteuer)\.?\s*\(?\s*(\d{1,2})\s*%/gi;

/**
 * What a receipt or order mail says about its prices. Both or neither = no suggestion; several rates = no rate.
 * @param {string} text
 * @returns {{ mode: 'gross'|'net', pct: number|null }|null}
 */
export function detectVat(text) {
  const net = NET_WORDS.test(text), gross = GROSS_WORDS.test(text);
  if (net === gross) return null;
  const rates = new Set([...text.matchAll(RATE_WORDS)].map((m) => Number(m[1] ?? m.at(-1))));
  return { mode: net ? 'net' : 'gross', pct: rates.size === 1 ? [...rates][0] : null };
}

/**
 * A proposal from an order mail with the suggestion on its lines and shipping (feature on, and the mail says it). The user sees and can change it.
 * @param {import('../core/types.js').Db} db
 * @param {{ header: Record<string, any>, items: Record<string, any>[] }} proposal
 * @param {string|null|undefined} text the mail
 */
export function suggestVat(db, proposal, text) {
  const config = vatConfig(db);
  const found = config.on && text ? detectVat(String(text)) : null;
  if (!found || !proposal?.items) return proposal;
  const pct = found.pct ?? config.pct;
  return { ...proposal, header: { ...proposal.header, shipping_vat_mode: found.mode, shipping_vat_pct: pct },
    items: proposal.items.map((i) => ({ ...i, vat_mode: found.mode, vat_pct: pct })) };
}

/** The row of a priced record with the amount a calculation takes. @template T @param {import('../core/types.js').Db} db @param {T} row @returns {T} */
export const usedRow = (db, row) => (/** @type {any} */ (row)?.vat_mode ? atUsedPrice(/** @type {any} */ (row), vatConfig(db).net) : row);

/** The three VAT columns of a record that says something, else nothing. @param {Record<string, any>} row */
export const vatFields = (row) => (row.vat_mode ? { vat_mode: row.vat_mode, vat_pct: row.vat_pct, price_net: row.price_net } : {});
