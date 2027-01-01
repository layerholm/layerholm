// History of a running print: on every change the color of the printing spool (for the print animation) and the
// slot and spool being printed from (so lib/core/fallback-role.js can book what the printer really printed from).
// Another spool in the AMS slot printed from is only a change of spool if the printer paused there; otherwise the user corrected the
// assignment, because a spool cannot be taken out of a slot that is feeding. Entries: [percent, "nozzle:AMS:slot", spool, ran out, paused at];
// markers without a spool: [percent, "unseen"] (the app did not watch all the time), [percent, "fix", null, wrong spool, right spool] and
// [percent, "at", null, "nozzle:AMS:slot", "unit:slot"] (which slot of the app the printer means) and [0, "chosen", null, [spool, ...]] (the
// spools in the slots chosen when the print was sent, by filament of the project, 0 = none).
// Part of lib/printing/orders.js.
import { summarize, chosenTrays } from '../printers/printer-state.js';
import { percentLimited, jsonOr } from '../util/util.js';
import { spoolName } from '../core/fallback-role.js';

/** We do not remember more changes, the history up to that point is enough for animation and replacement spool */
const MAX_LOG_ENTRIES = 400;
/** Bambu reports the external holder as "AMS" 254, 255 ... ; minus this value gives slot 1, 2 ... */
const EXTERNAL_TRAY_BASE = 253;
/** Bambu print stage "paused: filament ran out" (lib/printers/printer-messages.js) */
const STAGE_RUNOUT = 6;
/** Place of the "ran out" mark in an entry of the slot history */
const RAN_OUT = 3;
/** Place of the progress at which the printer paused */
const PAUSED_AT = 4;
/** Up to this progress a print without a history counts as followed from its start */
const AT_START_PCT = 1;
/** Markers in place of the slot */
const UNSEEN = 'unseen', FIX = 'fix', PLACE = 'at', CHOSEN = 'chosen';
const MARKERS = [UNSEEN, FIX, PLACE, CHOSEN];
/** Places of the printer's key and of the slot of the app in a "at" marker */
const MARK_KEY = 3;
const MARK_PLACE = 4;

/** Progress for the history: number between 0 and 100 (unknown = 0). @param {any} percent @returns {number} */
const clampPercent = percentLimited;

/**
 * Read the stored history; if it is missing or broken, it starts anew.
 * @param {string|null} text JSON from printer_jobs
 * @returns {any[]}
 */
function readLog(text) {
  return jsonOr(text || '[]', []);
}

/**
 * Nozzle that is printing right now (otherwise the first).
 * @param {any} summary summary of the printer report (printer-state.js summarize)
 * @returns {any}
 */
const activeNozzle = (summary) => (summary.nozzles || []).find((n) => n.active) || (summary.nozzles || [])[0];

/** Entries of slots, without the markers. @param {any[]} log @returns {any[]} */
const slotsOf = (log) => log.filter((entry) => !MARKERS.includes(entry[1]));

/** The printer's names of a slot of the app. @param {any[]} log @param {string} place "unit:slot" @returns {string[]} */
const keysAt = (log, place) => log.filter((entry) => entry[1] === PLACE && entry[MARK_PLACE] === place).map((entry) => entry[MARK_KEY]);
/** Note which slot of the app the printer means with its key. @param {any[]} log @param {{ key: string, place: string|null }} now @returns {void} */
function markPlace(log, { key, place }) {
  if (place && !keysAt(log, place).includes(key)) log.push([0, PLACE, null, key, place]);
}

/**
 * What the print has printed with from a slot of the app it is not printing from now.
 * @param {any[]} log
 * @param {string} place "unit:slot"
 * @returns {{ key: string, spool: number }|null}
 */
export function fedFrom(log, place) {
  const keys = keysAt(log, place), slots = slotsOf(log);
  if (keys.includes(slots.at(-1)?.[1])) return null;
  const last = slots.findLast((entry) => keys.includes(entry[1]) && entry[2]);
  return last ? { key: last[1], spool: last[2] } : null;
}

/**
 * The spool was in the slot from the start: every entry of the slot counts for it.
 * @param {any[]} log
 * @param {string} place "unit:slot"
 * @param {number} spool right spool
 * @param {number|null} percent
 * @returns {number|null} spool booked wrongly until now
 */
