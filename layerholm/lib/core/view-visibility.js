// What the role `Nur ansehen` (and with it every API read key, lib/core/interface.js) sees of projects, prints and
// print wishes. Before, already without customer, prices, calculation and invoice; since the owner's decision of 30.11.
// (audit run 6, A1-04/K6-10) also without personal names (the field for whom), notes and everything guests write (title, messages, link, purpose).
// One place for all paths (table routes, project list, print list, wish list).

// Since 30.12. the admin may also allow or remove areas per account (lib/auth/rights.js). Two of them decide what an answer holds:
// names (area 'customers') and amounts (area 'prices'). Without areas of its own only `Nur ansehen` is affected, as before.

/** Project and print fields about persons, and about money; invoice and quote are both */
const PEOPLE_FIELDS = /^(customer_id|invoice_|quote_|public_token|person$|notes$)/;
const MONEY_FIELDS = /^(price_agreed|paid|margin|invoice_|quote_|price_suggestion|sale_)/;
/** Every field that holds an amount or the settings of amounts (account without the area 'prices') */
const AMOUNT_KEY = /(^|_)(price|cost|costs|amount|eur|margin|paid|fee|fees|markup|discount|revenue|profit|spent|surcharge|per_kg)(_|$)/;
const MORE_AMOUNT_KEYS = new Set(['net', 'gross', 'vat', 'tax', 'sum', 'sums', 'sum_items', 'earned', 'worth', 'saving', 'stock_value', 'stock_total', 'rest_value', 'hourly_rate',
  'quote_rate', 'quote_hourly_rate', 'total_due', 'line_total', 'consumables_per_h', 'consumables_default_per_h', 'consumables_sum',
  'depreciation_per_h', 'power_per_h']);
/** The parts of a cost sum carry plain names: on these paths a number under one of them is money (a text is not, e.g. the material of a spool) */
const COST_PART_PLACES = new Set(['insights', 'review', 'monthreview', 'stats', 'prints', 'glance', 'planned']);
const COST_PART_KEYS = new Set(['material', 'depreciation', 'consumables', 'power', 'markup', 'parts', 'value', 'per_kg', 'avg', 'total']);
/** A total or the shipping is money on these paths (elsewhere "total" counts pieces) */
const TOTAL_PLACES = new Set(['purchases', 'incoming', 'stats', 'costs', 'review', 'monthreview', 'insights', 'sales', 'invoices', 'shopping', 'order', 'expenses', 'receipt']);
/** Sentences the app writes itself, on these paths, may name an amount; what people type stays as it is */
const TEXT_PLACES = new Set(['glance', 'waiting', 'insights', 'trash', 'repairs', 'stats', 'review', 'monthreview', 'badges', 'comfort']);
const TEXT_KEYS = new Set(['label', 'text', 'title', 'detail', 'line', 'sub', 'message', 'info', 'summary', 'hint', 'value', 'why']);
const AMOUNT_TEXT = /-?\d[\d.]*(,\d+)?(\s|\u00a0)*€/g;
/** Fields of a print wish that `Nur ansehen` gets (title, state, material, color, quantity, no guest details) */
const WISH_FIELDS = ['id', 'title', 'status', 'status_label', 'material', 'color', 'color_hex', 'qty', 'created_at', 'updated_at', 'model',
  'state', 'project_id', 'planned_id', 'model_id', 'file_state'];

/** @typedef {{ role?: string, areas?: Record<string, boolean>|null }|null|undefined} Reader */

/** No names of persons for this reader? @param {Reader} me @returns {boolean} */
export const peopleHidden = (me) => !!me && (me.areas?.customers === false || (me.role === 'view' && me.areas?.customers !== true));
/**
 * No guest details of print wishes for this reader? "Nur ansehen" with the area 'wishes' granted answers guests, so it reads what the workshop reads
 * (unless names were removed for it).
 * @param {Reader} me
 * @returns {boolean}
 */
export const wishPeopleHidden = (me) => peopleHidden(me) && !(me?.areas?.wishes === true && me.areas.customers !== false);
/** No amount at all for this reader? @param {Reader} me @returns {boolean} */
export const moneyHidden = (me) => !!me && me.areas?.prices === false;
/** No purchase amounts, sales prices and margins for this reader? @param {Reader} me @returns {boolean} */
export const purchaseHidden = (me) => moneyHidden(me) || (!!me && me.role === 'view' && me.areas?.prices !== true);

/** Anything left out for this reader? @param {Reader} me @returns {boolean} */
export const restricted = (me) => peopleHidden(me) || purchaseHidden(me);

