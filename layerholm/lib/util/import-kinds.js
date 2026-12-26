// Import kinds: spools, costs, printers, prints. The old German keys ('rollen', 'kosten', 'drucker', 'drucke') are still read (data: lib/util/legacy/import-kinds.json):
// an address with ?kind=, an old script, and the setting last_import of a version before NAMES_VERSION 16. Everything the app writes or answers uses the new keys.
import fs from 'node:fs';

/** Import kind old → new */
export const IMPORT_KIND_RENAMES = Object.freeze(JSON.parse(fs.readFileSync(new URL('./legacy/import-kinds.json', import.meta.url), 'utf8')).kinds);

/**
 * New key for an old one; anything else stays.
 * @param {string} kind old or new import kind
 * @returns {string}
 */
export function importKindNew(kind) {
  return Object.hasOwn(IMPORT_KIND_RENAMES, kind) ? /** @type {Record<string, string>} */ (IMPORT_KIND_RENAMES)[kind] : kind;
}
