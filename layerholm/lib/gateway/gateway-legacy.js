// Old (German) names of the gateway link as data: they are read from the alias table in layerholm/legacy/, never written in code.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { legacyNamesOf } from '../library/library-legacy.js';

/** Sign-in page of the gateway for guests. */
export const GUEST_PAGE = '/guest';

const LEGACY_DIR = fileURLToPath(new URL('../../legacy/', import.meta.url));
/** Old names that still stand for a current name, alias kinds as in legacy-files.js (e.g. "file", "field"). */
export const oldNamesOf = legacyNamesOf;

/** @type {Record<string, Record<string, string>>|null} */
let stored = null;

/**
 * Old-to-new key table of one stored form (layerholm/legacy/stored-keys-p2.json): "reportKeys".
 * @param {string} section name of the table
 * @returns {Record<string, string>}
 */
export function storedKeys(section) {
  stored ??= JSON.parse(fs.readFileSync(path.join(LEGACY_DIR, 'stored-keys-p2.json'), 'utf8'));
  return stored?.[section] ?? {};
}