/** Does the user have read access only (role `Nur ansehen` or API read key)? @param {Reader} me @returns {boolean} */
export const onlyView = (me) => !!me && me.role === 'view';

/**
 * Project or print without what this reader may not see: persons, money or both.
 * @param {Record<string, any>} line
 * @param {Reader} me
 * @returns {Record<string, any>}
 */
export function lineFor(line, me) {
  const people = peopleHidden(me), money = purchaseHidden(me);
  if (!people && !money) return line;
  return Object.fromEntries(Object.entries(line).filter(([k]) => !(people && PEOPLE_FIELDS.test(k)) && !(money && MONEY_FIELDS.test(k))));
}

/** Word that replaces the name of the borrower (shown to the reader). */
export const LENT_OUT = 'verliehen';

/** Spool without the name of whom it is lent to (only `verliehen`). @param {Record<string, any>} spool @returns {Record<string, any>} */
export const spoolForView = (spool) => (spool && spool.lent_to ? { ...spool, lent_to: LENT_OUT } : spool);

/** Fields that name the account behind an entry (note slip, printer lock, repair, job slip); lib/util/name-fields.js lists the columns. */
const ACCOUNT_KEYS = new Set(['notes_by', 'locked_by', 'created_by', 'done_by']);
/** Note slip and printer lock carry the name as "by". */
const SIGNED_KEYS = new Set(['memo', 'locked']);

/**
 * JSON.stringify replacer for every answer to `Nur ansehen`: the name of a borrower or an account never leaves the server, whatever the route nests it in.
 * @param {string} key
 * @param {unknown} value
 * @returns {unknown}
 */
export function hideForView(key, value) {
  if (!value) return value;
  if (key === 'lent_to') return LENT_OUT;
  if (key === 'piece_texts') return [];
  if (ACCOUNT_KEYS.has(key)) return '';
  return SIGNED_KEYS.has(key) && typeof value === 'object' ? { ...value, by: '' } : value;
}

/**
 * Amounts of purchases and expenses that `Nur ansehen` does not get, by the first part of the API path (owner's decision of 24.12.).
 * Material and print costs stay visible, and so does the price stored at a spool, hotend or plate.
 */
const PURCHASE_AMOUNTS = new Map([
  ['purchases', new Set(['total', 'shipping', 'shipping_net', 'price', 'price_net', 'list_price'])],
  ['incoming', new Set(['total', 'shipping', 'price', 'price_net'])],
  ['expenses', new Set(['price', 'price_net'])],
  ['accessories', new Set(['price', 'price_total', 'unit_price', 'stock_value'])],
  ['costs', new Set(['amount', 'price', 'price_net', 'list_price', 'amount_shares'])],
  ['review', new Set(['eur'])],
  ['stats', new Set(['total', 'amount', 'spent'])],
  ['printers', new Set(['price', 'price_net'])],
  ['repairs', new Set(['price', 'cost'])],
  ['maintenance', new Set(['cost'])],
  ['printplus', new Set(['profit', 'profit_unassigned'])], // sales figures in „Drucker im Vergleich“
]);

/** Fields that keep a part, by path and key: the price of a small part stays, what was paid for a purchase goes. @type {Record<string, Record<string, (value: any) => any>>} */
const PARTLY = {
  parts: { bought: (list) => list.map((/** @type {Record<string, any>} */ { price: _paid, ...line }) => line) },
  repairs: { user: () => '', note: (text) => (typeof text === 'string' ? text.replace(/ \(-?[\d.,]+\s*€\)(?=, (?:unterwegs|im Zulauf)$)/, '') : text) },
  review: { maint: ({ cost: _paid, ...rest }) => rest },
};

/** Keys that are amounts only in the places of TOTAL_PLACES */
const TOTAL_KEYS = new Set(['total', 'shipping', 'shipping_net']);
/** Is this key of an answer an amount (for a reader without the area 'prices')? @param {string} key @param {string} place @returns {boolean} */
export const amountKey = (key, place) => AMOUNT_KEY.test(key) || MORE_AMOUNT_KEYS.has(key) || (TOTAL_PLACES.has(place) && TOTAL_KEYS.has(key));

/** JSON.stringify replacer for the purchase amounts of a path (`Nur ansehen`). @param {string} place @returns {(key: string, value: any) => unknown} */
function purchaseReplacer(place) {
  const amounts = PURCHASE_AMOUNTS.get(place), partly = Object.hasOwn(PARTLY, place) ? PARTLY[place] : {};
  return (key, value) => (amounts?.has(key) ? undefined : Object.hasOwn(partly, key) && value ? partly[key](value) : value);
}

