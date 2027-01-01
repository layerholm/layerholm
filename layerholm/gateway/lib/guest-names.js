// Names of the guest interface (guest pages <-> gateway). Inside the gateway every name is English; this module translates at the edge.
// The pages speak the names and the words of the services, with three exceptions (GUEST_NAMES: the names of the sync wire inside, the shorter names on
// the page). Request bodies are also read with the German names and words of before (gateway/legacy/aliases-p2.tsv, kind `field`, through route-aliases.js).
// Entry: setGuestDialect(res), guestBody(body), GUEST_NAMES.
import { legacyMap } from './route-aliases.js';
import { valuesFromWire10 } from './sync-names.js';

/** Header of the guest pages; its value names their dialect. */
export const DIALECT_HEADER = 'x-guest-dialect';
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
/** Answer: inner name -> name on the page. */
const TO_PAGE = new Map(GUEST_NAMES);

/**
 * Rename the keys of a value with a table, at any depth (lists too). Keys of a free map (answers) stay; unknown keys stay. The new object is built with
 * Object.fromEntries, so a key like "__proto__" from a request body stays an ordinary key.
 * @param {any} value
 * @param {Map<string, string>} table
 * @param {number} [depth]
 * @returns {any}
 */
function renameKeys(value, table, depth = 0) {
  if (!value || typeof value !== 'object' || depth > DEPTH_MAX) return value;
  if (Array.isArray(value)) return value.map((x) => renameKeys(x, table, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => {
    const own = table.get(key) ?? key;
    return [own, FREE_MAPS.has(own) && !Array.isArray(inner) ? inner : renameKeys(inner, table, depth + 1)];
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
 * Set how this request is answered: the answer of every sendJson goes through the translator (res.syncAnswer, the same hook as the sync dialect).
 * @param {import('node:http').ServerResponse} res
 * @returns {void}
 */
export function setGuestDialect(res) {
  /** @type {any} */ (res).syncAnswer = (/** @type {any} */ answer) => renameKeys(answer, TO_PAGE);
}
