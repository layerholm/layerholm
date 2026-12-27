// Hotend detection (function "hotend_detect"): if a Bambu printer (H2C) reports the serial numbers of its hotends
// (device.nozzle, see lib/printers/bambu-nozzles.js), a registered hotend with the same serial number (hotends.serial) automatically gets
// printer, slot (tool index), changer and compartment.
//  - Hotend on the head: slot of the extruder; if the changer sits on this extruder, it stays "in changer" and keeps its compartment
//    (the empty compartment if unambiguous, otherwise the registered one).
//  - Hotend in changer compartment n: slot of the changer extruder, changer on, compartment n.
//  - Status stock becomes installed (otherwise the booking suggestion would not offer it); defective/retired stays.
// What the user changed by hand wins over the report (lib/printers/hotend-hold.js); the app asks later (hotends.missing = 'reported').
// Never two installed hotends on one place: whoever the printer's hotend replaces loses its place.
// Writes only on a change; checks only when the nozzle data changed, otherwise at most once a minute
// (so a serial number just entered also takes effect). Unknown serial numbers are never created by the app itself; the
// live view offers "create as new hotend".
//
// Replaced: if the printer no longer reports a registered hotend (with serial number, installed on this printer) and at its
// slot or in its compartment another one now sits, detection sets hotends.missing = 'open'. The app then asks
// "... is no longer in the printer, where did it go?" (to stock / defective / disposed / later); it only changes on an answer.
// No replacement: printer off (no report), slot empty, move between compartment and head (the hotend is still reported).
// If the hotend shows up again, the question disappears. "Later" = 'later': only in the hotend list from then on, not asked again.
import { monoMs } from '../util/clock.js';
import { HttpError, mustExist } from '../http/http-error.js';
import { acceptValue } from '../core/legacy-values.js';
import { usedHotends, hotendShort, changerCompartments, shelfHeads, CHANGER_FIRST_ID, CHANGER_EXTRUDER } from './bambu-nozzles.js';
import { toolFromPrinterId } from './hotend-slot.js';
import { putAway, occupantsOf, WHEREABOUTS } from './hotend-place.js';
import { createHotendHolds } from './hotend-hold.js';

/** @typedef {import('../core/types.js').Db} Db */
/** @typedef {import('../core/types.js').DbRow} DbRow */
/**
 * A hotend reported by the printer with the slot it belongs to.
 * @typedef {{ sn: string, diameter: number|null, type: string|null, flow: string|null, material: string|null, runtime_h: number|null,
 *   tool_slot: number, changer: 0|1, compartment: number|null, at_head: boolean }} ReportedHotend
 */

/** also compare again this often without changed nozzle data (a serial number just entered then takes effect) */
const NEW_CHECK_MS = 60 * 1000;

/** Serial number as in hotends.serial (uppercase, without spaces and hyphens, cf. cleanSerial in lib/db/tables.js). @type {(sn: unknown) => string} */
export const seriesNorm = (sn) => String(sn || '').toUpperCase().replace(/[\s-]/g, '');

/**
 * Slot of a reported hotend: in the changer compartment or on the extruder.
 * @param {string|undefined} model printer model
 * @param {number} id id in device.nozzle.info
 * @param {boolean} withChanger does the printer report a changer?
 * @param {number|null} headCompartment compartment of the hotend on the head (if unambiguous)
 * @returns {{ tool_slot: number, changer: 0|1, compartment: number|null, at_head: boolean }}
 */
function placeFrom(model, id, withChanger, headCompartment) {
  if (id >= CHANGER_FIRST_ID) return { tool_slot: toolFromPrinterId(model, CHANGER_EXTRUDER), changer: 1, compartment: id - CHANGER_FIRST_ID + 1, at_head: false };
  const imChanger = withChanger && id === CHANGER_EXTRUDER;
  return { tool_slot: toolFromPrinterId(model, id), changer: imChanger ? 1 : 0, compartment: imChanger ? headCompartment : null, at_head: true };
}

/**
 * Slot of a hotend of a tool changer (H3C, P3C): every head is a tool of its own, wherever it hangs right now (at_head: it is at its place).
 * @param {number} id id in device.nozzle.info
 * @param {number|null} inUse head in use (from 1), as far as it is clear
 * @returns {ReturnType<typeof placeFrom>|null} null = not clear which head it is
 */
