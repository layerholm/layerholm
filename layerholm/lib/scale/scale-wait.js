// Stock weighing (scale level 2): after "Back to stock" and "Weigh?" the app waits for exactly this roll.
// The job lives only in memory (a restart forgets it) and expires after WAIT_MIN minutes.
import { monoMs } from '../util/clock.js';
import { short, color, spoolListName } from './scale-text.js';

/** the app waits this long for the roll after "Weigh?" (minutes) */
export const WAIT_MIN = 15;
/** milliseconds per minute */
const MS_MIN = 60000;

/**
 * Manage the "weigh and store" job.
 * @param {{ getRow: import('../core/types.js').GetRowFn }} x
 * @returns {{ set: (body: any) => { wait: object|null, error?: string }, display: () => { wait: object|null }, forSpool: (spoolId: number) => { place: string|null }|null,
 *   done: () => void }}
 */
export function createScaleWait({ getRow }) {
  /** @type {{ spool_id: number, place: string|null, expires: number }|null} */
  let waiting = null;
  /** Job that is still valid or null. @returns {{ spool_id: number, place: string|null, expires: number }|null} */
  const current = () => {
    if (waiting && monoMs() > waiting.expires) waiting = null;
    return waiting;
  };
  /** State for the scale's display and the app. @returns {{ wait: object|null }} */
  function display() {
    const w = current();
    const s = w && getRow('spools', w.spool_id);
    if (!w || !s || s.status === 'empty') return { wait: null };
    const min = Math.max(1, Math.ceil((w.expires - monoMs()) / MS_MIN));
    return { wait: { id: s.id, label: spoolListName(s), color: color(s.color_hex), place: w.place, min } };
  }
  /**
   * Is the app waiting for this roll?
   * @param {number} spoolId
   * @returns {{ place: string|null }|null}
   */
  function forSpool(spoolId) {
    const w = current();
    return w && w.spool_id === spoolId ? { place: w.place } : null;
  }
  /**
   * Set the job (from the app) or delete it (without spool_id).
   * @param {any} body { spool_id, place? }
   * @returns {{ wait: object|null, error?: string }}
   */
  function set(body) {
    if (body.spool_id === null || body.spool_id === undefined || body.spool_id === '') { waiting = null; return display(); }
    const s = getRow('spools', Number(body.spool_id));
    if (!s || s.status === 'empty') return { ...display(), error: 'Rolle nicht gefunden' };
    waiting = { spool_id: s.id, place: body.place ? short(body.place) : null, expires: monoMs() + WAIT_MIN * MS_MIN };
    return display();
  }
  /** Remove the job as done. @returns {void} */
  function done() { waiting = null; }
  return { set, display, forSpool, done };
}
