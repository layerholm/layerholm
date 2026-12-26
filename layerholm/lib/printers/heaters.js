// The heaters of one printer, read from the live data (summarize, printer-state.js): every nozzle, bed, chamber and the extra heaters
// a connection reports. One list for the switch-off rules (printer-idle.js) and the heating warning (heat-watch.js), so that
// neither of them can forget a second nozzle. Entry points: heatersOf, hotHeater, heatersComplete. No routes, no state.

/** Above this current or target temperature (°C) a heater counts as hot: cutting the power then stops the hotend fan */
export const HOT_C = 50;

/**
 * @typedef {object} Heater
 * @property {string} label shown name (German)
 * @property {number|null} cur current temperature, null = not reported
 * @property {number|null} tgt target temperature, null = not reported
 * @property {boolean} needed a missing current value makes the state incomplete (chamber: optional, most printers have none)
 */

/** Number or null. @param {unknown} v @returns {number|null} */
const value = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** One entry from a temperature pair. @param {string} label @param {any} temp @param {boolean} needed @returns {Heater} */
const entry = (label, temp, needed) => ({ label, cur: value(temp && temp.cur), tgt: value(temp && temp.tgt), needed });

/**
 * Name of a nozzle: with two nozzles the sides (1 = left, 0 = right, like Bambu H2D).
 * @param {{ id: number }} nozzle
 * @param {number} count
 * @returns {string}
 */
const nozzleLabel = (nozzle, count) => (count < 2 ? 'Düse' : nozzle.id === 1 ? 'Düse links' : 'Düse rechts');

/**
 * All heaters of a printer: nozzles, bed, chamber (only if reported) and the extra heaters of the connection.
 * @param {Record<string, any>|null|undefined} live live data of the printer
 * @returns {Heater[]}
 */
export function heatersOf(live) {
  const nozzles = (live && live.nozzles) || [];
  const list = nozzles.map((/** @type {any} */ n) => entry(nozzleLabel(n, nozzles.length), n.temp, true));
  if (!live) return list;
  list.push(entry('Bett', live.bed, true));
  if (live.chamber) list.push(entry('Bauraum', live.chamber, false));
  for (const h of live.extra_heaters || []) list.push(entry(String(h.name), h, true));
  return list;
}

/**
 * The hottest heater above HOT_C (current or target), null if everything known is cold.
 * @param {Record<string, any>|null|undefined} live
 * @returns {Heater|null}
 */
export function hotHeater(live) {
  /** Current or target, whatever is higher. @param {Heater} h @returns {number} */
  const peak = (h) => Math.max(h.cur ?? 0, h.tgt ?? 0);
  return heatersOf(live).filter((h) => peak(h) > HOT_C).sort((a, b) => peak(b) - peak(a))[0] || null;
}

/**
 * Sentence for a hot heater, e.g. "Düse noch 225 °C warm: erst abkühlen lassen".
 * @param {Heater} h
 * @returns {string}
 */
export function hotText(h) {
  if ((h.cur ?? 0) > HOT_C) return `${h.label} noch ${Math.round(/** @type {number} */ (h.cur))} °C warm: erst abkühlen lassen`;
  return `${h.label} heizt gerade auf ${Math.round(/** @type {number} */ (h.tgt))} °C: erst ausschalten und abkühlen lassen`;
}

/**
 * Does the printer report all its heaters? False without a nozzle, without a needed value or when the connection says it only shows a part.
 * @param {Record<string, any>} live
 * @returns {boolean}
 */
export function heatersComplete(live) {
  if (live.heaters_partial || !(live.nozzles || []).length) return false;
  return heatersOf(live).every((h) => !h.needed || h.cur !== null);
}
