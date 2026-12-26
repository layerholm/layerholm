// Feature switches (Settings › Functions, setting `ui`, field `features`): the one table old → new key (E1e, 16.12.2026).
// The switches used German keys ('inventur', 'zubehoerlager'); the stored choices move to the English keys when the app starts
// (lib/db/values-json.js, NAMES_VERSION 4), the way back puts the old keys again (lib/db/names-rollback.js, --values-back), and PUT /api/settings
// accepts both until the release after next (featureKeysNew; each use of an old key is counted for 'Mehr › Status › Alte Namen').
// The sync with the gateway never carries these keys: the app translates the switches into its own wire fields ('abholung', 'katalog', 'wuensche', 'bilder'
// of the command features_set, lib/gateway/gateway-features.js), so a gateway of any dialect is unaffected.
// Keys that were English already (qr, nfc, ams, pv, email, notify, import, export, tablet, offline, mcp, creality, raise3d, spoolman, homeassistant,
// hueforge, prometheus) are not listed. The hash routes of the pages (#wishes, #stocktaking …) and the short paths /F/… and /R/… keep their names.
import fs from 'node:fs';
import { legacyUseNote } from './legacy-use.js';

/** Feature key old → new (data: lib/core/legacy/feature-keys.json) */
export const FEATURE_RENAMES = Object.freeze(JSON.parse(fs.readFileSync(new URL('./legacy/feature-keys.json', import.meta.url), 'utf8')).renames);

/** Feature key new → old */
export const FEATURE_OLD = Object.freeze(Object.fromEntries(Object.entries(FEATURE_RENAMES).map(([old, now]) => [now, old])));

/**
 * New key for an old one; anything else stays.
 * @param {string} key old or new key
 * @returns {string}
 */
export function featureKeyNew(key) {
  return Object.hasOwn(FEATURE_RENAMES, key) ? /** @type {Record<string, string>} */ (FEATURE_RENAMES)[key] : key;
}

/**
 * Old key for a new one; anything else stays.
 * @param {string} key old or new key
 * @returns {string}
 */
export function featureKeyOld(key) {
  return Object.hasOwn(FEATURE_OLD, key) ? /** @type {Record<string, string>} */ (FEATURE_OLD)[key] : key;
}

/**
 * The feature choices with the keys mapped (values stay). When a key and its mapped form are both there, one of them wins: with `back` false (the way
 * forward) the entry that already has the new key, with `back` true (the way back) the entry of the running version, i.e. the one that moves.
 * @param {Record<string, unknown>} features stored choices
 * @param {(key: string) => string} map featureKeyNew or featureKeyOld
 * @param {boolean} [back] the way back to the old keys
 * @returns {Record<string, unknown>}
 */
export function featuresMapped(features, map, back = false) {
  const entries = Object.entries(features);
  const own = entries.filter(([key]) => map(key) === key);
  const moved = entries.filter(([key]) => map(key) !== key).map(([key, value]) => [map(key), value]);
  return Object.fromEntries(back ? [...own, ...moved] : [...moved, ...own]);
}

/**
 * Feature choices from a request (PUT settings): old keys (until the release after next) become the new ones, each use is counted for
 * 'Mehr › Status › Alte Namen'. When an old and a new key are both sent, the new one wins.
 * @param {Record<string, unknown>} features choices as sent
 * @returns {Record<string, unknown>} choices under the new keys
 */
export function featureKeysNew(features) {
  for (const key of Object.keys(features).filter((k) => Object.hasOwn(FEATURE_RENAMES, k))) {
    legacyUseNote('api_path', `Einstellung ui.features.${key}`, `ui.features.${featureKeyNew(key)}`);
  }
  return featuresMapped(features, featureKeyNew);
}

/** A feature key: lower case letters, digits and underscores (raise3d has a digit) */
export const FEATURE_KEY_RE = /^[a-z][a-z0-9_]{1,23}$/;
