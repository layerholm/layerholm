// PV system via Home Assistant: read grid import and split the power of our own devices
// into "from the grid" (full power price) and "from the PV" (feed-in tariff that is lost as a result).
//
// Assumption: printer and AMS are the last consumers switched on. If the house currently draws
// 100 W from the grid and our devices draw 300 W, 100 W of that come from the grid (1/3).
// If the house feeds in (grid import <= 0), everything comes from the PV.
import { ageMs, monoMs } from '../util/clock.js';
import { haConnection, haTestToken } from './ha-connection.js';
import { createTariff } from './tariff.js';
import { jsonExplained, redirectRefused, REDIRECT_TEXT, haNumber, haSaid } from '../util/util.js';

const HA_TIMEOUT_MS = 5000;
// Reading older than 90 s → no longer current, then everything counts as grid power
const MAX_READING_AGE_MS = 90000;
const W_PER_KW = 1000, WH_PER_KWH = 1000, MS_PER_S = 1000;

/** Make network errors understandable (fetch only reports "fetch failed"). @param {Error & { cause?: { code?: string } }} e @returns {string} */
export const niceError = (e) => (e.name === 'TimeoutError' ? 'Home Assistant antwortet nicht'
  : redirectRefused(e) ? `Home Assistant: ${REDIRECT_TEXT}`
  : /fetch failed/i.test(e.message) ? `Home Assistant nicht erreichbar${e.cause && e.cause.code ? ` (${e.cause.code})` : ''}. Adresse und Port prüfen`
    : e.message);

/**
 * @typedef {object} PvReading
 * @property {number | null} w  grid import in W (negative = feed-in), null on error
 * @property {number} ts  time of the measurement (ms)
 * @property {number} [mono] monoMs() of the measurement
 * @property {string | null} error
 * @property {string} [unit]
 * @property {string} [name]  display name of the sensor
 */

/**
 * Settings of the PV split.
 * @typedef {object} PvConfig
 * @property {boolean} on PV split switched on
 * @property {string} url Home Assistant address
 * @property {string} token access key
 * @property {string} entity grid import sensor
 * @property {boolean} invert sensor counts feed-in as positive → flip the sign
 * @property {number} price power price per kWh
 * @property {number} feedIn feed-in tariff per kWh
 */

/**
 * PV share via a grid import sensor in Home Assistant, and the electricity tariff (lib/power/tariff.js) that prices the share.
 * @param {{ getSettings: () => Record<string, any>, db?: import('../core/types.js').Db }} deps db holds the stored sensor prices
 * @returns {{ poll: () => Promise<PvReading | null>, gridShare: (ownW: number) => number | null,
 *   cost: (wh: number, gridWh?: number | null, price?: number | null) => number,
 *   coster: () => (wh: number, gridWh?: number | null, price?: number | null) => number,
 *   test: (override?: object) => Promise<object>, status: () => object, enabled: () => boolean, tariff: any }}
 */
