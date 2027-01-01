// Which feature switch each way in needs that does not go through the app's API: bot commands, Telegram buttons and files, MCP tools,
// Home Assistant sensors. The ONE table. A new command or tool without a row here turns tests/unit/feature-needs.test.mjs red.
// Notifications and metrics ask with the same keys (PRINTER_NEEDS …).
import { FEATURES } from './features.js';
import { multicolorText } from './terms.js';
import { OUTLETS_USER } from './feature-lock.js';

/** @typedef {Array<string|string[]>} Needs all entries must be on; an array inside means "one of these". */

/** The live view of a printer (state, camera). */
export const PRINTER_NEEDS = ['printing', 'printer_link'];
/** Switching sockets: the same features that keep the API area "power" open. */
export const OUTLET_NEEDS = [OUTLETS_USER];

/** Bot command id (lib/bot/bot.js) → needs. [] = always there. @type {Record<string, Needs>} */
export const BOT_NEEDS = {
  help: [], stock: [], spool: [], ams: ['ams'], printer: PRINTER_NEEDS, image: PRINTER_NEEDS, offers: ['shopping'], cart: ['shopping'],
  wishlist: ['shopping', 'wishlist'], low: [], costs: ['costs'], queue: ['queue'], wishes: ['wishes'], small_parts: ['small_parts'],
  k: ['calibration'], lid: [], humidity: ['humidity'], maintenance: ['maintenance'], system: [], errors: [],
};
/** Other things that arrive through the bot. @type {Record<string, Needs>} */
export const BOT_INPUT_NEEDS = { file: ['tg_file', 'queue'], order_mail: ['order_mail', 'mail_share'], booking: ['tg_booking'] };
/** MCP tool (lib/ai/mcp.js) → needs. @type {Record<string, Needs>} */
export const MCP_NEEDS = {
  stock_search: [], stock_overview: [], printer_status: PRINTER_NEEDS, print_queue: ['queue'], recent_prints: ['printing'], shopping_list: ['shopping'],
  shopping_list_add: ['shopping'],
};
/** Home Assistant sensor id (before lib/ha wire names) → needs; every sensor has a row here or in HA_ALWAYS. @type {Array<[RegExp, Needs]>} */
export const HA_NEEDS = [
  [/^(reorder|shopping_list)$/, ['shopping']],
  [/(^|_)maintenance(_due)?$/, ['maintenance']],
  [/^printer_\d+_(status|progress|remaining)$/, PRINTER_NEEDS],
  [/^ams_/, ['ams']],
  [/^receipt_archive_problem$/, ['receipt_archive']],
];
/** Needs of a Home Assistant sensor. @param {string} id @returns {Needs} */
export const haNeeds = (id) => HA_NEEDS.find(([re]) => re.test(id))?.[1] || [];

/** Sensors sent whatever is switched on, each with the reason. A new sensor belongs here or in HA_NEEDS. @type {Record<string, string>} */
export const HA_ALWAYS = {
  stock_spools: 'the stock is the core of the app, it has no switch',
  stock_kg: 'the stock is the core of the app, it has no switch',
  storage_free: 'free disk space, the app watches it itself',
  nas_copy_problem: 'the NAS copy has no feature switch, the sensor exists only while the copy is set up',
};
/** Metrics written whatever is switched on (the metrics themselves hang on "prometheus"), each with the reason. @type {Record<string, string>} */
export const METRICS_ALWAYS = {
  layerholm_info: 'version of the running app',
  layerholm_spools: 'the stock is the core of the app',
  layerholm_filament_remaining_grams: 'the stock is the core of the app',
  layerholm_filament_spools_in_stock: 'the stock is the core of the app',
};

/** Are all needs met? @param {Needs} needs @param {(key: string) => boolean} featOn @returns {boolean} */
export const needsMet = (needs, featOn) => needs.every((need) => [need].flat().some(featOn));

/**
 * The one sentence for something switched off.
 * @param {Needs} needs
 * @param {(key: string) => boolean} featOn
 * @returns {string|null} null = everything needed is on
 */
export function offNotice(needs, featOn) {
  const missing = needs.find((need) => ![need].flat().some(featOn));
  if (!missing) return null;
  const key = [missing].flat()[0];
  const title = FEATURES.find((f) => f.key === key)?.title || key;
  return `Die Funktion „${multicolorText(title)}“ ist ausgeschaltet (Einstellungen › Funktionen).`;
}
