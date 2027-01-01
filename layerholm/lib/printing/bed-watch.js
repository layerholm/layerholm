// Has anything happened on a printer since a person looked at its bed? A mark holds the newest job number, a count of the prints the
// printer reported (also those without a job) and the moment its connection was last established. "Bed is free" holds only while the
// mark stays the same.
import { newestJob } from './next-print.js';

/** Print states in which the printer works on its bed */
const ACTIVE = new Set(['PREPARE', 'RUNNING', 'PAUSE', 'SLICING']);
/** States a print ends in: one of another print than before means it ran between two messages */
const ENDED = new Set(['FINISH', 'FAILED']);
/** Why a confirmation no longer counts */
const RAN = 'Auf dem Drucker lief inzwischen ein anderer Druck. Prüfe das Druckbett';
const AWAY = 'Der Drucker war inzwischen nicht verbunden. Prüfe das Druckbett';
/** A start without a mark comes from a page loaded before this check existed */
const STALE = 'Diese Seite ist veraltet. Lade sie neu, prüfe das Druckbett und starte dann';
/** The refusal carries this, so the dialog empties the tick "bed is free" */
const REASON = 'bed';

/**
 * The print of an end report, to tell one ended print from the next.
 * @param {Record<string, any>} print
 * @returns {string|null} null = not an end
 */
const endOf = (print) => (ENDED.has(print.gcode_state) ? JSON.stringify([print.gcode_state, print.gcode_file, print.task_id]) : null);

/**
 * Follow what every printer reports.
 * @param {import('../core/core.js').Core} core
 */
export function createBedWatch(core) {
  /** @type {Map<number, { ran: number, end: string|null }>} */
  const seen = new Map();
  /** Read one report of a printer. @param {Record<string, any>} raw @param {number} pid */
  const note = (raw, pid) => {
    const print = raw?.print;
    if (!print?.gcode_state) return;
    const before = seen.get(pid), end = endOf(print);
    const ran = ACTIVE.has(print.gcode_state) || (!!before && !!end && end !== before.end);
    seen.set(pid, { ran: (before?.ran || 0) + Number(ran), end: end || before?.end || null });
  };
  /** What holds now. @param {number} pid @returns {[number, number, number|null]} */
  const state = (pid) => [newestJob(core, pid),
    seen.get(pid)?.ran || 0, core.bambuLive(pid)?.since_mono ?? null];
  /** The mark a page carries from the proposal to the confirmation. @param {number} pid @returns {string} */
  const mark = (pid) => JSON.stringify(state(pid));
  /** Why the confirmation of a bed no longer counts. @param {number} pid @param {string} given mark of the confirmation @returns {string} '' = it holds */
  const changed = (pid, given) => {
    const now = mark(pid);
    if (given === now) return '';
    const [job, ran] = state(pid);
    return String(given).startsWith(`[${job},${ran},`) ? AWAY : RAN;
  };
  return { note, mark, changed };
}

/**
 * What createBedGuard adds to the core (areas see core in lib/core/core.js).
 * @typedef {object} CoreBedGuard
 * @property {ReturnType<typeof createBedWatch>} bedWatch Has anything happened on a printer since its bed was confirmed?
 * @property {(raw: Record<string, any>, pid: number) => void} bedNote One report of a printer for the bed watch.
 * @property {(pid: number, mark: unknown) => void} bedGuard Refuses a start whose confirmation of the bed no longer holds.
 */

/**
 * Every way of starting a print asks here before anything is sent.
 * @param {import('../core/core.js').Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createBedGuard(core) {
  const bedWatch = createBedWatch(core);
  /** Throws 409 without a mark and after anything ran or the printer was gone. @param {number} pid @param {unknown} mark */
  const bedGuard = (pid, mark) => {
    const why = mark ? bedWatch.changed(pid, String(mark)) : STALE;
    if (why) throw Object.assign(new core.HttpError(409, why), { reason: REASON });
  };
  Object.assign(core, /** @satisfies {CoreBedGuard} */ ({ bedWatch, bedNote: bedWatch.note, bedGuard }));
}