export function countFromStart(log, place, spool, percent) {
  const fed = fedFrom(log, place);
  if (!fed || fed.spool === spool) return null;
  for (const entry of slotsOf(log)) if (entry[1] === fed.key && entry[2] === fed.spool) entry[2] = spool;
  log.push([clampPercent(percent), FIX, null, fed.spool, spool]);
  return fed.spool;
}

/**
 * Did the user only correct which spool is in the AMS slot printed from? Not on the external holder, not after a pause or an unwatched time.
 * @param {any[]} log
 * @param {any[]|undefined} last latest slot entry
 * @param {{ key: string, spool: number|null, ext?: boolean }} now
 * @returns {boolean}
 */
function isCorrection(log, last, { key, spool, ext }) {
  if (ext || !spool || !last || last[1] !== key || !last[2]) return false;
  return last[PAUSED_AT] === undefined && !log.some((entry) => entry[1] === UNSEEN);
}

/**
 * Put the right spool into every entry of this slot back to its last pause.
 * @param {any[]} log
 * @param {any[]} last latest slot entry
 * @param {number} spool right spool
 * @returns {void}
 */
function replaceSpool(log, last, spool) {
  const [, key, wrong] = last;
  for (const entry of slotsOf(log).reverse().filter((e) => e[1] === key)) {
    if (entry[2] !== wrong || entry[PAUSED_AT] !== undefined) return;
    entry[2] = spool;
  }
}

/**
 * A change after a pause counts from the pause, on the external holder only if the filament ran out.
 * @param {any[]|undefined} last latest slot entry
 * @param {{ key: string, ext?: boolean }} now
 * @param {number} percent
 * @returns {number}
 */
function startOf(last, { key, ext }, percent) {
  const paused = last && last[1] === key && last[PAUSED_AT] !== undefined && (!ext || last[RAN_OUT]);
  return paused ? last[PAUSED_AT] : percent;
}

/**
 * Note at which progress the printer paused, and if it did so because the filament ran out.
 * @param {any[]} log
 * @param {any} raw printer report
 * @param {number} at progress
 * @returns {boolean} something changed
 */
function markPause(log, raw, at) {
  const print = raw.print || {}, last = log.findLast((entry) => entry[2]);
  if (!last || last[RAN_OUT]) return false;
  const out = Number(print.stg_cur ?? print.mc_print_sub_stage) === STAGE_RUNOUT;
  if (!out && last[PAUSED_AT] === at) return false;
  last[RAN_OUT] = out ? 1 : 0;
  last[PAUSED_AT] = at;
  return true;
}
/**
 * Note that the print was not watched all the time (started late, restart, no connection): a pause may have gone unnoticed.
 * @param {any[]} log
 * @param {number} at progress
 * @returns {boolean} something changed
 */
function markUnseen(log, at) {
  if (log.some((entry) => entry[1] === UNSEEN) || (!slotsOf(log).length && !(at > AT_START_PCT))) return false;
  log.push([at, UNSEEN, null]);
  return true;
}

/** Slot in the AMS the nozzle is printing from right now. @param {any} summary @param {{ ams: number, slot: number }} loaded @returns {any} */
function trayInAms(summary, loaded) {
  const unit = (summary.ams || []).find((a) => a.id === loaded.ams) || { trays: [] };
  return unit.trays.find((t) => t.slot === loaded.slot);
}
/**
 * Is there something new: another slot, or another spool in the slot printed from (swapped during the print)?
 * @param {any[]|undefined} last latest slot entry
 * @param {string} key "nozzle:AMS:slot"
 * @param {number|null} spool spool in the slot
 * @returns {boolean}
 */
const changed = (last, key, spool) => !last || last[1] !== key || (spool !== null && spool !== last[2]);
/** Over the limit only spools not seen yet are still noted. @param {any[]} log @param {number|null} spool @returns {boolean} */
const full = (log, spool) => log.length >= MAX_LOG_ENTRIES && log.some((entry) => entry[2] === spool);

