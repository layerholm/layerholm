// Old (German) names of the gateway link as data: they are read from the alias table in layerholm/legacy/, never written in code.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { legacyAliases } from '../../shared/legacy-files.js';
import { PROTOCOL_LATEST } from '../../shared/protocol.js';

/** Sign-in page of the gateway for guests. */
export const GUEST_PAGE = '/guest';

const LEGACY_DIR = fileURLToPath(new URL('../../legacy/', import.meta.url));
/** @type {ReturnType<typeof legacyAliases>|null} */
let table = null;

/**
 * Old names that still stand for a current name (the alias table of the app, kinds as in legacy-files.js).
 * @param {string} kind e.g. "file" or "field"
 * @param {string} name current name
 * @returns {string[]}
 */
export function oldNamesOf(kind, name) {
  table ??= legacyAliases(LEGACY_DIR);
  return table.filter((a) => a.kind === kind && a.name === name).map((a) => a.old);
}

/** @type {string|null} */
let olderPage = null;

/**
 * Sign-in page to put into new links, by the state the gateway reported: only one that has answered in the newest protocol knows GUEST_PAGE for sure.
 * Older ones (the app still speaks their protocol) and a gateway not heard of yet get the old address, which every gateway serves.
 * @param {{ protocol?: number, lastSync?: number|null }|null|undefined} state status of the connection
 * @returns {string}
 */
export function guestPageOf(state) {
  if (state && state.lastSync != null && state.protocol === PROTOCOL_LATEST) return GUEST_PAGE;
  olderPage ??= String(JSON.parse(fs.readFileSync(new URL('./legacy/guest-page.json', import.meta.url), 'utf8')).before_protocol_11);
  return olderPage;
}

/** @type {Record<string, Record<string, string>>|null} */
let stored = null;

/**
 * Old-to-new key table of one stored form (layerholm/legacy/stored-keys-p2.json): "reportKeys", "deletionCounters", "capsule", "sentText".
 * @param {string} section name of the table
 * @returns {Record<string, string>}
 */
export function storedKeys(section) {
  stored ??= JSON.parse(fs.readFileSync(path.join(LEGACY_DIR, 'stored-keys-p2.json'), 'utf8'));
  return stored?.[section] ?? {};
}
