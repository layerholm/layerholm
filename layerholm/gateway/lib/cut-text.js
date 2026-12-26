// Shorten a text a person typed or a program sent without breaking a character in two. String.slice counts UTF-16 units: it can keep half of an emoji,
// which then shows as "�" on an invoice, in an XML file or in a message. shared/ is the source, gateway/lib/ an identical copy (sync-check.mjs).

/** Characters as a reader sees them: a surrogate pair, a letter with its accent, a joined emoji */
const CHARACTERS = new Intl.Segmenter();

/**
 * The text cut to at most `max` UTF-16 units, in front of the character that would be split.
 * @param {unknown} text text to shorten
 * @param {number} max most UTF-16 units to keep
 * @param {number} [from=0] first unit; a character that begins before it stays whole
 * @returns {string}
 */
export function cutText(text, max, from = 0) {
  const full = String(text);
  const start = from > 0 && from < full.length ? /** @type {Intl.SegmentData} */ (CHARACTERS.segment(full).containing(from)).index : from;
  const end = start + max;
  return full.slice(start, end < full.length ? /** @type {Intl.SegmentData} */ (CHARACTERS.segment(full).containing(Math.max(0, end))).index : full.length);
}