/** The history with the spools in the chosen slots; null = it already says so. @param {any[]} log @param {number[]} spools @returns {any[]|null} */
function withChosen(log, spools) {
  const before = log.find((entry) => entry[1] === CHOSEN);
  if (JSON.stringify(before?.[MARK_KEY] ?? []) === JSON.stringify(spools)) return null;
  return [[0, CHOSEN, null, spools], ...log.filter((entry) => entry !== before)];
}

/**
 * History of color and slot per job.
 * @param {object} ctx
 * @param {import('../core/types.js').Db} ctx.db
 * @param {(pid: number) => object[]} ctx.unitsOf AMS units of a printer
 * @param {(ams: object[], pid?: number) => Map<number, object>} ctx.amsToApp AMS of the printer -> unit in the app
 * @param {(table: string, id: number) => any} ctx.getRow
 * @param {(spool: object) => string} ctx.spoolLabel
 * @param {(jobId: number, kind: string, title: string, text?: string|null) => void} ctx.jobEvent
 * @param {(fn: Function) => any} ctx.transaction
 * @returns {{ logJobColor: Function, logJobTray: Function, logChosen: Function, logPause: Function, logUnseen: Function }}
 */
export function createOrderHistory({ db, unitsOf, amsToApp, getRow, spoolLabel, jobEvent, transaction }) {
  /** The report as the printer's entry reads it (units its model cannot carry are left out). @param {any} raw @param {number} pid @returns {any} */
  const summaryOf = (raw, pid) => summarize(raw, (getRow('printers', pid) || {}).model);
  /**
   * Color of the spool being printed from right now.
   * @param {any} raw printer report
   * @param {number} pid printer
   * @returns {string|null} "#rrggbb"
   */
  function activeColor(raw, pid) {
    const summary = summaryOf(raw, pid);
    const nozzle = activeNozzle(summary);
    if (!nozzle || !nozzle.loaded) return null;
    const tray = nozzle.loaded.ext ? (summary.ext || []).find((t) => !t.empty) : trayInAms(summary, nozzle.loaded);
    return tray && tray.color ? tray.color : null;
  }
  /**
   * Remember the color of the currently printing spool on every change: [[percent, "#rrggbb"], ...] for the print animation.
   * @param {any} job row from printer_jobs
   * @param {any} raw printer report
   * @param {number|null} percent
   * @returns {void}
   */
  function logJobColor(job, raw, percent) {
    let color;
    try { color = activeColor(raw, job.printer_id); } catch { return; }
    if (!color) return;
    const log = readLog(job.color_log);
    if (log.length && log[log.length - 1][1] === color) return;
    if (log.length >= MAX_LOG_ENTRIES) return;
    log.push([clampPercent(percent), color]);
    db.prepare('UPDATE printer_jobs SET color_log = ? WHERE id = ?').run(JSON.stringify(log), job.id);
  }
  /**
   * Slot of the app being printed from and the spool in it (for the switch to a spool of the same type).
   * @param {any} summary
   * @param {number} pid printer
   * @param {{ ext?: boolean, ams: number, slot: number }} loaded
   * @returns {{ row: any|null, place: string|null }} row from spools; place "unit:slot"
   */
  function spoolAtPrinterTray(summary, pid, loaded) {
    const { unit, slot } = loaded.ext ? externalTray(pid, loaded) : amsTray(summary, pid, loaded);
    if (!unit) return { row: null, place: null };
    const row = db.prepare("SELECT * FROM spools WHERE ams_unit_id = ? AND ams_slot = ? AND status <> 'empty'").get(unit.id, slot);
    return { row: row || null, place: `${unit.id}:${slot}` };
  }
  /**
   * External holder: the printer's "external" unit; Bambu counts it from 254 (254 = slot 1).
   * @param {number} pid
   * @param {{ ams: number }} loaded
   * @returns {{ unit: any, slot: number }}
   */
  function externalTray(pid, loaded) {
    const unit = unitsOf(pid).find((u) => /extern/i.test(u.type || '') || /extern/i.test(u.name || ''));
    return { unit, slot: Math.max(1, loaded.ams - EXTERNAL_TRAY_BASE) };
  }
  /**
   * AMS slot; a unit with only one slot (AMS HT) always has slot 1.
   * @param {any} summary
   * @param {number} pid
   * @param {{ ams: number, slot: number }} loaded
   * @returns {{ unit: any, slot: number }}
   */
  function amsTray(summary, pid, loaded) {
    const unit = amsToApp(summary.ams || [], pid).get(loaded.ams) || null;
    const ams = (summary.ams || []).find((x) => x.id === loaded.ams);
    return { unit, slot: ams && ams.trays.length === 1 ? 1 : loaded.slot };
  }
  /**
   * The slot the printer prints from and the spool the app has there.
   * @param {any} raw
   * @param {number} pid
   * @returns {{ key: string, spool: number|null, ext?: boolean, place: string|null }|null}
   */
  function printingFrom(raw, pid) {
    let summary;
    try { summary = summaryOf(raw, pid); } catch { return null; }
    const nozzle = activeNozzle(summary);
    if (!nozzle || !nozzle.loaded) return null;
    const { row, place } = spoolAtPrinterTray(summary, pid, nozzle.loaded);
    return { key: `${nozzle.id}:${nozzle.loaded.ams}:${nozzle.loaded.slot}`, spool: row ? row.id : null, ext: nozzle.loaded.ext, place };
  }
  /**
   * Remember slot and spool on every change.
   * @param {any} job row from printer_jobs
   * @param {any} raw printer report
   * @param {number|null} percent
   * @param {number} pid printer
   * @returns {boolean} true = the printer has just named another spool
   */
  function logJobTray(job, raw, percent, pid) {
    const now = printingFrom(raw, pid);
    if (!now) return false;
    const log = readLog(job.tray_log), last = slotsOf(log).at(-1);
    if (!changed(last, now.key, now.spool) || full(log, now.spool)) return false;
    // one transaction: the timeline line of a correction and the history that stops it from being told again
    transaction(() => {
      if (isCorrection(log, last, now)) correct(job, log, last, { to: now.spool, percent: clampPercent(percent) });
      else log.push([startOf(last, now, clampPercent(percent)), now.key, now.spool]);
      markPlace(log, now);
      save(job, log);
    });
    return !!now.spool;
  }
  /**
   * Remember the spools in the slots chosen when the print was sent. Until the print is booked, a later report replaces an earlier one.
   * @param {any} job row from printer_jobs
   * @param {any} raw printer report
   * @param {number} pid printer
   * @returns {boolean} true = the printer has just named other spools
   */
  function logChosen(job, raw, pid) {
    const trays = job.print_id ? [] : chosenTrays(raw.print);
    if (!trays.some(Boolean)) return false;
    const summary = summaryOf(raw, pid);
    const spools = trays.map((tray) => (tray ? spoolAtPrinterTray(summary, pid, tray).row?.id || 0 : 0));
    const log = withChosen(readLog(job.tray_log), spools);
    if (!log) return false;
    save(job, log);
    return spools.some(Boolean);
  }
  /** The assignment was wrong: the whole print counts for the right spool. @param {any} job @param {any[]} log @param {any[]} last @param {any} fix */
  function correct(job, log, last, { to, percent }) {
    const from = last[2];
    replaceSpool(log, last, to);
    log.push([percent, FIX, null, from, to]);
    const book = { getRow, spoolLabel }, right = spoolName(book, to);
    jobEvent(job.id, 'info', 'Rolle korrigiert', `Im Fach steht jetzt ${right} statt ${spoolName(book, from)}. `
      + `Der Drucker hat nicht pausiert, darum zählt der ganze Druck für ${right}.`);
  }
  /** The printer paused. @param {any} job @param {any} raw @param {number|null} percent @returns {void} */
  function logPause(job, raw, percent) {
    const log = readLog(job.tray_log);
    if (markPause(log, raw, clampPercent(percent ?? job.percent))) save(job, log);
  }
  /** The app has not watched the print all the time. @param {any} job @param {number|null} percent @returns {void} */
  function logUnseen(job, percent) {
    const log = readLog(job.tray_log);
    if (markUnseen(log, clampPercent(percent))) save(job, log);
  }
  /** @param {any} job @param {any[]} log @returns {void} */
  function save(job, log) {
    job.tray_log = JSON.stringify(log);
    db.prepare('UPDATE printer_jobs SET tray_log = ? WHERE id = ?').run(job.tray_log, job.id);
  }
  return { logJobColor, logJobTray, logChosen, logPause, logUnseen };
}