export function createPv({ getSettings, db }) {
  let last = null; // { w, ts, error, unit, name }
  const tariff = createTariff({ getSettings, db, explain: niceError });

  /** Read settings (anew on every call, so that changes apply immediately). @returns {PvConfig} */
  const readConfig = () => {
    const settings = getSettings();
    const ha = haConnection(settings);
    return {
      on: Number(settings.pv_enabled) === 1,
      url: ha.url,
      token: ha.token,
      entity: String(settings.ha_grid_entity || '').trim(),
      invert: Number(settings.ha_grid_invert) === 1,
      price: Number(settings.power_price) || 0,
      feedIn: Number(settings.feed_in_price) || 0,
    };
  };

  /**
   * Read the grid import sensor and convert to W (kW → W, flip the sign if needed).
   * @param {PvConfig} config
   * @returns {Promise<{ w: number, unit: string, name: string }>}
   * @throws {Error} on error response, unknown sensor, non-number or wrong unit
   */
  async function readSensor(config) {
    const response = await fetch(`${config.url}/api/states/${encodeURIComponent(config.entity)}`, {
      headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(HA_TIMEOUT_MS),
      redirect: 'error',
    });
    if (response.status === 401) throw new Error('Home Assistant: Zugangsschlüssel ungültig');
    if (response.status === 404) throw new Error(`Sensor „${config.entity}“ gibt es in Home Assistant nicht`);
    if (!response.ok) throw new Error(`Home Assistant antwortet mit ${response.status}`);
    const state = /** @type {import('../core/types.js').HaEntityState} */ (await jsonExplained('Home Assistant', response));
    let watts = haNumber(state.state);
    if (watts === null) throw new Error(haSaid(state.state));
    const unit = String((state.attributes && state.attributes.unit_of_measurement) || 'W');
    if (/^kw$/i.test(unit)) watts *= W_PER_KW;
    else if (!/^w$/i.test(unit)) throw new Error(`Sensor misst in „${unit}“, nötig ist eine Leistung in W oder kW`);
    if (config.invert) watts = -watts;
    return { w: watts, unit, name: (state.attributes && state.attributes.friendly_name) || config.entity };
  }

  /**
   * Measure the grid import anew and remember it (only if switched on and set up).
   * @returns {Promise<PvReading|null>} null if off or not set up
   */
  async function readPv() {
    const config = readConfig();
    if (!config.on || !config.url || !config.token || !config.entity) { last = null; return null; }
    try { last = { ...(await readSensor(config)), ts: Date.now(), mono: monoMs(), error: null }; }
    catch (e) { last = { w: null, ts: Date.now(), mono: monoMs(), error: niceError(e) }; }
    return last;
  }

  /** Query both at the same time: the grid import for PV and the price sensor. @returns {Promise<PvReading|null>} */
  const poll = async () => (await Promise.all([readPv(), tariff.poll()]))[0];

  /**
   * Share from the grid (0 ... 1) for our own devices with ownW watts together.
   * @param {number} ownW power of our own devices
   * @returns {number|null} null = PV off or no current reading → the caller counts everything as grid power
   */
  function gridShare(ownW) {
    if (!readConfig().on || !last || last.w === null || ageMs(last.ts, last.mono) > MAX_READING_AGE_MS) return null;
    const gridImport = Math.max(0, last.w);
    if (!(ownW > 0)) return gridImport > 0 ? 1 : 0;
    return Math.min(1, gridImport / ownW);
  }

  /**
   * Cost calculator with fixed settings: cost for wh watt hours, of which gridWh from the grid (null = all grid).
   * price = grid price of the time the power flowed (tariff), without it the price of the settings.
   * @param {PvConfig} config
   * @returns {(wh: number, gridWh?: number|null, price?: number|null) => number} cost in euros
   */
  const costWith = (config) => (wh, gridWh, price) => {
    const gridPrice = price ?? config.price;
    if (!(wh > 0)) return 0;
    if (!config.on || gridWh === null || gridWh === undefined) return (wh / WH_PER_KWH) * gridPrice;
    const gridPart = Math.max(0, Math.min(wh, gridWh));
    return (gridPart / WH_PER_KWH) * gridPrice + ((wh - gridPart) / WH_PER_KWH) * config.feedIn;
  };
  /**
   * Cost for wh watt hours, of which gridWh from the grid (null = all grid).
   * @param {number} wh
   * @param {number|null} [gridWh]
   * @param {number|null} [price]
   * @returns {number} euros
   */
  function cost(wh, gridWh, price) { return costWith(readConfig())(wh, gridWh, price); }
  /** For many values at once (power evaluation over years): read the settings once. @returns {(wh: number, gridWh?: number|null, price?: number|null) => number} */
  const coster = () => costWith(readConfig());

  /**
   * Test the connection, optionally with not yet stored data from the form.
   * @param {Record<string, any>} [override] { url, token, entity, invert } - empty fields do not count
   * @returns {Promise<{ w: number, unit: string, name: string }>} value read
   * @throws {Error} without address, key or sensor or on a read error
   */
  async function test(override = {}) {
    const given = Object.fromEntries(Object.entries(override).filter(([, v]) => v !== undefined && v !== ''));
    const config = { ...readConfig(), ...given };
    // own address in the test: only with an entered or stored key, never with that of the Supervisor
    if (given.url) config.token = haTestToken(String(given.url), given.token, getSettings());
    if (!config.url || !config.token || !config.entity) throw new Error('Adresse, Zugangsschlüssel und Sensor eintragen');
    return readSensor(config);
  }

  /** State for the settings page: set up?, last reading, age, current grid share. @returns {object} */
  const status = () => {
    const config = readConfig();
    return { enabled: config.on, configured: !!(config.url && config.token && config.entity), token_set: !!config.token,
      w: last ? last.w : null, error: last ? last.error : null, name: last ? last.name || null : null,
      age_s: last ? Math.round((monoMs() - last.mono) / MS_PER_S) : null, share_now: gridShare(1) };
  };

  return { poll, gridShare, cost, coster, test, status, enabled: () => readConfig().on, tariff };
}
