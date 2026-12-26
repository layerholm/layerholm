// Stored JSON texts whose keys changed with namen2 (app: setting pforte_katalog; gateway: settings catalog and offer, column wishes.proposal).
// App and gateway move the same keys, so the code is one file (shared/ is the source, gateway/lib/ the identical copy, see shared/sync-check.mjs).
// The German names are the stored form of the previous version; the free keys inside `points` (material names) and every value stay.

/** Keys of the stored JSON texts: old → new. The catalog has three levels, the offer and the suggestion of a wish one. */
export const JSON_KEYS = Object.freeze({
  catalog: Object.freeze({ fragen: 'questions' }),
  question: Object.freeze({ antworten: 'answers' }),
  answer: Object.freeze({ punkte: 'points', ausschluss: 'exclusions', rueckfrage: 'follow_up', kurz: 'short' }),
  offer: Object.freeze({ materialien: 'materials' }),
  suggestion: Object.freeze({ rueckfrage: 'follow_up', vorschlag: 'suggestion', alternativen: 'alternatives', begruendung: 'justification' }),
});

/**
 * One object with its keys moved. The keys keep their place; a key under both names keeps the value of the target key. Anything that is no object
 * comes back as it is.
 * @param {unknown} object
 * @param {Record<string, string>} names old → new
 * @param {boolean} forward true: old → new; false: back
 * @returns {unknown} the same value when nothing moves
 */
export function keysMoved(object, names, forward) {
  if (!object || typeof object !== 'object' || Array.isArray(object)) return object;
  const table = new Map(Object.entries(names).map(([old, now]) => (forward ? [old, now] : [now, old])));
  const doc = /** @type {Record<string, unknown>} */ (object);
  if (!Object.keys(doc).some((key) => table.has(key))) return object;
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [key, value] of Object.entries(doc)) {
    const target = table.get(key);
    if (target === undefined) out[key] = value;
    else if (!Object.hasOwn(doc, target)) out[target] = value;
  }
  return out;
}

/**
 * The advice catalog with the keys of its three levels moved.
 * @param {unknown} catalog
 * @param {boolean} forward true: German → English; false: back
 * @returns {unknown}
 */
export function catalogMoved(catalog, forward) {
  const top = /** @type {any} */ (keysMoved(catalog, JSON_KEYS.catalog, forward));
  const list = forward ? 'questions' : 'fragen', inner = forward ? 'answers' : 'antworten';
  if (!top || typeof top !== 'object' || !Array.isArray(top[list])) return top;
  top[list] = top[list].map((/** @type {unknown} */ q) => {
    const question = /** @type {any} */ (keysMoved(q, JSON_KEYS.question, forward));
    if (question && typeof question === 'object' && Array.isArray(question[inner])) {
      question[inner] = question[inner].map((/** @type {unknown} */ a) => keysMoved(a, JSON_KEYS.answer, forward));
    }
    return question;
  });
  return top;
}

/**
 * JSON text moved by a function; null when the text is no JSON or nothing changes.
 * @param {unknown} text
 * @param {(doc: unknown) => unknown} move
 * @returns {string|null} the new text
 */
export function jsonTextMoved(text, move) {
  if (typeof text !== 'string') return null;
  let doc;
  try { doc = JSON.parse(text); } catch { return null; /* no JSON: left alone */ }
  const now = JSON.stringify(move(doc));
  return now === JSON.stringify(doc) ? null : now;
}
