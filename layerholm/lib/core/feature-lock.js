// Lock switched-off features on the server too: area of the API (first path part after /api/) → feature key.
// If none of the named features is on, the area answers with 404, as if it did not exist (docs/architecture.md §5.6).
// Rule for checks in the modules (decision 01.12.): if a whole area (first path part) belongs to the switched-off feature
// → 404 as here; if only a single action in an otherwise visible area is off (e.g. printer/control, komfort/bericht) → 403 with
// the hint `… ist unter Einstellungen › Funktionen ausgeschaltet`.
// Checked in the API chain (server.js lockSwitchedOff, before workbench and handleApi) AFTER the rights check: whoever is
// not allowed at all keeps getting 403.
// Areas that need ANOTHER switched-on feature are listed with all necessary keys (OR) or not at all
// (list with reasoning in docs/architecture.md §5.6).
import { FEATURES, isOn } from './features.js';

/**
 * Rule for an area: on if at least one of the keys is on; exempt = subpaths that are never locked.
 * @typedef {object} LockRule
 * @property {string[]} keys Feature keys from lib/core/features.js (OR)
 * @property {(parts: string[], method: string, settings: Record<string, any>) => boolean} [exempt] Exception for single subpaths
 */

/** Socket assignment (power/config, scan, cloud, 'ha-steckdosen') also needs dryers, emergency off and smoke detectors. */
export const OUTLETS_USER = ['power_meter', 'dryer', 'emergency_stop', 'smoke_alarm'];

/** Features that read Home Assistant without needing an outlet. */
const HA_READERS = ['humidity', 'homeassistant', 'printer_sensors'];

/** @type {Record<string, LockRule>} area → rule */
const LOCK_PER_AREA = {
  // Preview image stays visible for print wishes with a model (public/print-wishes.js), even if the library is off
  library: { keys: ['library'], exempt: (parts, method, st) => method === 'GET' && parts[2] === 'thumb' && isOn(st, 'wishes') },
  customers: { keys: ['customers'] },
  'shop-orders': { keys: ['shop_orders'] },
  nfc: { keys: ['nfc'] },
  scale: { keys: ['scale'] },
  // Interpret and create chip content: belongs to the NFC stickers and the ESP32 reader (device key of the scale), s12d2-5
  spooltag: { keys: ['nfc', 'scale'] },
  humidity: { keys: ['humidity'] },
  'partial-spools': { keys: ['merge_partial'] },
  calib: { keys: ['calibration'] },
  // Spare parts (maintenance) show and book small parts even when small parts are switched off
  parts: { keys: ['small_parts', 'spare_parts'] },
  planned: { keys: ['queue'] },
  accessories: { keys: ['accessories'] },
  products: { keys: ['product_stock'] },
  slips: { keys: ['job_slip'] },
  // only the respective page queries these areas (public/stocktaking.js, analysis.js, year-review.js, maintenance.js)
  stocktaking: { keys: ['stocktake'] },
  insights: { keys: ['evaluation'] },
  review: { keys: ['year_review'] },
  monthreview: { keys: ['month_review'] },
  badges: { keys: ['badges'] },
  maintenance: { keys: ['maintenance'] },
  diagnosis: { keys: ['diagnostics'] },
  // only the file list for tidying up (storage/files); storage state and the tidy-up-now action are always reachable
  storage: { keys: ['data_cleanup'], exempt: (parts) => parts[1] !== 'files' },
  // only the evaluation belongs solely to `power_meter`; the socket assignment needs further features
  // the form with the access to Home Assistant saves here too: whoever only reads values from it must be able to enter the access
  power: { keys: OUTLETS_USER, exempt: (parts, _method, st) => parts[1] === 'config' && HA_READERS.some((key) => isOn(st, key)) },
  // For friends and acquaintances (lib/guests/friends.js)
  'what-costs': { keys: ['what_costs'] },
  overhead_contributions: { keys: ['expense_share'] },
  // Guest accounts of the gateway (lib/gateway/gateway-guests.js). Stored guests stay listed and deletable without the gateway (GDPR)
  gateway: { keys: ['guest_gateway'], exempt: (parts, method) => parts[1] === 'guests' && parts.length === (method === 'DELETE' ? 3 : 2)
    && (method === 'GET' || method === 'DELETE') },
  glance: { keys: ['overview'] },
  waiting: { keys: ['waiting_list'] },
  reprints: { keys: ['reprint_missing'] },
  pickup: { keys: ['pickup_reminder'] },
  'license-hints': { keys: ['license_hint'] },
};
/** Subpaths of power that hang solely on the feature `power_meter`. */
const ONLY_POWER = new Set(['stats']);

for (const [area, rule] of Object.entries(LOCK_PER_AREA)) {
  for (const key of rule.keys) {
    if (!FEATURES.some((f) => f.key === key)) throw new Error(`funktions-sperre: Bereich ${area} nennt unbekannte Funktion „${key}“`);
  }
}

/**
 * Is the area locked because of a switched-off feature?
 * @param {Record<string, any>} settings all settings (only the feature switches count, see isOn)
 * @param {string[]} parts path parts after /api/
 * @param {string} method HTTP method
 * @returns {boolean} true = answer with 404
 */
function functionLocked(settings, parts, method) {
  const area = parts[0] || '';
  const rule = Object.hasOwn(LOCK_PER_AREA, area) ? LOCK_PER_AREA[area] : null;
  if (!rule) return false;
  if (area === 'power' && ONLY_POWER.has(parts[1] || '')) return !isOn(settings, 'power_meter');
  if (rule.exempt && rule.exempt(parts, method, settings)) return false;
  return !rule.keys.some((key) => isOn(settings, key));
}

/**
 * Like functionLocked, but as a check at the route entry: throws 404 if the area is locked.
 * @param {Record<string, any>} settings all settings
 * @param {string[]} parts path parts after /api/
 * @param {string} method HTTP method
 * @param {new (status: number, message: string) => Error} HttpError error class from server.js
 * @returns {void}
 * @throws {Error} HttpError 404 if the associated feature is switched off
 */
export function checkFunctionAn(settings, parts, method, HttpError) {
  if (functionLocked(settings, parts, method)) throw new HttpError(404, 'Diese Funktion ist ausgeschaltet (Einstellungen › Funktionen)');
}