function placeOfHead(id, inUse) {
  const head = id >= CHANGER_FIRST_ID ? id - CHANGER_FIRST_ID + 1 : inUse;
  return head === null ? null : { tool_slot: head - 1, changer: 0, compartment: null, at_head: true };
}

/**
 * All occupied hotends with a serial number that the printer reports, with their slot.
 * @param {string|undefined} model printer model (printers.model)
 * @param {Record<string, any>|null|undefined} nozzle device.nozzle
 * @returns {ReportedHotend[]}
 */
export function reportedHotends(model, nozzle) {
  const heads = shelfHeads(nozzle, model), compartments = changerCompartments(nozzle, model);
  const inUse = (heads.length ? heads : compartments).find((f) => f.at_head === true)?.compartment ?? null;
  const out = [];
  for (const [id, info] of usedHotends(nozzle)) {
    const short = hotendShort(info);
    if (!short || !short.sn || (id >= CHANGER_FIRST_ID && !heads.length && !compartments.length)) continue; // e.g. H2D: there is nothing from 16 on
    const place = heads.length ? placeOfHead(id, inUse) : placeFrom(model, id, compartments.length > 0, inUse);
    if (place) out.push({ ...short, sn: short.sn, ...place });
  }
  return out;
}

/**
 * Nozzles in use whose hotend has no serial number (no chip) get the name of the hotend entered at this place. On the head of a nozzle changer
 * that only works while the empty compartment is unambiguous; otherwise nobody knows which one is on the head, and there is no name.
 * @param {Db} db
 * @param {{ id: number, model?: string }} printer
 * @param {Record<string, any>[]} nozzles nozzles of the live state (id, hotend)
 * @param {{ compartment: number, at_head: boolean|null }[]} [compartments] nozzle changer of the live state
 * @param {{ compartment: number, at_head: boolean|null }[]} [heads] print heads of a tool changer
 * @returns {Record<string, any>[]}
 */
export function nozzlesWithNames(db, printer, nozzles, compartments = [], heads = []) {
  const inUse = (heads.length ? heads : compartments).find((f) => f.at_head === true)?.compartment ?? null;
  return nozzles.map((z) => {
    if (!z.hotend || z.hotend.sn) return z;
    const place = heads.length ? placeOfHead(z.id, inUse) : placeFrom(printer.model, z.id, compartments.length > 0, inUse);
    if (!place) return z;
    const there = occupantsOf(db, { printer_id: printer.id, tool_slot: place.tool_slot, changer: place.changer, slot_compartment: place.compartment });
    return there.length === 1 ? { ...z, hotend: { ...z.hotend, entered_name: there[0].name } } : z;
  });
}

/** same value in the database? (null and undefined count as equal) @type {(a: unknown, b: unknown) => boolean} */
const same = (a, b) => (a ?? null) === (b ?? null);

/**
 * What to change on the registered hotend so that it matches the reported slot (null = nothing).
 * @param {DbRow} row hotend from the database
 * @param {ReportedHotend} expected reported slot
 * @param {number} printerId printer that reports it
 * @returns {Record<string, any>|null} changed columns
 */
export function hotendChange(row, expected, printerId) {
  /** @type {Record<string, any>} */
  const fresh = {
    printer_id: printerId, tool_slot: expected.tool_slot, changer: expected.changer,
    slot_compartment: expected.changer ? (expected.compartment ?? row.slot_compartment ?? null) : null,
  };
  if (row.status === 'stock') fresh.status = 'installed';
  const diff = Object.fromEntries(Object.entries(fresh).filter(([k, v]) => !same(row[k], v)));
  return Object.keys(diff).length ? diff : null;
}

/**
 * Does the reported hotend sit where the registered one should be? On the head without changer: same slot; in the changer:
 * same slot and same compartment (also the hotend on the head if its compartment is unambiguous). Without a registered compartment: never.
 * @param {DbRow} row registered hotend
 * @param {ReportedHotend} h reported hotend
 * @returns {boolean}
 */
function isSamePlace(row, h) {
  if (row.tool_slot !== h.tool_slot) return false;
  if (!row.changer) return h.changer === 0 && h.at_head;
  return row.slot_compartment !== null && row.slot_compartment !== undefined && h.changer === 1 && h.compartment === row.slot_compartment;
}

