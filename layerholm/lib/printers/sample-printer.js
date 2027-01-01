// The printers of the sample data are invented. They never get a connection: instead of an adapter they answer from this file,
// with a fixed report, and refuse every command. Nothing here opens a socket, sends a request or starts a timer.
import { summarize } from './printer-state.js';

/** Answer to every start or command on a sample printer (user text, German). */
export const SAMPLE_REFUSAL = 'Das ist ein Beispieldrucker. Er ist erfunden und startet nichts. '
  + 'Deinen eigenen Drucker legst du unter Einstellungen › Drucker & AMS an.';

/** Progress of the running sample job */
const PERCENT = 42, MINUTES_LEFT = 95;

/** What each sample printer shows, by its model; every other one stands idle. @type {Record<string, Record<string, any>>} */
const REPORTS = {
  X1C: { gcode_state: 'FINISH', mc_percent: 100, mc_remaining_time: 0, subtask_name: 'Kabelclip (Beispiel)' },
  A1M: { gcode_state: 'RUNNING', mc_percent: PERCENT, mc_remaining_time: MINUTES_LEFT, subtask_name: 'Pflanztopf (Beispiel)' },
};

/** Neither an error nor a moment of a change. @type {string|null} */
const NONE = null;
/** A stand-in has nothing to start or stop. @returns {void} */
const nothing = () => {};
/** Refuse: a sample printer takes no command. @returns {Promise<never>} */
const refuse = () => Promise.reject(new Error(SAMPLE_REFUSAL));

/** Slots of one multicolor unit */
const SLOTS = [0, 1, 2, 3];

/**
 * The unit of a sample printer as a printer would report it: what the app holds in its slots.
 * @param {{ slot: number, material: string, color: string }[]} loaded
 * @returns {Record<string, any>|undefined} nothing without a loaded slot
 */
function unitReport(loaded) {
  if (!loaded.length) return undefined;
  const tray = SLOTS.map((i) => {
    const spool = loaded.find((s) => s.slot === i + 1);
    const id = String(i);
    if (!spool) return { id };
    const type = String(spool.material).split(/[ +]/)[0];
    return { id, tray_type: type, tray_sub_brands: spool.material, tray_color: `${String(spool.color || '#808080').slice(1)}FF`.toUpperCase() };
  });
  return { ams: [{ id: '0', tray }] };
}

/**
 * Stand-in for the connection of a sample printer, same methods as the adapters.
 * @param {{ model: string }} cfg
 * @param {() => { slot: number, material: string, color: string }[]} loaded rolls in the unit of this printer
 * @returns {Record<string, any>}
 */
export function sampleConnection(cfg, loaded) {
  /** @returns {Record<string, any>} the report as a printer would send it */
  const raw = () => ({ print: { ...(REPORTS[cfg.model] || { gcode_state: 'IDLE' }), ams: unitReport(loaded()) } });
  return {
    start: nothing, stop: nothing, restart: nothing, raw, publish: refuse, command: refuse, commandAnswered: refuse, fetchFile: refuse, snapshot: refuse,
    live: () => ({ configured: true, enabled: true, sample: true, status: 'connected', ...summarize(raw(), cfg.model), error: NONE, since: NONE,
      last_msg_at: new Date().toISOString(), silent: false }),
  };
}
