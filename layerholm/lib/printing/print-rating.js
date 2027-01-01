// Stars for prints: clean up input and filters (minimum stars, words from material and colour) for the print list.

export const MAX_RATING = 5;
const MARKS = ['test', 'aborted'];
/** Mark of a print that stays out of every rate: 'test' or 'aborted', anything else means none. @param {unknown} value @returns {string|null} */
export const cleanMark = (value) => MARKS.find((mark) => mark === value) ?? null;
const MAX_WORDS = 4;

/**
  * Stars of a print: whole number 1 to 5, anything else (empty, 0, text) means not rated.
 * @param {unknown} value input
 * @returns {number|null} stars or null
 */
export function cleanRating(value) {
  const n = Math.round(Number(value));
  return n >= 1 && n <= MAX_RATING ? n : null;
}

/**
  * WHERE parts for the star filter and the material filter of the print list.
 * @param {number|string} [stars] at least this many stars (empty = all)
  * @param {string} [words] words that must appear in material or colour of a booked spool (all, case-insensitive)
  * @returns {{ where: string[], args: (number|string)[] }} conditions (with p.) and values
 */
export function ratingFilter(stars = 0, words = '') {
  /** @type {string[]} */ const where = [];
  /** @type {(number|string)[]} */ const args = [];
  const min = cleanRating(stars);
  if (min) { where.push('p.rating >= ?'); args.push(min); }
  for (const word of String(words || '').split(/\s+/).filter(Boolean).slice(0, MAX_WORDS)) {
    where.push(`EXISTS (SELECT 1 FROM print_items pi JOIN spools s ON s.id = pi.spool_id
      WHERE pi.print_id = p.id AND (COALESCE(s.material, '') || ' ' || COALESCE(s.color, '')) LIKE ? ESCAPE '\\')`);
    args.push(`%${word.replace(/[\\%_]/g, '\\$&')}%`);
  }
  return { where, args };
}
