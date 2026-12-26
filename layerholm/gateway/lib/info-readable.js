// Shared engine of the guest information (Art. 15): makes the raw data of the gateway readable (times as ISO text plus a readable text,
// understandable keys, words for values) and prints it as text. The format (key names, words, suffix) comes from the caller:
// lib/info-guest.js (English keys) and legacy/info-guest-de.js (German keys for old pages).

export const MS_PER_SEC = 1000;

/**
 * @typedef {{ timeKeys: Set<string>, rename: Record<string, string>, yesNo: Set<string>, values: Record<string, Record<string, string>>,
 *   suffix: string, only: { name: string, key: string } }} ReadableFormat
 * timeKeys: keys whose number is Unix seconds; rename: technical key to understandable key; yesNo: fields that are 0 or 1;
 * values: words by renamed key; suffix: ending of the key next to a time that carries its readable text;
 * only: the values of the field `name` get a word only below the key `key`.
 */
/**
 * @typedef {{ suffix: string, none: string, yes: string, no: string, caption: (k: string, parent?: string) => string }} TextFormat
 * suffix: ending of the readable-time keys (they are not printed alone); none/yes/no: words for empty list, true, false; caption: label of a key.
 */

/**
 * Unix seconds as German text in the time zone of the workshop, e.g. "10.12.2026, 10:00 Uhr".
 * @param {number} sec
 * @param {string} zone
 * @returns {string}
 */
export function readable(sec, zone) {
  try {
    return `${new Intl.DateTimeFormat('de-DE', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(sec * MS_PER_SEC))} Uhr`;
  } catch { return new Date(sec * MS_PER_SEC).toISOString(); } // unknown time zone: UTC time
}

/**
 * Make the data of the gateway readable: times as ISO text (with the readable text next to it), technical keys and values in understandable words.
 * @param {ReadableFormat} fmt
 * @param {any} value
 * @param {string} zone
 * @param {string} [key] key under which the value stands
 * @returns {any}
 */
export function makeReadableBy(fmt, value, zone, key = '') {
  if (Array.isArray(value)) return value.map((w) => makeReadableBy(fmt, w, zone, key));
  if (value && typeof value === 'object') {
    /** @type {Record<string, any>} */
    const out = {};
    for (const [k, v] of Object.entries(value)) fieldReadable(fmt, out, k, v, zone, key);
    return out;
  }
  return value;
}

/**
 * Put one field into the readable result: times also as a date, values with a word, the rest recursively.
 * @param {ReadableFormat} fmt
 * @param {Record<string, any>} out result
 * @param {string} k key
 * @param {any} v value
 * @param {string} zone
 * @param {string} key key of the surrounding object
 * @returns {void}
 */
function fieldReadable(fmt, out, k, v, zone, key) {
  const name = fmt.rename[k] || k;
  if (fmt.timeKeys.has(k) && typeof v === 'number' && Number.isFinite(v) && v > 0) {
    out[name] = new Date(v * MS_PER_SEC).toISOString();
    out[`${name}${fmt.suffix}`] = readable(v, zone);
  } else if (fmt.yesNo.has(k) && (v === 0 || v === 1)) out[name] = v === 1;
  else if (typeof v === 'string' && fmt.values[name]?.[v] && (name !== fmt.only.name || key === fmt.only.key)) out[name] = fmt.values[name][v];
  else out[name] = makeReadableBy(fmt, v, zone, k);
}

/**
 * The text of a plain value (true, false, empty or the value itself).
 * @param {TextFormat} fmt
 * @param {any} v
 * @returns {any}
 */
function plainText(fmt, v) {
  if (v === true) return fmt.yes;
  if (v === false) return fmt.no;
  return v === null || v === '' ? '–' : v;
}

/**
 * The lines of a list: one numbered block per object, one dash line per plain entry.
 * @param {TextFormat} fmt
 * @param {string} key key of the list
 * @param {any[]} list
 * @param {string} indent
 * @param {string} parent key of the surrounding object
 * @returns {string[]}
 */
function listLines(fmt, key, list, indent, parent) {
  const name = fmt.caption(key, parent);
  if (!list.length) return [`${indent}${name}: ${fmt.none}`];
  return [`${indent}${name}:`, ...list.flatMap((/** @type {any} */ e, /** @type {number} */ i) => (e && typeof e === 'object'
    ? [`${indent}  ${i + 1}.`, ...Object.entries(e).flatMap(([a, b]) => textLines(fmt, a, b, `${indent}    `, e, key))] : [`${indent}  - ${e}`]))];
}

/**
 * The lines "key: value" for the text format.
 * @param {TextFormat} fmt
 * @param {string} k
 * @param {any} v
 * @param {string} indent
 * @param {Record<string, any>} [siblings] the other fields of the entry (for the readable time)
 * @param {string} [parent] key of the surrounding object
 * @returns {string[]}
 */
export function textLines(fmt, k, v, indent, siblings = {}, parent = '') {
  const name = fmt.caption(k, parent);
  if (k.endsWith(fmt.suffix)) return [];
  if (typeof siblings[`${k}${fmt.suffix}`] === 'string') return [`${indent}${name}: ${siblings[`${k}${fmt.suffix}`]}`];
  if (Array.isArray(v)) return listLines(fmt, k, v, indent, parent);
  if (v && typeof v === 'object') return [`${indent}${name}:`, ...Object.entries(v).flatMap(([a, b]) => textLines(fmt, a, b, `${indent}  `, v, k))];
  return [`${indent}${name}: ${plainText(fmt, v)}`];
}
