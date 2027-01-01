// Printer connections ("type / interface" per printer, column printers.iface).
// Every connection provides the same interface:
//   start() / stop() / restart()      start, stop or rebuild the connection or polling
//   live()                            state for app and bot (format like bambu.summarize: print, nozzles, bed, ams, ext …)
//   raw()                             raw state in the Bambu message format (print.gcode_state, mc_percent …); job detection,
//                                     booking and messages run on it (lib/printers/printer-connections.js: trackJob, assist.onReport)
//   fetchFile(job, dir) → file name   fetch the job's print file (Bambu: .3mf via FTPS; otherwise slim .gcode)
//   snapshot() → JPEG/PNG             camera image, if available
// Printers without an AMS have a compartment "Spule am Drucker" (external compartment 254); getSpool() returns the spool for it from the app.
import { createBambuAdapter, isConfigured as bambuOk } from './bambu.js';
import { createMoonraker, isConfigured as moonOk } from './moonraker.js';
import { createOctoPrint, isConfigured as octoOk } from './octoprint.js';
import { createPrusaLink, isConfigured as prusaOk } from './prusalink.js';
import { createCreality, isConfigured as crealityOk } from './creality.js';
import { createRaise3D, isConfigured as raise3dOk } from './raise3d.js';
import { createElegoo, isConfigured as elegooOk } from './elegoo.js';
import { createFlashforge, isConfigured as flashforgeOk } from './flashforge.js';
import { printerType } from '../printer-types.js';

// Connection per printer type; name, port and everything else are in lib/printers/printer-types.js
// (tests/unit/printer-types.test.mjs checks that every type there has a connection here and vice versa).
/** @type {Record<string, { create: (opts: any) => any, configured: (cfg: Record<string, any>) => boolean }>} */
export const LINKS = {
  bambu: { create: createBambuAdapter, configured: bambuOk },
  moonraker: { create: createMoonraker, configured: moonOk },
  octoprint: { create: createOctoPrint, configured: octoOk },
  prusalink: { create: createPrusaLink, configured: prusaOk },
  creality: { create: createCreality, configured: crealityOk },
  raise3d: { create: createRaise3D, configured: raise3dOk },
  elegoo: { create: createElegoo, configured: elegooOk },
  flashforge: { create: createFlashforge, configured: flashforgeOk },
};
/** Types with a connection: all properties from lib/printers/printer-types.js (name, port, missing …) and create/configured from above. */
export const IFACES = Object.fromEntries(Object.entries(LINKS).filter(([id]) => printerType(id)).map(([id, a]) => [id, { ...printerType(id), ...a }]));
/** Interface of a printer; unknown or empty = Bambu. @param {{ iface?: string }|null|undefined} cfg @returns {string} */
export const ifaceOf = (cfg) => (cfg && cfg.iface && Object.hasOwn(IFACES, cfg.iface) ? cfg.iface : 'bambu');
/**
 * Returns true if all required details of the interface are present.
 * @param {object|null|undefined} cfg printer settings
 * @returns {boolean} true if all required details of the interface are present
 */
export const isConfigured = (cfg) => IFACES[ifaceOf(cfg)].configured(cfg || {});
/**
 * Returns a hint what still has to be entered for this interface.
 * @param {object|null|undefined} cfg printer settings
 * @returns {string} hint what still has to be entered for this interface
 */
export const missingText = (cfg) => IFACES[ifaceOf(cfg)].missing;

/**
 * Create a connection matching the interface (not started yet).
 * @param {object} cfg0 printer settings (determine the interface)
 * @param {{ getConfig: () => object, onReport?: Function|null, getSpool?: Function, log?: Console }} opts
 * @returns {object} connection with start, stop, restart, live, raw, fetchFile, snapshot
 */
export function createConnection(cfg0, opts) {
  return IFACES[ifaceOf(cfg0)].create(opts);
}

/**
 * Camera image without a running connection (test camera, photo at print end).
 * @param {object} cfg printer settings
 * @returns {Promise<Buffer>} JPEG/PNG
 */
export async function snapshotFor(cfg) {
  const conn = createConnection(cfg, { getConfig: () => cfg, onReport: null });
  return conn.snapshot();
}
