// "Weigh with scale" (AMS menu › remaining weight): the app remembers ONE job (roll, scale) in memory. The next stable measurement of this scale
// (the scale sends only calm values) is assigned to the job, not booked. Only "Save" in the app sets the roll's remainder.
// A cap (or chip) with a roll counts: if it belongs to another roll, that one applies, and the app says so before confirming (lib/scale/scale-rest-target.js).
// Switch scale_rest (on by default, Settings › Scale). Without chip the scale sends only for an open job (firmware 2.8): it learns about the job from
// POST /api/scale/pending, field rest { nr } (see pendingFor).
import { bookReason } from './scale-empty-spool.js';
import { scaleBook } from './scale-book.js';
import { DEFAULT_SPOOL_G } from '../util/util.js';
import { createScales, scaleName } from './scale-scales.js';
import { targetSpool, answerToScale } from './scale-rest-target.js';
import { acceptValue } from '../core/legacy-values.js';
import { nextJobNr } from './scale-rest-poll.js';

export { scaleName, STANDARD_SCALE } from './scale-scales.js';
/** the app waits this long for a stable weight (seconds) */
export const REST_DEADLINE_S = 120;
/** a result stays valid for confirmation this long (minutes) */
export const REST_RESULT_MIN = 10;
/** milliseconds per second and per minute; percent */
const MS_S = 1000, MS_MIN = 60000, PERCENT = 100;
/** message when the switch is off */
const SWITCH_OUT = 'Rest mit Waage wiegen ist unter Einstellungen › Waage ausgeschaltet';

/**
 * What "Weigh with scale" needs from the app.
 * @typedef {object} RestDeps
 * @property {import('../core/types.js').Db} db
 * @property {import('../core/types.js').HttpErrorClass} HttpError
 * @property {import('../core/types.js').GetRowFn} getRow
 * @property {import('../core/types.js').GetSettingsFn} getSettings
 * @property {(key: string, value: unknown) => unknown} setSetting
 * @property {Function} updateRecord
 * @property {(s: object) => string} spoolLabel
 * @property {(spool: any) => number|null} tareOf empty weight of the roll
 * @property {(reading: { uid?: string|null, url?: string|null }) => any} resolve resolve chip or link
 * @property {(text: string) => void} entry trace in the change log
 * @property {import('../core/types.js').ReadBodyFn} readBody
 * @property {import('../core/types.js').SendFn} send
 * @property {() => number} [now] clock (for tests)
 */

/**
 * Message about a job for the app (expiry, empty weight missing, implausible).
 * @param {any} a job
 * @returns {string} empty if there is nothing to report
 */
function messageFor(a) {
  if (a.state === 'expired') {
    return a.result ? 'Das Ergebnis ist zu alt. Bitte noch einmal wiegen. Nichts gespeichert.'
      : 'Kein stabiles Gewicht innerhalb von 2 Minuten. Abgebrochen, nichts gespeichert.';
  }
  if (a.state !== 'ready') return '';
  const e = a.result;
  if (e.tare === null) return `Das Leergewicht der Spule von ${e.target_label} ist unbekannt. Trag es unter Einstellungen › Lager › Leerspulen ein und wiege noch einmal.`;
  return e.reason ? `${e.reason}. Das kann ich nicht speichern.` : '';
}

/** Is stock weighing on? The app then offers "Weigh?" when a spool leaves its slot; the workshop may not read scale/config. @param {any} s @returns {boolean} */
const stockWeigh = (s) => Number(s.scale_level2 ?? 0) === 1 && Number(s.scale_stock ?? 0) === 1;

/**
 * "Weigh with scale".
 * @param {RestDeps} x
 * @returns {Record<string, any>}
 */
