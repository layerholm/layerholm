// Old German words of the backup and the receipt archive (lib/backup/legacy/words.json). Requests from an old browser or script and data of an
// old installation may still carry them; the program works with the new words only.
import fs from 'node:fs';

/** Groups of words: old -> new */
const WORDS = JSON.parse(fs.readFileSync(new URL('./legacy/words.json', import.meta.url), 'utf8'));

/**
 * A word in the new spelling: an old word of the group becomes the new one, everything else comes back unchanged.
 * @param {'modes'|'kinds'|'destinations'|'parts'} group group of words
 * @param {unknown} value word from a request or from stored data
 * @returns {any}
 */
export function wordNew(group, value) {
  const table = /** @type {Record<string, string>} */ (WORDS[group]);
  return typeof value === 'string' && Object.hasOwn(table, value) ? table[value] : value;
}
