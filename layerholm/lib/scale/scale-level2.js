// Scale "level 2": what the scale may additionally read from the app and do (wishes W1–W8, stock weighing).
// Off by default: switch scale_level2 (Settings › Scale), stock weighing additionally scale_stock.
//
// Security frame (owner, 2026-12-07): the device key reads only what the scale needs – per request at most 8 rolls (page by page, offset) with number,
// short name, color and link, plus empty-spool suggestions. Never customers, settings, the rest of the stock or addresses. The routes are listed
// individually in lib/util/device-routes.js. Answers stay under 1 KB (the scale reads no more), names at most 32 characters.
import { DEFAULT_SPOOL_G } from '../util/util.js';
import { short, bytes, NAME_MAX, ANSWER_MAX_BYTE } from './scale-text.js';
import { createScaleWait } from './scale-wait.js';
import { createScaleSelection } from './scale-selection.js';

export { short, bytes, NAME_MAX, ANSWER_MAX_BYTE };
/** this many empty-spool suggestions */
export const TARE_SUGGESTIONS_MAX = 6;
/** only measurements at most this old are booked by the scale itself afterwards (minutes) */
export const BOOK_DEADLINE_MIN = 10;
/** longest display lines of the scale (characters) */
export const LINE1_MAX = 40, LINE2_MAX = 48;
/** empty-spool weight the scale may choose (g) */
const TARE_MIN_G = 1, TARE_MAX_G = 1000;
/** milliseconds per minute and tolerance for a clock that runs slightly ahead */
const MS_MIN = 60000, CLOCK_TOLERANCE_MS = 60000;
/** fields that are dropped first if the answer is still too large after shortening (order = importance ascending) */
const EXTRA_FIELDS = ['wait', 'printing', 'prev_ts', 'prev_net', 'place'];

/**
 * What level 2 needs from the app.
 * @typedef {object} Level2Deps
 * @property {import('../core/types.js').Db} db
 * @property {import('../core/types.js').GetRowFn} getRow
 * @property {import('../core/types.js').GetSettingsFn} getSettings
 * @property {Function} updateRecord
 * @property {(s: object) => string} spoolLabel
 * @property {() => { pid: number, name: string, pct: number|null }[]} [activePrints] printers that are printing right now
 */

/**
 * Scale level 2: switch, selection of rolls, empty-spool choice, consumption, printer state, stock weighing and the extension of the answer.
 * @param {Level2Deps} x
 * @returns {Record<string, any>}
 */
