// A Tasmota entry from before the app knew about relays stays on relay 1. Whoever never opens the power settings would not see the question
// there, so it goes to the phone too, once per device (the same way as the question whose outlet it is, outlet-owner.js).
import { sourceLabel } from './powersrc.js';

/** Outlets the app switches: of a printer (also one still to be chosen) and of the dryer */
const SWITCHED_OUTLET_ROLE = /^(printer(:\d+|:ask)?|dryer)$/;

/** What hangs on the outlet, as a person calls it. @param {import('../core/types.js').Db} db @param {string} outletRole @returns {string} */
function deviceName(db, outletRole) {
  if (outletRole === 'dryer') return 'Filamenttrockner';
  const id = /^printer:(\d+)$/.exec(outletRole)?.[1];
  const printer = id ? db.prepare('SELECT name FROM printers WHERE id = ?').get(Number(id)) : null;
  return printer ? String(printer.name) : 'Drucker';
}

/**
 * Ask on the phone about every Tasmota device with several relays whose assignment to relay 1 nobody has confirmed. notify() marks the
 * key in the database, so each device is asked about once, also across restarts.
 * @param {{ db: import('../core/types.js').Db, getSettings: () => Record<string, any>, powerConfig: () => { strips: string[], map: Record<string, string> },
 *   outlets: Map<string, unknown>, notify: (type: string, key: string, msg: object) => unknown }} deps
 * @returns {void}
 */
export function askTasmotaRelays({ db, getSettings, powerConfig, outlets, notify }) {
  const { strips, map } = powerConfig(), answered = getSettings().tasmota_relays_ok || [];
  for (const src of strips) {
    const outletRole = map[`${src}#0`] || '';
    if (!src.startsWith('tasmota:') || answered.includes(src) || !outlets.has(`${src}#1`) || !SWITCHED_OUTLET_ROLE.test(outletRole)) continue;
    notify('power', `tasmota_relays:${src}`, { title: '🔌 Steckdose mit mehreren Relais', hash: '#settings?g=power&f=pw-outlets',
      text: `${sourceLabel(src)} (${deviceName(db, outletRole)}): Die App schaltet nur Relais 1, auch beim Rauchalarm. `
        + 'Prüfe das unter Einstellungen › Strom & Steckdosen.' });
  }
}
