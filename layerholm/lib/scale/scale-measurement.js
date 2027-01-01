// Measurements of the scale: find the roll via chip or link (or, in level 2, choose it on the scale), subtract the empty weight, compute the remainder,
// with "auto book" enter it directly, log it and answer the scale (line1/line2 for the display).
// The level 2 extras (selection, empty-spool choice, consumption, printer state, stock weighing) live in lib/scale/scale-level2.js.
import { createScaleLevel2 } from './scale-level2.js';
import { scaleBook, scaleHeavierBy, withHeavier } from './scale-book.js';
import { createEmptySpool } from './scale-empty-spool.js';
import { createScaleAnswer } from './scale-answer.js';
import { bookReason } from './scale-empty-spool.js';
import { createScaleRest } from './scale-rest.js';
import { createScaleLid, withLidNote } from './scale-lid.js';
import { loanOver } from '../inventory/lent-slot.js';

const MIN_SCALE_GRAMS = -50;   // slightly negative is normal (scale tared without a spool)
const MAX_SCALE_GRAMS = 20000;
/** longest stored link of a measurement */
const SCALE_URL_MAX = 300;
/** Scale log: show this many latest measurements */
const SCALE_LOG_LIMIT = 20;
/** Upper limit for "show all" (GET scale/log?limit=…) */
const SCALE_LOG_LIMIT_MAX = 500;

/**
 * Number of measurements from the parameter limit: integer from 1 to 500, otherwise the default 20.
 * @param {unknown} value
 * @returns {number}
 */
export function measurementsLimit(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? Math.min(n, SCALE_LOG_LIMIT_MAX) : SCALE_LOG_LIMIT;
}
/** Round grams to one decimal place (log) */
const TENTH = 10;
/** a2cd2-01: the log keeps at most this many rows (oldest drop out), checked after every LOG_CHECK new ones */
const LOG_MAX = 20000, LOG_CHECK = 200;

/**
 * Dependencies from the NFC part and the server.
 * @typedef {object} MeasurementDeps
 * @property {import('../core/types.js').Db} db
 * @property {import('../core/types.js').HttpErrorClass} HttpError
 * @property {import('../core/types.js').GetRowFn} getRow
 * @property {import('../core/types.js').GetSettingsFn} getSettings
 * @property {Function} updateRecord
 * @property {(key: string, value: unknown) => unknown} setSetting
 * @property {import('../core/types.js').ReadBodyFn} readBody
 * @property {import('../core/types.js').SendFn} send
 * @property {(s: object) => string} spoolLabel
 * @property {Function} [dbTare] empty weight according to the filament database
 * @property {() => { pid: number, name: string, pct: number|null }[]} [activePrints] printers that are printing right now
 * @property {(level: string, area: string, text: string, user?: string|null) => void} [logEvent] entry in the app log
 * @property {(reading: { uid?: string|null, url?: string|null }) => any} resolve resolve link or chip
 * @property {(kind: string, ref: string|number) => any} target target of a kind and number
 * @property {(uid: unknown) => string} normalizeUid normalize chip number
 * @property {(body: { uid: string, kind: string, ref: string|number }) => unknown} [saveTag] assign chip to a roll, a cap or a slot (W10)
 * @property {() => boolean} [lentOn] is the feature "lent" switched on?
 * @property {import('./scale-lid.js').ScaleCaps} [caps]
 *   cap numbers of the app (W10); if missing, the scale assigns nothing
 */

/**
 * The chip or label of a lent spool is on the scale: it is here, so the loan is over.
 * @param {MeasurementDeps} x
 * @param {(text: string) => void} entry
 * @param {any} found what was read
 * @returns {any} the same, with lent_back = who had it
 */
function atScale(x, entry, found) {
  const spool = found?.spool;
  if (!spool?.lent_to || !x.lentOn?.()) return found;
  loanOver(x.db, spool.id);
  entry(`Waage hat Rolle ${spool.id} erkannt: Verleihen beendet`);
  const lent_back = spool.lent_to;
  Object.assign(spool, { lent_to: null, lent_at: null, lent_until: null });
  return { ...found, lent_back };
}

/**
 * Process measurements of the scale.
 * @param {MeasurementDeps} x
 * @returns {{ w2: Record<string, any>, rest: Record<string, any>, scaleReading: (body: any) => object, bookReading: (id: number, device?: boolean) => object,
 *   recentReadings: (limit?: unknown) => any[] }}
 */