export function createScaleLevel2(x) {
  const { db, getRow, getSettings, updateRecord, activePrints: prints } = x;
  const wait = createScaleWait(x);
  const { selection } = createScaleSelection(x);
  /** Switch "scale level 2". @returns {boolean} */
  const enabled = () => Number(getSettings().scale_level2 ?? 0) === 1;
  /** Switch "stock weighing" (only together with level 2). @returns {boolean} */
  const stockEnabled = () => enabled() && Number(getSettings().scale_stock ?? 0) === 1;
  /**
   * W3: empty-spool weights the scale can choose from (each weight once, ascending, at most 6).
   * 1 kg values are in spool_tare, other roll sizes in spool_tare_size.
   * @param {any} spool
   * @returns {{ name: string, grams: number }[]}
   */
  function tareSuggestions(spool) {
    const rollWeight = Math.round(Number(spool.weight_g) || DEFAULT_SPOOL_G);
    const lines = rollWeight === DEFAULT_SPOOL_G ? db.prepare('SELECT manufacturer, grams FROM spool_tare ORDER BY grams, sortkey(manufacturer)').all()
      : db.prepare('SELECT manufacturer, grams FROM spool_tare_size WHERE weight_g = ? ORDER BY grams, sortkey(manufacturer)').all(rollWeight);
    const grams = new Set();
    /** @type {{ name: string, grams: number }[]} */
    const list = [];
    for (const row of lines) {
      const g = Number(row.grams);
      if (!Number.isFinite(g) || grams.has(g) || list.length >= TARE_SUGGESTIONS_MAX) continue;
      grams.add(g);
      list.push({ name: short(row.manufacturer), grams: g });
    }
    return list;
  }

  /**
   * W3: the scale chooses an empty spool (tare_g). Applies only while the roll has no empty weight yet – a known value stays.
   * @param {any} spool roll
   * @param {any} body body of the measurement
   * @param {boolean} tareKnown roll already has an empty weight
   * @returns {any} the roll (re-read if the empty weight was set)
   */
  function tareChoose(spool, body, tareKnown) {
    if (body.tare_g === undefined || body.tare_g === null || tareKnown) return spool;
    const g = Math.round(Number(body.tare_g));
    if (!Number.isFinite(g) || g < TARE_MIN_G || g > TARE_MAX_G) return spool;
    updateRecord('spools', spool.id, { tare_g: g });
    return getRow('spools', spool.id) || spool;
  }

  /**
   * W4: last booked remainder of the roll with timestamp (query before the current measurement).
   * @param {number} spoolId
   * @param {number|null} tare empty weight (for old rows without a stored remainder)
   * @returns {{ prev_net: number|null, prev_ts: string|null }}
   */
  function before(spoolId, tare) {
    const row = db.prepare('SELECT ts, grams, net FROM scale_log WHERE spool_id = ? AND booked = 1 ORDER BY id DESC LIMIT 1').get(spoolId);
    if (!row) return { prev_net: null, prev_ts: null };
    const net = row.net ?? (tare === null ? null : Math.max(0, Math.round(row.grams - tare)));
    return { prev_net: net, prev_ts: row.ts };
  }

  /**
   * W6: is a printer printing right now whose AMS holds the roll? Approximation: the app does not know which slot is feeding.
   * @param {any} spool
   * @returns {{ printer: string, pct: number|null }|null}
   */
  function printerState(spool) {
    if (!prints || !spool.ams_unit_id) return null;
    const unit = db.prepare('SELECT printer_id FROM ams_units WHERE id = ?').get(spool.ams_unit_id);
    const d = unit && prints().find((p) => p.pid === unit.printer_id);
    return d ? { printer: short(d.name), pct: d.pct } : null;
  }

  /**
   * W2: roll chosen on the scale (without chip). Applies to every non-empty roll (also from page 3 of the selection) and to the one the app is waiting for.
   * Empty rolls and unknown numbers stay closed (a2cd2-02).
   * @param {unknown} id roll number from the selection (as a number only)
   * @returns {any|null} roll or null
   */
  function spoolChoose(id) {
    if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) return null;
    const spool = getRow('spools', id);
    if (!spool) return null;
    // every non-empty roll, whatever page of the selection; only the waiting stock weighing may also address an empty one
    return spool.status !== 'empty' || (stockEnabled() && wait.forSpool(id) !== null) ? spool : null;
  }

  /** W1: is the measurement fresh enough for the scale to book it itself? @param {string} ts @returns {boolean} */
  function freshEnough(ts) {
    const t = Date.parse(ts);
    return Number.isFinite(t) && Date.now() - t <= BOOK_DEADLINE_MIN * MS_MIN && Date.now() >= t - CLOCK_TOLERANCE_MS;
  }

  /**
   * Extend the answer of a known roll with the level 2 fields and keep it under ANSWER_MAX_BYTE.
   * @param {Record<string, any>} answer level 1 answer
   * @param {any} spool roll
   * @param {{ prev: { prev_net: number|null, prev_ts: string|null }, wait?: object|null, place?: string|null }} ctx
   * @returns {Record<string, any>}
   */
  function add(answer, spool, ctx) {
    answer.label = short(answer.label);
    answer.line1 = short(answer.line1, LINE1_MAX);
    answer.line2 = short(answer.line2, LINE2_MAX);
    if (answer.tare === null) answer.tare_options = tareSuggestions(spool);
    Object.assign(answer, ctx.prev);
    const state = printerState(spool);
    if (state) answer.printing = state;
    if (ctx.place) answer.place = ctx.place;
    if (ctx.wait) answer.wait = ctx.wait;
    // too large: first shorten the suggestions, then drop extras – display and weight stay
    while (answer.tare_options && answer.tare_options.length && bytes(answer) > ANSWER_MAX_BYTE) answer.tare_options.pop();
    for (const field of EXTRA_FIELDS) if (bytes(answer) > ANSWER_MAX_BYTE) delete answer[field];
    return answer;
  }

  return { enabled, stockOn: stockEnabled, selection, tareSuggestions, tareChoose, before, printerState, add,
    spoolChoose: spoolChoose, freshEnough,
    waitSet: wait.set, waitRead: wait.display, waitDisplay: wait.display, waitFor: wait.forSpool, waitDone: wait.done };
}
