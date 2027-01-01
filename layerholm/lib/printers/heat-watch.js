// Warning when many printers heat up at the same time (feature heat_warning): while heating, nozzle and bed draw the most power,
// several printers at once can trip a fuse. The threshold is a number of printers or an estimated power in watts.
// The module only reports via the notification route (notify). It switches nothing and controls no printer.
import { monoMs } from '../util/clock.js';
import { MINUTE_MS } from '../bot/assist-shared.js';
import { isOn } from '../core/features.js';
import { errorText } from '../util/util.js';
import { heatersOf } from './heaters.js';

/** How often the live data is looked at (the data is already in memory, nothing is asked from a printer) */
const HEAT_TICK_MS = 15000;
/** A heater counts as heating while its target is more than this many °C above its current temperature */
const HEAT_GAP_C = 10;
/** Standard threshold: this many printers heating at once; the lowest sensible value is 2 */
const DEFAULT_COUNT = 3;
/** After a warning the next one waits until all printers stopped heating or this many minutes have passed */
const REARM_MINUTES = 30;
/** Standard average power of a printer when nothing better is known (same default as the printers table) */
const FALLBACK_WATTS = 150;

/**
 * Is a printer heating up right now? True when it is connected and one of its heaters has a target well above its current value.
 * @param {Record<string, any>|null|undefined} live live data of the printer
 * @returns {boolean}
 */
export function isHeating(live) {
  if (!live || live.status !== 'connected') return false;
  return heatersOf(live).some((h) => Number(h.tgt) > 0 && h.cur !== null && Number(h.tgt) - h.cur > HEAT_GAP_C);
}

/**
 * Judge the current load of heating printers against the thresholds.
 * @param {{ name: string, watts: number }[]} heating the printers that heat right now
 * @param {{ count: number, watts: number }} limit thresholds; watts 0 = no limit by power
 * @returns {{ over: boolean, count: number, watts: number, names: string[] }}
 */
export function heatLoad(heating, limit) {
  const watts = Math.round(heating.reduce((sum, p) => sum + p.watts, 0));
  const over = heating.length >= limit.count || (limit.watts > 0 && watts >= limit.watts);
  return { over, count: heating.length, watts, names: heating.map((p) => p.name) };
}

/**
 * Read the thresholds from the settings (count at least 2, watts 0 = off).
 * @param {Record<string, any>} settings
 * @returns {{ count: number, watts: number }}
 */
export function heatLimit(settings) {
  return { count: Math.max(2, Number(settings.heat_warn_count) || DEFAULT_COUNT), watts: Math.max(0, Number(settings.heat_warn_watts) || 0) };
}

/**
 * Message text for the warning.
 * @param {{ count: number, watts: number, names: string[] }} load
 * @returns {string}
 */
function heatText(load) {
  const who = load.count === 1 ? `${load.names[0]} heizt gerade auf und zieht etwa ${load.watts} W. `
    : `${load.count} Drucker heizen gerade gleichzeitig auf (${load.names.join(', ')}). Zusammen ziehen sie etwa ${load.watts} W. `;
  return who + 'Das ist eine Schätzung. Prüfe, ob deine Steckdosen und die Sicherung das tragen. Die App schaltet nichts ab.';
}

/**
 * Watch the printers for heating at the same time and warn once per episode.
 * @param {Record<string, any>} deps from the server (see createAssist): db, getSettings, notify, bambuLive, printerIds, fresh, keyOf, roleOf
 * @returns {{ heatCheck: () => boolean, heatOf: (pid: number) => { name: string, watts: number } }} heatCheck: one look at all printers (also called by the
 *   timer), true when a warning was sent; heatOf: name and estimated watts of one printer
 */
export function createHeatWatch(deps) {
  const { db, getSettings, notify, bambuLive, printerIds, fresh, keyOf, roleOf } = deps;
  const state = { armed: true, sentAt: 0, sentMono: 0 };

  /**
   * Name and watts of one printer: the measured power of its outlet while it is on, else the power from its settings.
   * @param {number} pid
   * @returns {{ name: string, watts: number }}
   */
  function describe(pid) {
    const row = db.prepare('SELECT name, power_w FROM printers WHERE id = ?').get(pid) || {};
    const key = keyOf(roleOf(pid)), outlet = key ? fresh(key) : null;
    const measured = outlet && outlet.on && Number(outlet.w) > 0 ? Number(outlet.w) : 0;
    return { name: String(row.name || `Drucker ${pid}`), watts: measured || Number(row.power_w) || FALLBACK_WATTS };
  }

  /** Re-arm after a quiet moment: nobody heats any more, or the waiting time is over. @param {{ over: boolean, count: number }} load @returns {void} */
  function rearm(load) {
    if (!state.armed && !load.over && (load.count === 0 || monoMs() - state.sentMono > REARM_MINUTES * MINUTE_MS)) state.armed = true;
  }

  /** One look at all printers. @returns {boolean} true when a warning was sent */
  function heatCheck() {
    if (!isOn(getSettings(), 'heat_warning')) return false;
    const heating = printerIds().filter((/** @type {number} */ pid) => isHeating(bambuLive(pid))).map(describe);
    const load = heatLoad(heating, heatLimit(getSettings()));
    rearm(load);
    if (!load.over || !state.armed) return false;
    state.armed = false; state.sentAt = Date.now(); state.sentMono = monoMs();
    notify('heat', `heat:${state.sentAt}`, { title: load.count > 1 ? '🔥 Viele Drucker heizen gleichzeitig' : '🔥 Aufheizen zieht viel Strom',
      hash: '#power', text: heatText(load) });
    return true;
  }

  setInterval(() => { try { heatCheck(); } catch (e) { console.error('Heiz-Warnung:', errorText(e)); } }, HEAT_TICK_MS).unref();
  return { heatCheck, heatOf: describe };
}
