// The preview of a shop import: uploaded tables stay in memory (never on disk), and the browser gets the orders without buyer data.
import crypto from 'node:crypto';
import { readOrders, mergeEtsy, findHeader, headerKey } from './shop-read.js';
import { OWN_FIELDS, OWN_REQUIRED, SHOP_FORMATS } from './shop-formats.js';

/** How long an uploaded file waits for "Anlegen" */
const KEEP_MS = 3600000;
/** most previews at the same time */
const KEEP_MOST = 3;
/** shown length of a column name; characters of the fingerprint of a header */
const HEADER_SHOWN = 80, SIGNATURE_CHARS = 16;

/**
 * @typedef {object} ShopFile
 * @property {string[][]} rows
 * @property {Record<string, unknown>|null} mapping columns chosen for "Andere Datei"
 */
/**
 * @typedef {object} ShopDraft
 * @property {ShopFile[]} files one, or both Etsy files
 * @property {string} decimal ',' '.' or ''
 * @property {string} currency chosen by the person, '' = what the file says
 * @property {string} channel name of the channel for "Andere Datei"
 * @property {string} [shop] name of the shop, undefined = as last time
 * @property {number} at
 */

/** Previews waiting for the click */
export function createDrafts() {
  /** @type {Map<string, ShopDraft>} */
  const drafts = new Map();
  /** Drop old previews and make room. */
  const tidy = () => {
    for (const [token, d] of drafts) if (Date.now() - d.at > KEEP_MS) drafts.delete(token);
    while (drafts.size >= KEEP_MOST) drafts.delete(/** @type {string} */ (drafts.keys().next().value));
  };
  return {
    /** @param {ShopDraft} draft @returns {string} token */
    add(draft) {
      tidy();
      const token = crypto.randomUUID();
      drafts.set(token, draft);
      return token;
    },
    /** @param {unknown} token @returns {ShopDraft|undefined} */
    get: (token) => {
      const d = drafts.get(String(token || ''));
      return d && Date.now() - d.at <= KEEP_MS ? d : undefined;
    },
    /** @param {unknown} token */
    drop: (token) => { drafts.delete(String(token || '')); },
  };
}

/** Key under which the app remembers the columns of a file of this kind. @param {string[]} header @returns {string} */
export const headerSignature = (header) => crypto.createHash('sha256').update(header.map(headerKey).join('\n')).digest('hex').slice(0, SIGNATURE_CHARS);

/** The question for the columns of an unknown file. @param {ShopFile} file @param {Record<string, any>} remembered */
export function columnQuestion(file, remembered) {
  const header = file.rows[findHeader(file.rows).at];
  const names = header.map(headerKey);
  const guess = Object.fromEntries(Object.entries(OWN_FIELDS).map(([field, label]) => [field, names.indexOf(headerKey(label))])
    .filter(([, i]) => Number(i) >= 0));
  return { header: header.map((h) => String(h).slice(0, HEADER_SHOWN)), fields: OWN_FIELDS, required: OWN_REQUIRED,
    mapping: remembered[headerSignature(header)]?.mapping || guess, channel: remembered[headerSignature(header)]?.channel || '' };
}

/**
 * The orders of all files of a draft.
 * @param {ShopDraft} draft
 * @returns {ReturnType<typeof readOrders>} null: columns of the only file have to be assigned first
 */
export function draftOrders(draft) {
  const read = draft.files.map((f) => readOrders(f.rows, { decimal: draft.decimal, mapping: f.mapping }));
  if (read.length === 1 || !read[0] || !read[1]) return read[0];
  const items = read.find((r) => r?.format === 'etsy-items'), orders = read.find((r) => r?.format === 'etsy-orders');
  if (!items || !orders) throw new Error('Zwei Dateien zusammen gehen nur bei Etsy („Order Items“ und „Orders“).');
  return { ...items, orders: mergeEtsy(items.orders, orders.orders), unclear: items.unclear || orders.unclear, skipped: items.skipped + orders.skipped,
    currencies: [...new Set([...items.currencies, ...orders.currencies])] };
}

/** Name of the format for the preview. @param {string} id @returns {string} */
export const formatLabel = (id) => SHOP_FORMATS.find((f) => f.id === id)?.label || 'Andere Datei';
