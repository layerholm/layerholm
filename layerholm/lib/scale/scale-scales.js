// Which scales have reported in already? The scale can send a name in its measurement (field scale, at most 32 characters);
// without a name it is called "Waage". The app remembers at most 8 names with the time of the last measurement (setting scale_devices).
import { short } from './scale-text.js';

/** name of a scale that sends no name */
export const STANDARD_SCALE = 'Waage';
/** the app remembers at most this many different scales; an entry is rewritten at most every REGISTER_MIN minutes */
const SCALES_MAX = 8, REGISTER_MIN = 10;
/** milliseconds per minute */
const MS_MIN = 60000;

/**
 * Name of a scale from the measurement: without control characters, at most 32 characters, empty = "Waage".
 * @param {unknown} raw
 * @returns {string}
 */
export function scaleName(raw) {
  const text = typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : '';
  return text ? short(text) : STANDARD_SCALE;
}

/**
 * Register of the scales.
 * @param {{ db: import('../core/types.js').Db, getSettings: import('../core/types.js').GetSettingsFn, setSetting: (key: string, value: unknown) => unknown,
 *   now: () => number }} x
 * @returns {{ scales: () => { name: string, last_seen: string|null }[], register: (raw: unknown) => string }}
 */
export function createScales({ db, getSettings, setSetting, now }) {
  /** Stored scales (setting scale_devices). @returns {{ name: string, last_seen: string|null }[]} */
  const saved = () => {
    const list = getSettings().scale_devices;
    if (!Array.isArray(list)) return [];
    return list.filter((/** @type {any} */ e) => e && typeof e.name === 'string').map((/** @type {any} */ e) => ({ name: e.name, last_seen: e.last_seen || null }));
  };
  /**
   * Scales that have reported in already (at most 8). Older installations with measurements also count as one scale.
   * @returns {{ name: string, last_seen: string|null }[]}
   */
  function scales() {
    const known = saved();
    if (!known.length && db.prepare('SELECT 1 FROM scale_log LIMIT 1').get()) return [{ name: STANDARD_SCALE, last_seen: null }];
    return known;
  }
  /**
   * Remember a measurement: which scale reported when. Writes at most every 10 minutes per scale.
   * @param {unknown} raw name from the measurement
   * @returns {string} cleaned name
   */
  function register(raw) {
    const name = scaleName(raw);
    const all = saved();
    const old = all.find((w) => w.name === name);
    if (!old && all.length >= SCALES_MAX) return name;
    if (old && old.last_seen && now() - Date.parse(old.last_seen) < REGISTER_MIN * MS_MIN) return name;
    setSetting('scale_devices', [...all.filter((w) => w.name !== name), { name, last_seen: new Date(now()).toISOString() }]);
    return name;
  }
  return { scales, register };
}