/**
 * Registered hotends that the printer no longer reports and at whose slot/compartment another hotend now sits.
 * A hotend that only moves between compartment and head is still reported and is therefore never included.
 * @param {DbRow[]} rows installed hotends of this printer with serial number and slot
 * @param {ReportedHotend[]} list what the printer reports right now
 * @returns {DbRow[]}
 */
export function replacedHotends(rows, list) {
  if (!list.length) return [];
  const reported = new Set(list.map((h) => seriesNorm(h.sn)));
  return rows.filter((row) => row.serial && !reported.has(seriesNorm(row.serial))
    && list.some((h) => seriesNorm(h.sn) !== seriesNorm(row.serial) && isSamePlace(row, h)));
}

/** Has the printer put another hotend at the place the row claims? Then the hand entry is refuted. @param {DbRow} row @param {ReportedHotend[]} list */
const refuted = (row, list) => row.status === 'installed' && list.some((h) => seriesNorm(h.sn) !== seriesNorm(row.serial) && isSamePlace(row, h));

/**
 * Write what the printer reports onto the registered hotends, except where someone changed them by hand.
 * @param {Db} db
 * @returns {{ holds: ReturnType<typeof createHotendHolds>, assign: (pid: number, list: ReportedHotend[]) => number,
 *   held: (list: ReportedHotend[]) => Set<string>, hotendFor: (sn: string) => DbRow|undefined, inside: (row: DbRow) => void }}
 */
