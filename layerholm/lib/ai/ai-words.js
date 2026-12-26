// The words of the stored AI result (ai_jobs.result): orders[].mail_type and orders[].items[].category are English.
// Jobs stored before names version 17 carry the old words; the reader accepts both. The old words are data (layerholm/legacy/aliases-p5.tsv,
// kind `json-value`), never written in code. DB step 17 (lib/db/values-json-p5.js) rewrites the stored jobs; this reader covers a job that is
// written by an older version after the step (a restored backup is rewritten as well, this is the second line of defence).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { legacyAliases } from '../../shared/legacy-files.js';

const LEGACY_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'legacy');
/** @type {Map<string, string>|null} */
let toNew = null;

/**
 * The new word for a stored word of mail_type or category; every other value comes back unchanged.
 * @param {unknown} value stored word
 * @returns {unknown}
 */
export function storedWord(value) {
  toNew ??= new Map(legacyAliases(LEGACY_DIR).filter((a) => a.kind === 'json-value').map((a) => [a.old, a.name]));
  return typeof value === 'string' && toNew.has(value) ? toNew.get(value) : value;
}

/**
 * A recognised order with the words of mail_type and category in the English form (a copy; the stored object stays).
 * @param {Record<string, any>} order recognised order as stored
 * @returns {Record<string, any>}
 */
export function orderWithWords(order) {
  const items = Array.isArray(order.items) ? order.items.map((item) => (item && typeof item === 'object' ? { ...item, category: storedWord(item.category) } : item)) : order.items;
  return { ...order, mail_type: storedWord(order.mail_type), items };
}

/** @type {Map<string, string>|null} */
let providerToNew = null;

/**
 * The new word for a stored value of the setting ai_provider (before names version 17 the word for "no AI" was German); every other value comes back unchanged.
 * A stored old word must never fall through to another provider, so every reader of the setting asks here first.
 * @param {unknown} value stored or sent value
 * @returns {unknown}
 */
export function providerWord(value) {
  providerToNew ??= new Map(legacyAliases(LEGACY_DIR).filter((a) => a.kind === 'setting-value').map((a) => [a.old, a.name]));
  return typeof value === 'string' && providerToNew.has(value) ? providerToNew.get(value) : value;
}
