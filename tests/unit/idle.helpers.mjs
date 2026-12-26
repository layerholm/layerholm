// The idle module (lib/printers/printer-idle.js) over one live state of a printer, two hours idle, socket on.
import { createPrinterIdle } from '../../layerholm/lib/printers/printer-idle.js';

/** A refusal of the module with its status. */
class Refused extends Error {
  /** Keep the status. @param {number} status @param {string} message */
  constructor(status, message) { super(message); this.status = status; }
}

/**
 * The module, the switch commands it gave and its messages.
 * @param {any} live
 * @param {Record<string, any>} [extra] further dependencies
 * @param {any} [shared] the state of the printers, instead of one idle for two hours
 */
export function idleOf(live, extra = {}, shared = null) {
  const off = [], notes = [];
  const state = { idleSince: Date.now() - 120 * 60000, idleNoted: false, autoOffDone: false };
  const api = createPrinterIdle({ getSettings: () => ({ idle_off: 1, idle_min: 30, idle_off_min: 60 }), notify: (...a) => notes.push(a),
    HttpError: Refused, ACTIVE: new Set(['PREPARE', 'RUNNING', 'PAUSE', 'SLICING']), bambuLive: () => live, mainPrinterId: () => 1,
    roleOf: () => 'printer', printerIds: () => [1], prTag: () => '', fresh: () => ({ w: 5, on: true }), keyOf: () => 'shelly#0',
    powerSwitch: async (key, on) => off.push(on), ...extra },
  shared || { printerState: () => state,
    /** Nothing to reset here. */
    resetIdle: () => {} });
  return { api, off, notes };
}
