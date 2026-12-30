// What the role `Nur ansehen` (and with it every API read key, lib/core/interface.js) sees of projects, prints and
// print wishes. Before, already without customer, prices, calculation and invoice; since the owner's decision of 30.11.
// (audit run 6, A1-04/K6-10) also without personal names (the field for whom), notes and everything guests write (title, messages, link, purpose).
// One place for all paths (table routes, project list, print list, wish list).

/** Project and print fields that `Nur ansehen` does not get */
const HIDDEN = /^(customer_id|price_agreed|paid|margin|invoice_|quote_|public_token|price_suggestion|sale_|person$|notes$)/;
/** Fields of a print wish that `Nur ansehen` gets (title, state, material, color, quantity, no guest details) */
const WISH_FIELDS = ['id', 'title', 'status', 'status_label', 'material', 'color', 'color_hex', 'qty', 'created_at', 'updated_at', 'model',
  'state', 'project_id', 'planned_id', 'model_id', 'file_state'];

/** Does the user have read access only (role `Nur ansehen` or API read key)? @param {{ role?: string }|null|undefined} me @returns {boolean} */
export const onlyView = (me) => !!me && me.role === 'view';

/** Project or print without customer, sales, calculation and personal details. @param {Record<string, any>} line @returns {Record<string, any>} */
export const lineForView = (line) => Object.fromEntries(Object.entries(line).filter(([k]) => !HIDDEN.test(k)));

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
  if (ACCOUNT_KEYS.has(key)) return '';
  return SIGNED_KEYS.has(key) && typeof value === 'object' ? { ...value, by: '' } : value;
}

/**
 * Amounts of purchases and expenses that `Nur ansehen` does not get, by the first part of the API path (owner's decision of 24.12.).
 * Material and print costs stay visible, and so does the price stored at a spool, hotend or plate.
 */
const PURCHASE_AMOUNTS = new Map([
  ['purchases', new Set(['total', 'shipping', 'price', 'list_price'])],
  ['incoming', new Set(['total', 'shipping', 'price'])],
  ['expenses', new Set(['price'])],
  ['accessories', new Set(['price', 'price_total', 'unit_price', 'stock_value'])],
  ['costs', new Set(['amount', 'price', 'list_price'])],
  ['review', new Set(['eur'])],
  ['stats', new Set(['total', 'amount', 'spent'])],
  ['printers', new Set(['price'])],
  ['repairs', new Set(['price', 'cost'])],
  ['maintenance', new Set(['cost'])],
]);

/** Fields that keep a part, by path and key: the price of a small part stays, what was paid for a purchase goes. @type {Record<string, Record<string, (value: any) => any>>} */
const PARTLY = {
  parts: { bought: (list) => list.map((/** @type {Record<string, any>} */ { price: _paid, ...line }) => line) },
  repairs: { user: () => '', note: (text) => (typeof text === 'string' ? text.replace(/ \(-?[\d.,]+\s*€\)(?=, (?:unterwegs|im Zulauf)$)/, '') : text) },
  review: { maint: ({ cost: _paid, ...rest }) => rest },
};

/** JSON.stringify replacer for an answer to `Nur ansehen` on this path. @param {string} url request path @returns {typeof hideForView} */
export function replacerForView(url) {
  const place = url.split(/[/?]/)[2], amounts = PURCHASE_AMOUNTS.get(place);
  const partly = Object.hasOwn(PARTLY, place) ? PARTLY[place] : {};
  return (key, value) => (amounts?.has(key) ? undefined : Object.hasOwn(partly, key) && value ? partly[key](value) : hideForView(key, value));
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

/**
 * Print wish with number, state, material, color, quantity only (without guest name, messages, note, link, purpose, photo). The title is free text
 * of the guest, so it becomes "Druckwunsch <number>" (owner decision 26.12.); names of projects made from a wish stay.
 * @param {Record<string, any>} wish
 * @returns {Record<string, any>}
 */
export const wishForView = (wish) => ({ ...Object.fromEntries(WISH_FIELDS.filter((k) => k in wish).map((k) => [k, wish[k]])), title: `Druckwunsch ${wish.id}` });