export function createScaleRest(x) {
  const { db, HttpError, getRow, getSettings, updateRecord, spoolLabel, tareOf, entry, readBody, send } = x;
  const now = x.now || Date.now;
  const { scales, register } = createScales({ db, getSettings, setSetting: x.setSetting, now });
  /** @type {any} */
  let order = null;
  let counter = 0;
  /** Switch "weigh remainder with scale" (on by default). @returns {boolean} */
  const enabled = () => Number(getSettings().scale_rest ?? 1) === 1;

  /** The job with its expiry brought up to date (waiting → expired, ready → expired). @returns {any} job or null */
  function current() {
    if (!order) return null;
    if (order.state === 'waiting' && now() > order.expires) order.state = 'expired';
    if (order.state === 'ready' && now() > order.result.expires) order.state = 'expired';
    return order;
  }
  /** State for the app: job, result, remaining time, message. @returns {object|null} */
  function display() {
    const a = current();
    if (!a) return null;
    const rest = a.state === 'waiting' ? Math.max(0, Math.ceil((a.expires - now()) / MS_S)) : 0;
    const e = a.result;
    return { state: a.state, spool_id: a.spool_id, scale: a.scale, rest_s: rest, message: messageFor(a), result: e ? { nr: e.nr, grams: e.grams, tare: e.tare, net: e.net,
      pct: e.pct, target_id: e.target_id, target_label: e.target_label, chosen_id: e.chosen_id, hint: e.hint, bookable: e.bookable } : null };
  }
  /** State for the app: switch, known scales, running job. @returns {{ enabled: boolean, stock: boolean, scales: object[], job: object|null }} */
  const status = () => ({ enabled: enabled(), stock: stockWeigh(x.getSettings()), scales: scales(), job: display() });

  /**
   * Scale for a new job: with one scale that one, with several the chosen one.
   * @param {{ name: string }[]} list known scales
   * @param {any} choice choice from the request
   * @returns {string} name of the scale
   * @throws {Error} HttpError 409 (no scale), 400 (choose scale or unknown)
   */
  function scaleChoose(list, choice) {
    if (!list.length) throw new HttpError(409, 'Es ist noch keine Waage eingerichtet. Die Waage meldet sich mit ihrer ersten Messung');
    if (list.length === 1) return list[0].name;
    if (!choice) throw new HttpError(400, 'Bitte eine Waage wählen');
    if (!list.some((w) => w.name === choice)) throw new HttpError(400, 'Diese Waage kenne ich nicht');
    return choice;
  }
  /**
   * Create a job (one job at a time, a new one replaces the old one).
   * @param {any} body { spool_id, scale? }
   * @returns {object|null} state
   * @throws {Error} HttpError 403 (feature off), 404 (roll), 409 (no scale), 400 (choose scale or unknown)
   */
  function start(body) {
    if (!enabled()) throw new HttpError(403, SWITCH_OUT);
    const spool = getRow('spools', Number(body && body.spool_id));
    if (!spool || spool.status === 'empty') throw new HttpError(404, 'Rolle nicht gefunden');
    const scale = scaleChoose(scales(), body.scale);
    order = { state: 'waiting', nr: nextJobNr(x, now()), spool_id: spool.id, scale, expires: now() + REST_DEADLINE_S * MS_S, result: null };
    return display();
  }
  /** Is the job open for this scale: waiting for a weight or showing a result? @param {any} a job @param {string} scale @returns {boolean} */
  const openFor = (a, scale) => !!a && enabled() && (a.state === 'waiting' || a.state === 'ready') && a.scale === scale;
  /** For the poll of a scale: number of its open job. @param {unknown} rawName field scale, as in a measurement @returns {{ nr: number }|null} */
  function pendingFor(rawName) {
    const a = current();
    return openFor(a, scaleName(rawName)) ? { nr: a.nr } : null;
  }
  // a scale that only polls counts as set up while none is known: without chip it sends nothing before a job, and without a known scale there is no job.
  // Only the first one, so a poll without name never adds a second scale.
  /** Register a polling scale. @param {unknown} rawName @returns {void} */
  function registerFirst(rawName) {
    if (enabled() && !scales().length) register(rawName);
  }
  /** End the job without saving anything. @returns {null} */
  function cancel() { order = null; return null; }

  /**
   * Assign a stable measurement to the job (instead of booking it). Applies only to the chosen scale and while the job waits or shows a result.
   * @param {{ grams: number, uid: string|null, url: string|null, spoolId?: unknown, scale: string }} m
   * @returns {object|null} answer to the scale or null if the measurement does not belong to the job
   */
  function measurement(m) {
    const a = current();
    if (!openFor(a, m.scale)) return null;
    const target = targetSpool({ getRow, resolve: x.resolve, spoolLabel }, a.spool_id, m);
    if (!target.spool || target.spool.status === 'empty') return null;
    const tare = tareOf(target.spool);
    const net = tare === null ? null : Math.max(0, Math.round(m.grams - tare));
    const reason = tare === null ? null : bookReason(m.grams, tare, target.spool);
    const e = { nr: ++counter, grams: m.grams, tare, net, pct: net === null ? null : Math.round((net / (Number(target.spool.weight_g) || DEFAULT_SPOOL_G)) * PERCENT),
      target_id: target.spool.id, target_label: spoolLabel(target.spool), chosen_id: a.spool_id, hint: target.hint, reason, bookable: net !== null && !reason, uid:
        m.uid, url: m.url,
      expires: now() + REST_RESULT_MIN * MS_MIN };
    Object.assign(a, { state: 'ready', result: e });
    return answerToScale(e, target.spool, e.target_label);
  }

  /**
   * Save the displayed result as the roll's remaining weight (only on confirmation from the app).
   * @param {any} body { nr } number of the result the user has seen
   * @returns {{ ok: boolean, spool_id: number, net: number }}
   * @throws {Error} HttpError 403 (feature off), 409 (no result, expired, changed), 400 (not bookable), 404 (roll gone)
   */
  function confirm(body) {
    if (!enabled()) throw new HttpError(403, SWITCH_OUT);
    const a = current();
    if (!a || a.state !== 'ready') {
      throw new HttpError(409, a && a.state === 'expired' && a.result ? 'Das Ergebnis ist zu alt. Bitte noch einmal wiegen' : 'Es liegt kein Ergebnis zum Speichern vor');
    }
    const e = a.result;
    if (!body || body.nr !== e.nr) throw new HttpError(409, 'Das Ergebnis hat sich geändert. Bitte die neue Anzeige prüfen');
    if (!e.bookable) throw new HttpError(400, messageFor(a));
    const spool = getRow('spools', e.target_id);
    if (!spool || spool.status === 'empty') throw new HttpError(404, 'Die Rolle gibt es nicht mehr oder sie ist leer');
    db.prepare('INSERT INTO scale_log (ts, grams, uid, url, spool_id, booked, note, net) VALUES (?, ?, ?, ?, ?, 1, ?, ?)')
      .run(new Date(now()).toISOString(), e.grams, e.uid, e.url, spool.id, 'Rest wiegen, in der App bestätigt', e.net);
    scaleBook(updateRecord, spool, e.net);
    entry(`Rest wiegen: Rolle ${spool.id} auf ${e.net} g gesetzt (in der App bestätigt)`);
    order = null;
    return { ok: true, spool_id: spool.id, net: e.net };
  }

  /**
   * Settings of the app: save the switch; if it is turned off, the running job ends.
   * @param {any} body { rest? }
   * @returns {void}
   */
  function config(body) {
    if ('rest' in body) x.setSetting('scale_rest', body.rest ? 1 : 0);
    if (!enabled()) cancel();
  }
  /**
   * Routes under /api/scale/rest: GET state, POST start, POST cancel, POST confirm (old paths 'abbruch' and 'bestaetigen' still work).
   * Permissions are checked by the server (view-only may only read).
   * @param {any} req
   * @param {any} res
   * @param {string|undefined} rawParam 'cancel', 'confirm' or empty (an old path name is accepted too)
   * @param {string} method
   * @returns {Promise<boolean>}
   */
  async function handle(req, res, rawParam, method) {
    const param = acceptValue('scale.rest.path', rawParam);
    if (req.device) throw new HttpError(403, 'Nur in der App');
    if (!param && method === 'GET') return send(res, 200, status()), true;
    if (!param && method === 'POST') { start(await readBody(req)); return send(res, 200, status()), true; }
    if (param === 'cancel' && method === 'POST') { cancel(); return send(res, 200, status()), true; }
    if (param === 'confirm' && method === 'POST') return send(res, 200, confirm(await readBody(req))), true;
    return false;
  }

  return { enabled, scales, register, registerFirst, pendingFor, status, start, cancel, measurement, confirm, config, handle };
}