/**
 * A field named like an amount that only counts: the total of a progress ("3 of 5"), and the columns of the order board (their sums are zeroed
 * by the board itself).
 * @param {Record<string, any>} holder
 * @param {string} place
 * @param {string} key
 * @returns {boolean}
 */
const countsOnly = (holder, place, key) => (key === 'total' && ('done' in holder || 'ready' in holder)) || (place === 'sales' && key === 'sums');

/** The value for a reader without amounts: amount fields go, amounts in sentences of the app become a dash. @param {string} place */
const moneyReplacer = (place) => /** @this {Record<string, any>} @param {string} key @param {unknown} value */ function money(key, value) {
  if (place === 'badges') return value; // counts only: what a badge has reached is no amount
  if (countsOnly(this, place, key)) return value;
  if (amountKey(key, place) || (typeof value === 'number' && COST_PART_PLACES.has(place) && COST_PART_KEYS.has(key))) return undefined;
  return typeof value === 'string' && TEXT_PLACES.has(place) && TEXT_KEYS.has(key) ? value.replace(AMOUNT_TEXT, '– €') : value;
};

/**
 * JSON.stringify replacer for an answer to this reader on this path; undefined = the answer goes out as it is.
 * @param {Reader} me
 * @param {string} url request path
 * @returns {((key: string, value: unknown) => unknown)|undefined}
 */
export function replacerFor(me, url) {
  const place = url.split(/[/?]/)[2];
  const steps = [peopleHidden(me) && hideForView, purchaseHidden(me) && purchaseReplacer(place), moneyHidden(me) && moneyReplacer(place)].filter((step) => !!step);
  if (!steps.length) return undefined;
  /** All steps in turn, each with the object that holds the field. @this {unknown} @param {string} key @param {unknown} value */
  const redact = function redact(key, value) {
    return steps.reduce((v, step) => (v === undefined ? v : step.call(this, key, v)), value);
  };
  return redact;
}

/**
 * The write body without fields the sender cannot read: a form that got no value must not erase the stored one.
 * @param {Reader} me
 * @param {string} url request path
 * @param {any} body
 * @returns {any}
 */
export function bodyFor(me, url, body) {
  const people = peopleHidden(me), money = purchaseHidden(me), place = url.split(/[/?]/)[2];
  if (!me?.areas || (!people && !money) || place === 'auth' || !body || typeof body !== 'object' || Buffer.isBuffer(body)) return body;
  /** May this field of the body stay? */
  const keeps = (/** @type {string} */ key, /** @type {unknown} */ value) => !(people && (PEOPLE_FIELDS.test(key) || (key === 'lent_to' && value === LENT_OUT)))
    && !(money && (MONEY_FIELDS.test(key) || PURCHASE_AMOUNTS.get(place)?.has(key) || (moneyHidden(me) && amountKey(key, place))));
  /** Objects and lists, all levels. @param {any} v @returns {any} */
  const clean = (v) => {
    if (Array.isArray(v)) return v.map(clean);
    if (!v || typeof v !== 'object') return v;
    return Object.fromEntries(Object.entries(v).filter(([k, x]) => keeps(k, x)).map(([k, x]) => [k, clean(x)]));
  };
  return clean(body);
}

/** Costs per printer without purchase price, extras and the sum that contains them. @param {Record<string, any>} costs @returns {Record<string, any>} */
export const printerCostsForView = (costs) => ({ printers: costs.printers.map(printerForView) });

/** One printer of the costs per printer without what was paid. @param {Record<string, any>} line @returns {Record<string, any>} */
function printerForView(line) {
  const { price: _price, ams_price: _ams, extras: _extras, total: _total, items, ...rest } = line;
  return { ...rest, items: items.map((/** @type {Record<string, any>} */ { price: _paid, ...item }) => item) };
}

/** Trash entry without the amount an expense carries at the end of its label. @param {Record<string, any>} entry @returns {Record<string, any>} */
export const trashForView = (entry) => (entry.kind === 'expenses' ? { ...entry, label: entry.label.replace(/ · -?[\d.,]+\s*€$/, '') } : entry);

/** A wish without guest details. decides: an account with areas gets the mark its decision is checked against. @param {Record<string, any>} wish @param {boolean} [decides] */
export const wishForView = (wish, decides = false) => ({ ...Object.fromEntries(WISH_FIELDS.filter((k) => k in wish).map((k) => [k, wish[k]])), title: `Druckwunsch ${wish.id}`,
  ...(decides && { seen_mark: wish.seen_mark }) });
