// Scale answers to a measurement: unknown spool (display only) and known spool (compute remainder, book if needed, prepare for the display).
import { DEFAULT_SPOOL_G } from '../util/util.js';
import { short, bytes, NAME_MAX, ANSWER_MAX_BYTE, LINE2_MAX } from './scale-level2.js';
import { bookReason } from './scale-empty-spool.js';
import { scaleBook, scaleHeavierBy } from './scale-book.js';

/**
 * Second display line: roll name and what became of the measurement. Only the name is shortened: the firmware reads the end ("nicht gebucht").
 * @param {string} name
 * @param {string} end
 * @returns {string}
 */
const line2Of = (name, end) => `${short(name, LINE2_MAX - end.length)}${end}`;
/** Why a measurement is not booked, in two words; the display keeps "nicht gebucht" at the end. @param {number} grams @param {number} tare @returns {string} */
const notBooked = (grams, tare) => (grams < tare ? ', Spule fehlt, nicht gebucht' : ', zu schwer, nicht gebucht');

/**
 * Keep an answer within what the scale can read (longer ones arrive cut off and unreadable): names are shortened, only then.
 * @param {Record<string, any>} answer
 * @returns {Record<string, any>}
 */
function fitted(answer) {
  if (bytes(answer) <= ANSWER_MAX_BYTE) return answer;
  if (answer.label) answer.label = short(answer.label, NAME_MAX);
  if (answer.line2) answer.line2 = short(answer.line2, LINE2_MAX);
  return answer;
}

/**
 * Scale answers.
 * @param {{ db: import('../core/types.js').Db, getSettings: import('../core/types.js').GetSettingsFn, updateRecord: Function, spoolLabel: (s: object) => string,
 *   w2: Record<string, any>, tareOf: (spool: any) => number|null, entry?: (text: string) => void }} x
 * @returns {{ unknownSpoolReading: Function, knownSpoolReading: Function }}
 */
export function createScaleAnswer(x) {
  const { db, getSettings, updateRecord, spoolLabel, w2, tareOf, entry } = x;
  /** Book measurements to the spool automatically? @returns {boolean} */
  const autoBook = () => Number(getSettings().scale_auto ?? 0) === 1;

  /**
   * Measurement without a known spool: display only (unknown chip → assign it in the app).
   * @param {{ log: (spoolId: number|null, booked: number, note: string|null) => number, tag: any, uid: string|null, grams: number }} reading
   * @returns {object} answer for the scale
   */
  function unknownSpoolReading({ log, tag, uid, grams }) {
    const id = log(null, 0, tag ? 'keine Rolle' : uid ? 'Chip unbekannt' : 'ohne Chip');
    const answer = { id, ok: true, known: false, grams: Math.round(grams), uid,
      line1: `${Math.round(grams)} g`, line2: tag ? tag.label : uid ? 'Chip unbekannt, in der App zuordnen' : 'Spule auflegen', color: null };
    if (!w2.enabled()) return fitted(answer);
    answer.line2 = short(answer.line2, LINE2_MAX);
    const wait = w2.stockOn() ? w2.waitDisplay().wait : null;
    return wait ? { ...answer, wait } : answer;
  }

  /**
   * Measurement of a known spool: compute the net weight, with "auto book" enter it directly as remaining weight.
   * @param {any} spool spool
   * @param {number} grams gross weight
   * @param {(spoolId: number|null, booked: number, note: string|null) => number} log log the measurement
   * @param {{ level2?: boolean, book?: boolean, place?: string|null, wait?: object|null }} [opts] level 2: extra fields;
   *   book = stock weighing books even without immediate acceptance
   * @returns {object} answer for the scale (line1/line2 = display)
   */
  function knownSpoolReading(spool, grams, log, opts = {}) {
    const tare = tareOf(spool);
    const net = tare === null ? null : Math.max(0, Math.round(grams - tare));
    const full = spool.weight_g || DEFAULT_SPOOL_G;
    const prev = opts.level2 ? w2.before(spool.id, tare) : null; // state before this measurement (W4)
    const reason = tare === null ? null : bookReason(grams, tare, spool); // an implausible measurement is shown but never booked
    const booked = net !== null && !reason && (autoBook() || opts.book) ? 1 : 0;
    if (booked) {
      scaleBook(updateRecord, spool, /** @type {number} */ (net), scaleHeavierBy(x, spool, Number(tare), Number(net)) > 0);
      if (entry) entry(`Waage hat Rolle ${spool.id} auf ${net} g gesetzt`);
    }
    const id = log(spool.id, booked, tare === null ? 'Leergewicht unbekannt' : reason);
    if (net !== null) db.prepare('UPDATE scale_log SET net = ? WHERE id = ?').run(net, id);
    const answer = {
      id, ok: true, known: true, booked: !!booked, spool_id: spool.id, label: spoolLabel(spool), grams: Math.round(grams), tare, net,
      pct: net === null ? null : Math.round((net / full) * 100), color: spool.color_hex || null,
      line1: net === null ? `${Math.round(grams)} g brutto` : `${net} g · ${Math.round((net / full) * 100)} %`,
      line2: line2Of(spoolLabel(spool), tare === null ? ', Leerspule unbekannt' : reason ? notBooked(grams, /** @type {number} */ (tare)) : booked ? ' ✓ gebucht' : ''),
    };
    if (!prev) return fitted(answer);
    const done = w2.add(answer, spool, { prev, wait: opts.wait, place: opts.place });
    if (opts.place && booked) done.line2 = short(`✓ gebucht → ${opts.place}`, LINE2_MAX);
    return done;
  }

  return { unknownSpoolReading, knownSpoolReading };
}
