// The kinds of phone notifications (keys of NOTIFY_TYPES in lib/mail/notifications.js) are English. A script, a stored webhook of an older version or an
// older browser may still name a kind by its old word; this reader turns it into the new one. The old words are data (layerholm/legacy/aliases-p5.tsv,
// kind `notify-type`), never written in code. The stored forms are moved by DB step 17 (lib/db/values-json-p5.js).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { legacyAliases } from '../../shared/legacy-files.js';

const LEGACY_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'legacy');
/** @type {Map<string, string>|null} */
let toNew = null;

/** Phrases of a message that point at the buttons under it. Only the own chat has buttons. */
export const BOOK_BY_BUTTON = 'Unten antippen (Rollen wie vorgeschlagen) oder in der App erfassen.';
export const RATE_BY_BUTTON = '(unten oder in der App unter Drucke)';

/** The message text for a place without buttons, such as the Telegram group. @param {string} html @returns {string} */
export const withoutButtonWording = (html) => html.replace(BOOK_BY_BUTTON, 'In der App erfassen.').replace(RATE_BY_BUTTON, '(in der App unter Drucke)');

/**
 * The new word of a kind of notification; every other value comes back unchanged.
 * @param {unknown} value word a client sent
 * @returns {unknown}
 */
export function notifyTypeWord(value) {
  toNew ??= new Map(legacyAliases(LEGACY_DIR).filter((a) => a.kind === 'notify-type').map((a) => [a.old, a.name]));
  return typeof value === 'string' && toNew.has(value) ? toNew.get(value) : value;
}

/**
 * An object keyed by kinds of notification with the old keys moved (the new key wins when both exist).
 * @param {Record<string, any>} object kind → value
 * @returns {Record<string, any>}
 */
export function notifyKeysWord(object) {
  /** @type {Record<string, any>} */
  const out = {};
  for (const [key, value] of Object.entries(object)) {
    const now = /** @type {string} */ (notifyTypeWord(key));
    if (now === key || !Object.hasOwn(object, now)) out[now] = value;
  }
  return out;
}
