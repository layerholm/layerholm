// Names of persons inside a sentence: the parts of a name and their replacement (anonymizing a customer, deleting a guest).

/** Legal forms say nothing about the person or company */
const LEGAL_FORMS = new Set(['gmbh', 'gbr', 'ohg', 'ltd', 'inc']);
/**
 * Parts of a name to replace: the whole name and every word of 3 or more letters, longest first (lowercase). Particles, written small
 * in a name with capitals, and legal forms only count within the whole name.
 * @param {unknown} name
 * @returns {string[]}
 */
export function namedParts(name) {
  const whole = String(name || '').trim(), capitals = /\p{Lu}/u.test(whole);
  const words = whole.split(/[\s,.;]+/).filter((w) => w.length >= 3 && !(capitals && /^\p{Ll}+$/u.test(w))).map((w) => w.toLowerCase());
  return [...new Set([whole.toLowerCase(), ...words.filter((w) => !LEGAL_FORMS.has(w))])].filter(Boolean).sort((a, b) => b.length - a.length);
}

/**
 * Finds the name parts as whole words, also with a genitive s ("Kai" in "Kais Halter", not in "Kaiser").
 * @param {string[]} parts from namedParts
 * @returns {RegExp}
 */
const namePattern = (parts) => new RegExp(`(?<!\\p{L})(?:${parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?=s?(?!\\p{L}))`, 'giu');

/**
 * Text in which every occurrence of the name parts (case-insensitive, whole words) is replaced.
 * @param {unknown} text
 * @param {string[]} parts from namedParts
 * @param {string} [by] what stands there instead
 * @returns {string}
 */
export function withoutNames(text, parts, by = '[Kunde]') {
  return parts.length ? String(text ?? '').replace(namePattern(parts), by) : String(text ?? '');
}
