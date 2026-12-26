// Small helpers for answers to the scale (level 2): shorten names, measure size, check colors.

/** largest answer to the scale in bytes (the scale reads at most 1 KB; some room for the header) */
export const ANSWER_MAX_BYTE = 1000;
/** longest name the scale displays */
export const NAME_MAX = 32;

/** longest roll name in the scale's selection (characters) */
export const SPOOL_NAME_MAX = 36;

/**
 * Shorten text to at most n characters ("…" at the end); umlauts and emoji count as one character.
 * @param {unknown} text
 * @param {number} [n]
 * @returns {string}
 */
export function short(text, n = NAME_MAX) {
  const chars = [...String(text ?? '')];
  return chars.length > n ? `${chars.slice(0, n - 1).join('')}…` : chars.join('');
}
/** Size as JSON in bytes. @param {unknown} value @returns {number} */
export const bytes = (value) => Buffer.byteLength(JSON.stringify(value));
/** Color only as #rrggbb, otherwise null. @param {unknown} hex @returns {string|null} */
export const color = (hex) => (/^#[0-9a-f]{6}$/i.test(String(hex || '')) ? String(hex) : null);

/**
 * Roll name for the selection at the scale: "material color · manufacturer", at most SPOOL_NAME_MAX characters.
 * The important part comes first, a long manufacturer name is cut off first.
 * @param {{ manufacturer?: string|null, material?: string|null, color?: string|null }} spool
 * @returns {string}
 */
export function spoolListName(spool) {
  const what = [spool.material, spool.color].filter(Boolean).join(' ');
  return short(spool.manufacturer ? `${what} · ${spool.manufacturer}` : what, SPOOL_NAME_MAX);
}
