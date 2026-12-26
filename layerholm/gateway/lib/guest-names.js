// Names of the guest interface (guest pages <-> gateway). Inside the gateway every name is English; this module translates at the edge.
// Pages of this version send the header X-Guest-Dialect: en2 and speak the names and the words of the services, with three exceptions (GUEST_NAMES: the names
// of the sync wire inside, the shorter names on the page). A page of release v2026.12.17 that is still open sends `en`: it gets the same English names with the words of
// values from before (OLD_VALUES), so nothing breaks in an open tab. A page that was loaded even earlier has no header and keeps the German names (and the German words
// of a few values). The table of the old words is data (gateway/legacy/aliases-p2.tsv, kinds `field` and `guest-value`), read through route-aliases.js.
// Entry: setGuestDialect(req, res), guestBody(body), GUEST_NAMES.
import { legacyMap, legacyRows } from './route-aliases.js';
import { valuesFromWire10 } from './sync-names.js';

/** Header of the new guest pages; every other request is a page of the time before (German names). */
export const DIALECT_HEADER = 'x-guest-dialect';
/** Value of the header for the English names with the words of values from before the update (pages of release v2026.12.17 send it). */
export const DIALECT_EN = 'en';
/** Value of the header for the English names and the English words of values (the pages of this version send it). */
export const DIALECT_EN2 = 'en2';
/** Deepest nesting the translators follow (the answers are flat; a deeper value is left as it is). */
const DEPTH_MAX = 8;
/** Keys whose value is a map with free keys (question id -> answer id): the keys inside are data and stay as they are. */
const FREE_MAPS = new Set(['answers']);

/**
 * Inner name -> name on the guest page, for the fields that carry another name on the page than inside (the inner name is the name of the sync wire).
 * @type {ReadonlyArray<readonly [string, string]>}
 */
export const GUEST_NAMES = [['sender', 'by'], ['follow_up', 'query'], ['justification', 'rationale']];
/** Request: name of the page (new or old) -> inner name. */
const TO_INNER = new Map([...legacyMap('field'), ...GUEST_NAMES.map(([inner, page]) => /** @type {[string, string]} */ ([page, inner]))]);
/** Answer for a new page: inner name -> name on the page. */
const TO_PAGE = new Map(GUEST_NAMES);
/** Answer for an old page: inner name -> German name. */
const TO_OLD = new Map([...legacyMap('field')].map(([old, inner]) => /** @type {[string, string]} */ ([inner, old])));
/** Words of values an old page knows: inner key -> inner word -> German word. */
const OLD_VALUES = legacyRows('guest-value').reduce((table, r) => {
  const [key, old] = r.old.split(':');
  table[key] = { ...table[key], [r.name]: old };
  return table;
}, /** @type {Record<string, Record<string, string>>} */ ({}));

/**
 * Rename the keys of a value with a table, at any depth (lists too). Keys of a free map (answers) stay; unknown keys stay. With `words`, a text value under a key
 * of that table is replaced by its old word. The new object is built with Object.fromEntries, so a key like "__proto__" from a request body stays an ordinary key.
 * @param {any} value
 * @param {Map<string, string>} table
 * @param {Record<string, Record<string, string>>|null} [words]
 * @param {number} [depth]
 * @returns {any}
 */
function renameKeys(value, table, words = null, depth = 0) {
  if (!value || typeof value !== 'object' || depth > DEPTH_MAX) return value;
  if (Array.isArray(value)) return value.map((x) => renameKeys(x, table, words, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => {
    const own = table.get(key) ?? key;
    if (typeof inner === 'string' && words?.[key]?.[inner]) return [own, words[key][inner]];
    return [own, FREE_MAPS.has(own) && !Array.isArray(inner) ? inner : renameKeys(inner, table, words, depth + 1)];
  }));
}

/**
 * Body of a request with the inner names; the names of the new pages and of a page from before the update are both translated. The old words of the
 * purpose and of the answers to the catalog (ids of questions and answers) become the inner words; the words of a new page stay.
 * @param {any} body
 * @returns {any}
 */
export function guestBody(body) {
  return valuesFromWire10(renameKeys(body, TO_INNER));
}

/**
 * The dialect a request speaks: 'en2' (English names and words), 'en' (English names, the words of before the update) or '' (a page of the time before).
 * @param {import('node:http').IncomingMessage} req
 * @returns {'' | 'en' | 'en2'}
 */
export function dialectOf(req) {
  const header = String(req.headers[DIALECT_HEADER] || '').trim().toLowerCase();
  return header === DIALECT_EN2 ? DIALECT_EN2 : header === DIALECT_EN ? DIALECT_EN : '';
}

/**
 * Used only by tests.
 * Does the request come from a guest page with English field names (dialect en or en2)?
 * @param {import('node:http').IncomingMessage} req
 * @returns {boolean}
 */
export function isNewDialect(req) {
  return dialectOf(req) !== '';
}

/**
 * Set how this request is answered: the answer of every sendJson goes through the translator of the dialect (res.syncAnswer, the same hook as the sync dialect).
 * New pages get the English names, a page from before the update gets the German names (and words) it was written for.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @returns {boolean} true for the new dialect
 */
export function setGuestDialect(req, res) {
  const dialect = dialectOf(req);
  const answerFor = {
    en2: (/** @type {any} */ answer) => renameKeys(answer, TO_PAGE),
    en: (/** @type {any} */ answer) => renameKeys(answer, TO_PAGE, OLD_VALUES),
    '': (/** @type {any} */ answer) => renameKeys(answer, TO_OLD, OLD_VALUES),
  }[dialect || ''];
  /** @type {any} */ (res).syncAnswer = answerFor;
  return dialect !== '';
}

/**
 * Keep the format of this answer: a route that sends the guest information builds its keys itself (English for a new page, German from
 * gateway/legacy/info-guest-de.js for an old one), so only the error key follows the dialect.
 * @param {import('node:http').ServerResponse} res
 * @param {boolean} isNew new dialect of the request
 * @returns {void}
 */
export function keepFormat(res, isNew) {
  const errorKey = new Map([['error', TO_OLD.get('error') ?? 'error']]);
  /** @type {any} */ (res).syncAnswer = isNew ? (/** @type {any} */ answer) => answer : (/** @type {any} */ answer) => renameKeys(answer, errorKey, null, DEPTH_MAX);
}