function createAssignment(db) {
  const holds = createHotendHolds(db);
  /** Registered hotend for a serial number (the oldest if there are duplicates). @param {string} sn @returns {DbRow|undefined} */
  const hotendFor = (sn) => db.prepare('SELECT * FROM hotends WHERE serial = ? ORDER BY id LIMIT 1').get(seriesNorm(sn));

  /** Serial numbers whose hand entry the report would undo. @param {ReportedHotend[]} list @returns {Set<string>} */
  function held(list) {
    const rows = list.flatMap((h) => hotendFor(h.sn) ?? []);
    return new Set(rows.filter((row) => holds.changedByHand(row.serial, row) && !refuted(row, list)).map((row) => row.serial));
  }

  /** Update the columns of a hotend. @param {number} id @param {Record<string, any>} diff @returns {void} */
  function update(id, diff) {
    const columns = Object.keys(diff);
    db.prepare(`UPDATE hotends SET ${columns.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...columns.map((k) => diff[k]), id);
  }

  /**
   * Whoever sits where the reported hotend goes and is not reported any more loses its place and gets the question.
   * @param {DbRow} target hotend as it will be
   * @param {Set<string>} seen reported serial numbers
   * @returns {void}
   */
  function vacate(target, seen) {
    if (target.status !== 'installed') return;
    for (const other of occupantsOf(db, target, target.id).filter((o) => !seen.has(seriesNorm(o.serial)))) {
      update(other.id, { tool_slot: null, changer: 0, slot_compartment: null, missing: 'open' });
      if (other.serial) holds.drop(other.serial);
    }
  }

  /** The hand entry stays; ask when it has gone on for too long. @param {number} pid @param {DbRow} row @param {ReportedHotend} expected */
  function keepHeld(pid, row, expected) {
    const { tool_slot, changer, compartment } = expected;
    if (holds.hold(row.serial, pid, { tool_slot, changer, compartment }) && !row.missing) update(row.id, { missing: 'reported' });
  }

  /** Bring one reported hotend up to date. @param {number} pid @param {ReportedHotend} expected @param {Set<string>} seen @param {Set<string>} byHand */
  function one(pid, expected, seen, byHand) {
    const row = hotendFor(expected.sn);
    if (!row) return 0;
    const diff = hotendChange(row, expected, pid);
    if (diff && byHand.has(row.serial)) { keepHeld(pid, row, expected); return 0; }
    if (row.missing === 'reported') update(row.id, { missing: null });
    if (diff) { vacate({ ...row, ...diff }, seen); update(row.id, diff); }
    holds.applied(row.serial, pid, { ...row, ...diff });
    return diff ? 1 : 0;
  }

  /**
   * Assign reported hotends to the registered ones; writes only changes.
   * @param {number} pid
   * @param {ReportedHotend[]} list
   * @returns {number} number of hotends that were changed
   */
  function assign(pid, list) {
    const seen = new Set(list.map((h) => seriesNorm(h.sn))), byHand = held(list);
    for (const sn of holds.release(pid, list.map((h) => ({ ...h, sn: seriesNorm(h.sn) })))) {
      db.prepare("UPDATE hotends SET missing = NULL WHERE serial = ? AND missing = 'reported'").run(sn);
    }
    return list.reduce((changed, expected) => changed + one(pid, expected, seen, byHand), 0);
  }

  /** "It is in the printer": back to the reported place; whoever the app has there goes to stock. @param {DbRow} row @returns {void} */
  function inside(row) {
    const { pid, at } = holds.get(row.serial);
    const place = { printer_id: pid, tool_slot: at.tool_slot, changer: at.changer,
      slot_compartment: at.changer ? (at.compartment ?? row.slot_compartment ?? null) : null };
    for (const other of occupantsOf(db, place, row.id)) putAway(db, other, 'stock');
    update(row.id, { ...place, status: 'installed', retired_at: null, missing: null });
    holds.applied(row.serial, pid, /** @type {DbRow} */ (db.prepare('SELECT * FROM hotends WHERE id = ?').get(row.id)));
  }

  return { holds, assign, held, hotendFor, inside };
}

/**
 * Hotend detection per printer (state in memory only).
 * @param {{ db: Db, functionAn: (key: string) => boolean, log?: Console }} deps
 * @returns {{ report: (pid: number, model: string|undefined, raw: Record<string, any>|null|undefined) => number,
 *   known: (sns: string[]) => Record<string, { id: number, name: string }>, entered: (pid: number) => Record<string, DbRow|null>,
 *   reported: () => Array<ReportedHotend & { printer_id: number }>,
 *   questions: (pid?: number|null, withLater?: boolean) => DbRow[], answer: (id: number, reply: string) => DbRow }}
 */
export function createHotendDetection({ db, functionAn, log = console }) {
  /** @type {Map<number, { sig: string, checkedAt: number }>} */
  const last = new Map();
  /** @type {Map<number, ReportedHotend[]>} */
  const state = new Map();

  const { holds, assign, held, hotendFor, inside } = createAssignment(db);

  /**
   * New report of a printer (merged state): compare again on changed nozzle data or after a minute.
   * @param {number} pid
   * @param {string|undefined} model
   * @param {Record<string, any>|null|undefined} raw raw data (Bambu format)
   * @returns {number} changed hotends
   */
  function report(pid, model, raw) {
    const nozzle = raw && raw.print && raw.print.device && raw.print.device.nozzle;
    if (!nozzle || typeof nozzle !== 'object' || !functionAn('hotend_detect')) return 0;
    const sig = JSON.stringify([model, nozzle.exist, nozzle.info]), now = monoMs();
    const old = last.get(pid);
    if (old && old.sig === sig && now - old.checkedAt < NEW_CHECK_MS) return 0;
    last.set(pid, { sig, checkedAt: now });
    const list = reportedHotends(model, nozzle);
    state.set(pid, list);
    try {
      const byHand = held(list);
      questionsSync(pid, list.filter((h) => !byHand.has(seriesNorm(h.sn))));
      return assign(pid, list);
    } catch (e) { log.error('Hotend-Erkennung:', e); return 0; }
  }

  /**
   * Compare the "where did it go?" questions: replaced hotends get missing = 'open' (only once), hotends reported again lose the question.
   * @param {number} pid
   * @param {ReportedHotend[]} list
   * @returns {void}
   */
  function questionsSync(pid, list) {
    const rows = db.prepare("SELECT * FROM hotends WHERE printer_id = ? AND status = 'installed' AND serial IS NOT NULL AND tool_slot IS NOT NULL").all(pid);
    for (const row of replacedHotends(rows, list)) {
      if (!row.missing) db.prepare("UPDATE hotends SET missing = 'open' WHERE id = ?").run(row.id);
    }
    const back = new Set(list.map((h) => seriesNorm(h.sn)));
    for (const row of db.prepare("SELECT id, serial FROM hotends WHERE missing IS NOT NULL AND missing <> 'reported'").all()) {
      if (back.has(seriesNorm(row.serial))) db.prepare('UPDATE hotends SET missing = NULL WHERE id = ?').run(row.id);
    }
  }

  /**
   * Open questions: "where did it go?" (installed) and "the printer still reports it" (changed by hand, missing = 'reported').
   * @param {number|null} [pid] only this printer (without: all)
   * @param {boolean} [withLater] also those answered with "later" (hotend list)
   * @returns {DbRow[]}
   */
  function questions(pid = null, withLater = false) {
    if (!functionAn('hotend_detect')) return [];
    const states = withLater ? ['open', 'later'] : ['open'];
    return db.prepare(`SELECT id, name, size, serial, status, printer_id, tool_slot, changer, slot_compartment, missing FROM hotends
      WHERE missing IS NOT NULL ORDER BY id`).all()
      .map((h) => (h.missing === 'reported' ? { ...h, printer_id: holds.get(h.serial)?.pid ?? h.printer_id } : h))
      .filter((h) => (h.missing === 'reported' || (h.status === 'installed' && states.includes(h.missing))) && (pid === null || h.printer_id === pid));
  }

  /** Answer to "the printer still reports it": it is in there, or the entry is right. @param {DbRow} row @param {string} reply */
  function answerReported(row, reply) {
    if (reply === 'inside' && holds.get(row.serial)?.at) return inside(row);
    if (reply !== 'kept') throw new HttpError(400, 'Antwort: inside oder kept');
    holds.keep(row.serial);
    db.prepare('UPDATE hotends SET missing = NULL WHERE id = ?').run(row.id);
  }

  /**
   * Answer to "where did it go?": to stock (printer, slot, compartment cleared), defective or disposed (slot/compartment cleared, date retired)
   * or later (question only in the hotend list). For "the printer still reports it": inside or kept.
   * @param {number} id hotend
   * @param {string} rawReply answer key (see WHEREABOUTS, plus "later", "inside", "kept"); the old German words are accepted too
   * @returns {DbRow} hotend afterwards
   * @throws {HttpError} 400 on an unknown answer, 404 without an open question
   */
  function answer(id, rawReply) {
    const reply = acceptValue('hotend.answer', rawReply);
    if (!['later', 'inside', 'kept'].includes(reply) && !WHEREABOUTS[reply]) throw new HttpError(400, 'Antwort: stock, defective, discarded oder later');
    const row = mustExist(db.prepare('SELECT * FROM hotends WHERE id = ? AND missing IS NOT NULL').get(id), 'Zu diesem Hotend gibt es keine offene Frage');
    if (row.missing === 'reported') answerReported(row, reply);
    else if (reply === 'later') db.prepare("UPDATE hotends SET missing = 'later' WHERE id = ?").run(id);
    else if (WHEREABOUTS[reply]) putAway(db, row, reply);
    else throw new HttpError(400, 'Antwort: stock, defective, discarded oder later');
    return /** @type {DbRow} */ (db.prepare('SELECT * FROM hotends WHERE id = ?').get(id));
  }

  /**
   * Registered hotends for reported serial numbers (for "create as new hotend", only for unknown ones).
   * @param {string[]} sns
   * @returns {Record<string, { id: number, name: string }>} serial number as reported -> hotend
   */
  function known(sns) {
    /** @type {Record<string, { id: number, name: string }>} */
    const out = {};
    for (const sn of sns) {
      const row = sn ? hotendFor(sn) : null;
      if (row) out[sn] = { id: row.id, name: row.name };
    }
    return out;
  }

  /**
   * Hotends the printer still reports although someone entered another one by hand: what the app has at that place.
   * @param {number} pid
   * @returns {Record<string, DbRow|null>} serial number as reported -> hotend entered there (null = none)
   */
  function entered(pid) {
    const list = state.get(pid) || [], byHand = held(list);
    /** @type {Record<string, DbRow|null>} */
    const out = {};
    for (const h of list) {
      const row = hotendFor(h.sn);
      if (!row || !byHand.has(row.serial) || !hotendChange(row, h, pid)) continue;
      // compartment not clear from the report (several are empty): the one it had before the change
      const compartment = h.changer ? h.compartment ?? holds.get(row.serial)?.row?.slot_compartment ?? null : null;
      if (h.changer && compartment === null) continue;
      const place = { printer_id: pid, tool_slot: h.tool_slot, changer: h.changer, slot_compartment: compartment };
      const other = occupantsOf(db, place, row.id)[0];
      out[h.sn] = other ? { id: other.id, name: other.name, size: other.size, nozzle_type: other.nozzle_type, flow: other.flow } : null;
    }
    return out;
  }

  return { report, known, entered, reported: () => [...state].flatMap(([pid, list]) => list.map((h) => ({ ...h, printer_id: pid }))), questions, answer:
    answer };
}
