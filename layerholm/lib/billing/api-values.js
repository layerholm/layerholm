// Old words of API values of the business modules, as data (layerholm/legacy/aliases-p5.tsv, kind `api-value`), never written in code.
// A client may still send the old word (scripts and other clients, our own browser until names-p5); it becomes the new word. Answers carry only the new words.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { legacyAliases } from '../../shared/legacy-files.js';

const LEGACY_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'legacy');
/** @type {Map<string, string>|null} */
let words = null;

/**
 * The table old word -> new word, read once.
 * @returns {Map<string, string>}
 */
function table() {
  if (!words) {
    const rows = legacyAliases(LEGACY_DIR).filter((a) => a.kind === 'api-value');
    words = new Map(rows.map((a) => [a.old, a.name]));
  }
  return words;
}

/**
 * The new word for a value a client sent; every other value comes back unchanged.
 * @param {unknown} value
 * @returns {any}
 */
export function apiValueIn(value) {
  return typeof value === 'string' && table().has(value) ? table().get(value) : value;
}