export function createScaleMeasurement(x) {
  const { db, HttpError, getRow, updateRecord, resolve, target, normalizeUid } = x;
  const w2 = createScaleLevel2(x);
  const tareOf = createEmptySpool(x);
  /** Trace in the app log for changes made by the scale (a2cd2-03). @param {string} text @returns {void} */
  const entry = (text) => { if (x.logEvent) x.logEvent('change', 'Waage', text, 'Waage'); };
  const rest = createScaleRest({ ...x, tareOf, entry });
  const lid = createScaleLid({ getSettings: x.getSettings, resolve, saveTag: x.saveTag ?? (() => null), spoolLabel: x.spoolLabel, caps: x.caps, entry });
  const { unknownSpoolReading, knownSpoolReading } = createScaleAnswer({ db, getSettings: x.getSettings, updateRecord, spoolLabel: x.spoolLabel, w2, tareOf, entry });

  /**
   * Read the weight from the body of the measurement.
   * @param {any} body { grams | weight | g }
   * @returns {number}
   * @throws {Error} HttpError 400 for a missing or implausible weight
   */
  function readWeight(body) {
    const grams = body.grams ?? body.weight ?? body.g;
    // real numbers only: "", true, [5] or "1e3" do not count as a weight (a2cd2-05)
    if (typeof grams !== 'number' || !Number.isFinite(grams) || grams < MIN_SCALE_GRAMS || grams > MAX_SCALE_GRAMS) throw new HttpError(400, 'Gewicht fehlt oder unplausibel');
    return Math.round(grams * TENTH) / TENTH; // round once: display, remainder and log use the same value (f2d2-3)
  }
  /**
   * Write the measurement to the log (function for the rest of the processing).
   * @param {{ grams: number, uid: string|null, url: string|null }} reading
   * @returns {(spoolId: number|null, booked: number, note: string|null) => number} returns the id
   */
  const logBooking = ({ grams, uid, url }) => (spoolId, booked, note) => {
    const id = Number(db.prepare('INSERT INTO scale_log (ts, grams, uid, url, spool_id, booked, note) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(new Date().toISOString(), grams, uid, url, spoolId, booked, note).lastInsertRowid);
    if (id % LOG_CHECK === 0) db.prepare('DELETE FROM scale_log WHERE id <= ?').run(id - LOG_MAX); // upper limit (a2cd2-01)
    return id;
  };

  /**
   * Level 2: measurement with a chosen roll or recognized chip – stock weighing books if the app is waiting for this roll and the empty weight is known.
   * @param {any} spool roll
   * @param {number} grams
   * @param {(spoolId: number|null, booked: number, note: string|null) => number} log
   * @returns {object} answer for the scale
   */
  function level2Reading(spool, grams, log) {
    const order = w2.stockOn() ? w2.waitFor(spool.id) : null;
    const bookable = !!order && tareOf(spool) !== null;
    const wait = order || !w2.stockOn() ? null : w2.waitDisplay().wait;
    const answer = knownSpoolReading(spool, grams, log, { level2: true, book: bookable, place: bookable ? order.place : null, wait });
    if (answer.booked) w2.waitDone(); // only an actually booked measurement completes the job
    return answer;
  }

  /**
   * Measurement of the scale: find the roll via chip/link (level 2: also spool_id), compute the net weight, with "auto book" enter it directly.
   * @param {any} body { grams | weight | g, uid?, url?, spool_id?, tare_g? }
   * @returns {object} answer for the scale
   * @throws {Error} HttpError 400 for an implausible weight, 404 for an unknown spool_id
   */
  function scaleReading(body) {
    const grams = readWeight(body);
    const uid = body.uid ? normalizeUid(body.uid) : null;
    const url = body.url ? String(body.url).slice(0, SCALE_URL_MAX) : null;
    // "Weigh with scale" (AMS menu): a waiting remainder measurement gets this scale's stable measurement; booking happens only in the app
    const scale = rest.register(body.scale);
    const forRest = rest.measurement({ grams, uid, url, spoolId: body.spool_id, scale });
    if (forRest) return forRest;
    const level2 = w2.enabled();
    const selected = level2 && body.spool_id !== undefined && body.spool_id !== null; // W2: roll chosen on the scale, without chip
    if (level2 && !uid && !url && !selected) return withoutSpoolAnswer(grams); // W7: log nothing
    const found = selected ? chooseSpool(body.spool_id) : atScale(x, entry, resolve({ uid, url }));
    let spool = spoolWithEmptySpool(found && found.spool, body, level2);
    const log = logBooking({ grams, uid, url });
    if (!spool) return unknownSpoolReading({ log, tag: found, uid, grams });
    const lidResult = selected && spool ? lid.assign(spool, { uid, url }) : null; // W10
    if (lidResult?.assigned) spool = getRow('spools', spool.id) || spool;
    const answer = level2 ? level2Reading(spool, grams, log) : knownSpoolReading(spool, grams, log);
    const done = lidResult ? withLidNote(answer, lidResult) : answer;
    return found?.lent_back ? { ...done, lent_back: found.lent_back } : done;
  }
  /**
   * W3: if the scale has chosen an empty spool (tare_g), it is assigned to the roll without an empty weight.
   * @param {any} spool roll or null
   * @param {any} body body of the measurement
   * @param {boolean} level2 switch "scale level 2"
   * @returns {any} the roll (re-read if needed) or null
   */
  function spoolWithEmptySpool(spool, body, level2) {
    if (!level2 || !spool) return spool;
    const fresh = w2.tareChoose(spool, body, tareOf(spool) !== null);
    if (fresh.tare_g !== spool.tare_g) entry(`Waage hat für Rolle ${spool.id} die Leerspule ${fresh.tare_g} g gewählt`);
    return fresh;
  }
  /**
   * W7: measurement without chip, link and roll choice – the scale should choose a roll; nothing is logged.
   * @param {number} grams
   * @returns {object} answer for the scale
   */
  function withoutSpoolAnswer(grams) {
    const wait = w2.stockOn() ? w2.waitDisplay().wait : null;
    return { ok: true, known: false, logged: false, grams: Math.round(grams), uid: null, line1: `${Math.round(grams)} g`, line2: 'Rolle wählen', color: null,
      ...(wait ? { wait } : {}) };
  }
  /**
   * W2: target "roll" for a roll number chosen on the scale.
   * @param {unknown} id
   * @returns {any}
   * @throws {Error} HttpError 404 if the roll does not exist
   */
  function chooseSpool(id) {
    const chosen = w2.spoolChoose(id);
    if (!chosen) throw new HttpError(404, 'Rolle nicht gefunden');
    return target('spool', chosen.id);
  }

  /**
   * Book a stored measurement afterwards as the roll's remaining weight.
   * @param {number} id measurement (scale_log)
   * @param {boolean} [device] request from the scale with device key (W1): only measurements of the last 10 minutes
   * @returns {{ ok: boolean, already?: boolean, spool_id?: number, net?: number }}
   * @throws {Error} HttpError 404 without roll, 403 for a measurement of the scale that is too old, 400 without known empty weight
   *   or for an implausible measurement, 409 for a newer booking
   */
  function bookReading(id, device = false) {
    const reading = getRow('scale_log', id);
    if (!reading || !reading.spool_id) throw new HttpError(404, 'Messung ohne Rolle');
    if (device && !w2.freshEnough(reading.ts)) throw new HttpError(403, 'Messung zu alt. Die Waage bucht nur die letzten 10 Minuten');
    if (reading.booked) return { ok: true, already: true };
    const spool = getRow('spools', reading.spool_id);
    if (!spool) throw new HttpError(404, 'Rolle der Messung gibt es nicht mehr');
    const tare = tareOf(spool);
    if (tare === null) throw new HttpError(400, 'Leergewicht der Spule unbekannt. Unter Einstellungen › Lager › Leerspulen eintragen');
    const reason = bookReason(reading.grams, tare, spool);
    if (reason) throw new HttpError(400, `${reason}. Nicht gebucht`);
    // f2d2-4: an older measurement must not overwrite a newer booking of this roll
    const fresh = db.prepare('SELECT 1 FROM scale_log WHERE spool_id = ? AND booked = 1 AND id > ?').get(reading.spool_id, id);
    if (fresh) throw new HttpError(409, 'Für diese Rolle ist schon eine neuere Messung gebucht');
    const net = Math.max(0, Math.round(reading.grams - tare));
    scaleBook(updateRecord, spool, net, device && scaleHeavierBy(x, spool, tare, net) > 0); // the app asked before it sent
    db.prepare('UPDATE scale_log SET booked = 1, net = ? WHERE id = ?').run(net, id);
    if (device) entry(`Waage hat Messung ${id} gebucht: Rolle ${spool.id} auf ${net} g`);
    return { ok: true, spool_id: spool.id, net };
  }
  /** Latest measurements with details about the roll (scale log). @returns {any[]} */
  /** Latest measurements, at most limit (1 to 500, default 20). @param {unknown} [limit] @returns {any[]} */
  const recentReadings = (limit = SCALE_LOG_LIMIT) => db.prepare(`SELECT l.*, s.manufacturer, s.material, s.color, s.color_hex, s.more_colors FROM scale_log l
    LEFT JOIN spools s ON s.id = l.spool_id ORDER BY l.id DESC LIMIT ?`).all(measurementsLimit(limit)).map(withHeavier(x, getRow, tareOf));

  return { w2, rest, scaleReading, bookReading, recentReadings };
}
