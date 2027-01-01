// Core › AMS: occupy slots and detect drying in the AMS (see lib/core/core.js).
import { monoMs } from '../util/clock.js';
import { slotLabel } from '../db/slot-place.js';
import { airtightClose } from './airtight.js';
import { summarize as summarizePrinter } from '../printers/printer-state.js';
import { MS_PER_MINUTE } from '../util/time-units.js';
import { mustExist } from '../http/http-error.js';
import { strictChoice } from '../core/input-values.js';
import { createAmsHoldStore } from './ams-manual-hold.js';
import { fedSpool, countsFromStart } from '../printing/slot-question.js';
import { createDryRuns } from './ams-drying-runs.js';
import { zonedNow } from '../util/local-time.js';
import { multicolorNameNow } from '../core/terms.js';
import { plural } from '../util/util.js';

/**
 * The printer reports no target temperature of the AMS drying, only the temperature inside the unit: the log keeps the highest
 * one measured while it dried.
 * @param {Record<string, any>} rt runtime of the printer
 * @param {Record<string, any>} a unit of the report
 * @returns {void}
 */
function heatNote(rt, a) {
  if (a.temp == null) return;
  rt.dryingHeat ??= new Map();
  rt.dryingHeat.set(a.id, Math.max(rt.dryingHeat.get(a.id) ?? 0, a.temp));
}
/** Highest temperature of the drying that just ended, rounded (null = none reported). @param {Record<string, any>} rt @param {number} id @returns {number|null} */
function heatTake(rt, id) {
  const temp = rt.dryingHeat?.get(id);
  rt.dryingHeat?.delete(id);
  return temp == null ? null : Math.round(temp);
}
/**
 * What createAmsOccupancy registers in the core (areas see core in lib/core/core.js).
 * @typedef {object} CoreAmsOccupancy
 * @property {() => DbRow[]} getAms AMS units with their slots and the spools in them.
 * @property {(body: JsonBody, opts?: { auto?: boolean }) => { ok: boolean; replaced: number | null; }} loadSlot put a spool into an AMS slot
 *   (another spool in it is taken out); with auto = by the chip match, not by hand.
 * @property {import('./ams-manual-hold.js').HandStore} amsHandHalt slots changed by hand ("unit:slot"):
 *   the chip match leaves them alone until the printer reports a different chip.
 * @property {Map<number, number>} amsInserted spool → time (ms) since when it has been in its AMS slot (memory only; missing = there before the start).
 * @property {{ loadSlot: (body: JsonBody) => { ok: boolean; replaced: number | null; }, amsHandHalt: import('./ams-manual-hold.js').HandStore,
 *   unloadSlot: (body: JsonBody) => { ok: boolean; spool_id: number; } }} amsDeps what the chip match and the occupancy questions need (loadSlot there without manual swap).
 * @property {(body: JsonBody) => { ok: boolean; spool_id: number; }} unloadSlot take a spool out of an AMS slot.
 */
/** @typedef {import('../core/types.js').DbRow} DbRow */
/** @typedef {import('../core/types.js').JsonBody} JsonBody */
/** @typedef {import('../core/core.js').Core} Core */

/**
 * AMS slots of the app: which spool sits where, insert and take out a spool.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createAmsOccupancy(core) {
  const { ctx, db, getRow, HttpError, transaction, today } = core;
  const { featOn } = core.late; // created later
  const { amsHandHalt: amsHandHold, amsInserted, atInsert, atTake } = createAmsHoldStore(core.db);

  // ---------- AMS ----------
  /**
   * AMS units with their slots and the spools in them.
   * @returns {DbRow[]} per unit including slot_list [{ slot, spool }]
   */
  function getAms() {
    const units = db.prepare('SELECT * FROM ams_units ORDER BY sort, sortkey(name)').all();
    const spools = db.prepare("SELECT * FROM spools WHERE ams_unit_id IS NOT NULL AND status <> 'empty'").all();
    return units.map((u) => ({
      ...u,
      slot_list: Array.from({ length: u.slots }, (_, i) => ({ slot: i + 1, spool: spools.find((s) => s.ams_unit_id === u.id && s.ams_slot === i + 1) || null,
        fed_spool: fedSpool(db, u, i + 1) })),
    }));
  }

  /**
   * Take the spool out of the AMS slot: report empty or put it in a storage location.
   * @param {DbRow} spool
   * @param {string} action 'empty' = spool is empty, 'stock' or nothing = back to a storage location
   * @param {string|undefined} location new storage location (undefined = previous one)
   * @returns {void}
   */
  function removeFromSlot(spool, action, location) {
    if (strictChoice(action, ['stock', 'empty'], 'Rolle aus dem Fach') === 'empty') {
      db.prepare('UPDATE spools SET ams_unit_id = NULL, ams_slot = NULL, location = ? WHERE id = ?').run(spool.prev_location || null, spool.id);
      ctx.updateRecord('spools', spool.id, { status: 'empty' });
    } else {
      db.prepare('UPDATE spools SET ams_unit_id = NULL, ams_slot = NULL, location = ? WHERE id = ?')
        .run(location !== undefined ? (location || null) : (spool.prev_location || null), spool.id);
    }
  }

  /**
   * A lent spool goes into a slot only if somebody confirms it is back (lent_back) or the chip at the device shows it (chip).
   * @param {DbRow} spool
   * @param {boolean} back confirmed or proven
   * @returns {string|null} who had it, if the loan ends now
   * @throws {HttpError} 409 with lent = true: the app asks first
   */
  function loanEnding(spool, back) {
    if (!spool.lent_to || !featOn('lent')) return null;
    if (!back) throw Object.assign(new HttpError(409, `Laut App an ${spool.lent_to} verliehen. Ist sie zurück?`), { lent: true });
    return spool.lent_to;
  }

  /**
   * What the slot changes about a spool: it is out of the vacuum bag or wrap, and a loan that ends is taken off.
   * @param {DbRow} spool as it was before
   * @param {string|null} lent who had it (loanEnding)
   * @returns {void}
   */
  function spoolArrives(spool, lent) {
    if (lent) db.prepare('UPDATE spools SET lent_to = NULL, lent_at = NULL, lent_until = NULL WHERE id = ?').run(spool.id);
    if (spool.sealed) db.prepare('UPDATE spools SET sealed = 0, unpacked_at = ? WHERE id = ?').run(today(), spool.id);
    if (!spool.airtight_since) return;
    const c = airtightClose(spool, today());
    db.prepare('UPDATE spools SET airtight_since = NULL, airtight_days = ?, airtight_base = ? WHERE id = ?').run(c.airtight_days, c.airtight_base, spool.id);
  }

  /**
   * Put a spool into an AMS slot (another spool in it is taken out).
   * @param {JsonBody} body unit_id, slot, spool_id, old_action, old_location, printed ('from_start' = the spool was in the slot when the running
   *   print printed from it, see lib/printing/slot-question.js), lent_back = the lent spool is here again
   * @param {{ auto?: boolean, chip?: boolean }} [opts] auto = not a manual swap; chip = the chip at the device shows the spool is there
   * @returns {{ ok: boolean, replaced: number|null, lent_back?: string }}
   */
  function loadSlot(body, opts = {}) {
    const unit = mustExist(getRow('ams_units', Number(body.unit_id)), `${multicolorNameNow()} nicht gefunden`);
    const slot = Number(body.slot);
    if (!(slot >= 1 && slot <= unit.slots)) throw new HttpError(400, 'Dieses Fach gibt es nicht');
    const spool = getRow('spools', Number(body.spool_id));
    if (!spool || spool.status === 'empty') throw new HttpError(400, 'Rolle nicht verfügbar');
    const lent = loanEnding(spool, opts.chip || !!body.lent_back);
    return transaction(() => {
      const current = db.prepare("SELECT * FROM spools WHERE ams_unit_id = ? AND ams_slot = ? AND status <> 'empty'").get(unit.id, slot);
      if (current && current.id !== spool.id) removeFromSlot(current, body.old_action, body.old_location);
      const prev = spool.ams_unit_id ? spool.prev_location : spool.location;
      atInsert({ unit, slot, spool, current, auto: opts.auto });
      db.prepare('UPDATE spools SET ams_unit_id = ?, ams_slot = ?, location = ?, prev_location = ? WHERE id = ?')
        .run(unit.id, slot, slotLabel(unit.name, unit.slots, slot), prev || null, spool.id);
      if (body.printed === 'from_start') countsFromStart(core, unit, slot, spool.id);
      spoolArrives(spool, lent);
      return { ok: true, replaced: current && current.id !== spool.id ? current.id : null, ...(lent && { lent_back: lent }) };
    });
  }

  /**
   * Take a spool out of an AMS slot.
   * @param {JsonBody} body unit_id, slot, action, location
   * @returns {{ ok: boolean, spool_id: number }}
   */
  function unloadSlot(body) {
    const spool = mustExist(db.prepare("SELECT * FROM spools WHERE ams_unit_id = ? AND ams_slot = ? AND status <> 'empty'")
      .get(Number(body.unit_id), Number(body.slot)), 'Das Fach ist leer');
    transaction(() => removeFromSlot(spool, body.action, body.location));
    atTake(Number(body.unit_id), Number(body.slot), spool.id);
    return { ok: true, spool_id: spool.id };
  }

  /**  /** Like loadSlot, but not as a manual swap. @param {JsonBody} body @param {{ chip?: boolean }} [opts] @returns {ReturnType<typeof loadSlot>} */
  const loadSlotAuto = (body, opts) => loadSlot(body, { ...opts, auto: true });

  Object.assign(core, /** @satisfies {CoreAmsOccupancy} */ ({ getAms, loadSlot, unloadSlot, amsHandHalt: amsHandHold, amsInserted,
    amsDeps: { loadSlot: loadSlotAuto, amsHandHalt: amsHandHold, unloadSlot } }));
}

/**
 * @typedef {{ a: Record<string, any>, wh: number|null, temp: number|null, min: number, since: number, total: number, startRolls: Set<number>,
 *   unseen?: { over: boolean, counts: boolean, date: string } }} DriedRun a finished drying: printer AMS, power, minutes, start, spools of the start;
 *   unseen = its end was not seen
 */
/**
 * Why a spool is not recorded as dried after drying (run 10, f10-11: "only 95 of 100 min." sounded contradictory to the rule
 * "at least 90 %", although the spool was not in the slot at the start).
 * @param {boolean} atStart whether the spool was already in the slot when drying began
 * @param {number} minInCompartment minutes it was in the slot
 * @param {number} minTotal minutes the drying lasted
 * @returns {string}
 */
export function dryingNotEntered(atStart, minInCompartment, minTotal) {
  return atStart
    ? `nur ${minInCompartment} von ${minTotal} Min. im Fach (mindestens 90 % nötig), nicht eingetragen`
    : `lag beim Start des Trocknens nicht im Fach (später eingelegt oder getauscht), nicht eingetragen`;
}
/**
 * What createAmsDrying registers in the core (areas see core in lib/core/core.js).
 * @typedef {object} CoreAmsDrying
 * @property {(raw: object, rt: object) => void} trackDrying AMS drying: afterwards all spools of this unit get “last dried” = today.
 */
/**
 * Detect AMS drying: afterwards all spools of the unit get "last dried" = today.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createAmsDrying(core) {
  const { today, db, getRow, fmtDur, dryLogAdd, amsToApp, notify, amsInserted, spoolLabel } = core;
  const { dryStart, dryEnd, kwhTxt } = core.late; // parts that are created later: looked up at call time

  // ---------- AMS drying: afterwards all spools of this unit get “last dried” = today ----------
  // per printer: printer AMS number → start (ms) in rt.dryingSince; stored as well, so that a restart does not lose it (ams-drying-runs.js)
  // counts only from 20 minutes of drying (briefly tapped and cancelled = not dried); changeable via environment (tests)
  /** Minimum duration from which drying in the AMS counts (environment variable DRY_MIN_MINUTES, otherwise 20 minutes), in ms. @returns {number} */
  const dryMinMs = () => Number(process.env.DRY_MIN_MINUTES ?? 20) * MS_PER_MINUTE;
  /** Share of the drying time a spool must have been in the slot to count as dried. */
  const DRY_SHARE_MIN = 0.9;
  /**
   * Spools now in the unit (for the marker at the start of drying).
   * @param {{ slot_list?: { spool: DbRow|null }[] }|undefined} unit app unit
   * @returns {number[]} spool IDs
   */
  const spoolIdsIn = (unit) => ((unit && unit.slot_list) || []).flatMap((x) => (x.spool ? [Number(x.spool.id)] : []));
  const runs = createDryRuns(db, dryMinMs);
  /**
   * The drying of a unit has ended in front of the app.
   * @param {Record<string, any>} a unit of the report
   * @param {import('../core/core.js').PrinterRuntime} rt
   * @returns {DriedRun|null} the finished run, null if it was too short
   */
  function endRun(a, rt) {
    const since = /** @type {number} */ (rt.dryingSince.get(a.id));
    rt.dryingSince.delete(a.id);
    runs.drop(rt, a);
    const wh = dryEnd(a, rt.pid);
    const total = monoMs() - since;
    const startRolls = (rt.dryingRolls && rt.dryingRolls.get(a.id)) || new Set();
    if (rt.dryingRolls) rt.dryingRolls.delete(a.id);
    const temp = heatTake(rt, a.id);
    return total >= dryMinMs() ? { a, wh, temp, min: Math.round(total / MS_PER_MINUTE), total, since, startRolls } : null;
  }
  /**
   * A run that ended while the app was not watching: entered only if the app saw enough of it, and without a power value.
   * @param {import('./ams-drying-runs.js').UnseenEnd} gone
   * @param {Record<string, any>} a unit of the report
   * @param {import('../core/core.js').PrinterRuntime} rt
   * @returns {DriedRun|null} the finished run, null for a brief tap
   */
  function endedUnseen(gone, a, rt) {
    dryEnd(a, rt.pid); // forget the meter reading: what the outlet used since then is not the drying
    if (gone.total < dryMinMs()) return null;
    return { a, wh: null, temp: gone.temp == null ? null : Math.round(gone.temp), min: Math.round(gone.total / MS_PER_MINUTE), total: gone.total,
      since: monoMs() - (Date.now() - gone.end) - gone.total, startRolls: new Set(gone.spoolIds),
      unseen: { over: gone.over, counts: gone.certain >= dryMinMs(), date: zonedNow(new Date(gone.end)).ymd } };
  }
  /**
   * Detect start and end of drying per AMS.
   * @param {Record<string, any>[]} ams AMS units from the report
   * @param {Map<any, Record<string, any>>} map printer AMS → app unit
   * @param {import('../core/core.js').PrinterRuntime} rt runtime of the printer (dryingSince is updated)
   * @returns {DriedRun[]} units that finished drying
   */
  function dryingChanges(ams, map, rt) {
    const finished = [];
    for (const a of ams) {
      const gone = runs.takeUp(rt, a);
      if (gone) finished.push(endedUnseen(gone, a, rt));
      const running = rt.dryingSince.has(a.id);
      if (a.drying) heatNote(rt, a);
      if (a.drying && !running) {
        rt.dryingSince.set(a.id, monoMs());
        const spoolIds = spoolIdsIn(map.get(a.id)); // only these spools were in the slot from the start
        (rt.dryingRolls ??= new Map()).set(a.id, new Set(spoolIds));
        runs.begin(rt, a, spoolIds);
        dryStart(a, map.get(a.id), rt.pid);
      } else if (a.drying) runs.note(rt, a);
      else if (running) finished.push(endRun(a, rt));
    }
    return /** @type {DriedRun[]} */ (finished.filter(Boolean));
  }
  /**
   * Which spools were in the slot (almost) the whole drying? The others came in later or were swapped in between.
   * @param {{ since: number, total: number, startRolls: Set<number> }} done start, duration (ms) and spools from the start
   * @param {Record<string, any>} u app unit (slot_list)
   * @returns {{ dried: number[], partial: string[] }} dried spools and, per partly dried spool, a hint text
   */
  function splitDriedRolls(done, u) {
    const dried = [], partial = [];
    const min = Math.round(done.total / MS_PER_MINUTE);
    for (const x of u.slot_list) {
      if (!x.spool) continue;
      const id = Number(x.spool.id);
      const inserted = amsInserted ? amsInserted.get(id) : undefined;
      const lay = inserted === undefined ? done.total : Math.max(0, Math.min(done.total, monoMs() - Math.max(inserted, done.since)));
      if (done.startRolls.has(id) && lay >= done.total * DRY_SHARE_MIN) dried.push(id);
      else partial.push(`${spoolLabel(x.spool)}: ${dryingNotEntered(done.startRolls.has(id), Math.round(lay / MS_PER_MINUTE), min)}`);
    }
    return { dried, partial };
  }
  /**
   * Record all spools of a fully dried unit as dried and report it.
   * @param {DriedRun} done finished unit
   * @param {Record<string, any>} u app unit (slot_list, name)
   * @param {import('../core/core.js').PrinterRuntime} rt runtime of the printer
   * @param {import('../core/types.js').DbStatement} upd UPDATE dried_at
   * @returns {void}
   */
  function markUnitDried(done, u, rt, upd) {
    const { a, wh, min, unseen } = done;
    const { dried: ids, partial } = unseen && !unseen.counts ? { dried: [], partial: [] } : splitDriedRolls(done, u);
    const date = unseen ? unseen.date : today();
    for (const id of ids) {
      upd.run(date, date, id);
      // share of the unit's power per spool
      dryLogAdd(id, { date, minutes: min, temp: done.temp, source: 'ams', place: unseen ? `${u.name}, Ende nicht gesehen` : u.name,
        wh: wh != null ? Math.round((wh / ids.length) * 10) / 10 : null });
    }
    const not = partial.length ? `, ${partial.length} nicht (später eingelegt)` : '';
    console.log(`Trocknen fertig: ${u.name} – ${ids.length} ${plural(ids.length, 'Rolle', 'Rollen')} als getrocknet markiert${not}${wh !== null ? `, ${kwhTxt(wh)}` : ''}`);
    notify('dry', `dry:${rt.pid}:${a.id}:${Date.now()}`, { title: unseen && !unseen.over ? '💧 Trocknen: Ende unbekannt' : '💧 Trocknen fertig', hash: '#ams',
      text: driedText(done, u, ids.length, partial) });
  }
  /** The message about a finished drying. @param {DriedRun} done @param {Record<string, any>} u @param {number} count @param {string[]} partial @returns {string} */
  function driedText(done, u, count, partial) {
    const { wh, min, unseen } = done;
    const counted = `${count} ${count === 1 ? 'Rolle' : 'Rollen'}`;
    const lines = [unseen ? `${u.name}: Die App hat das Ende nicht gesehen.` : `${u.name}: ${counted} als heute getrocknet eingetragen.`];
    if (unseen) lines.push(count ? `${counted} als getrocknet eingetragen.` : 'Nichts eingetragen. Waren die Rollen trocken, trag es selbst ein.');
    if (!unseen || count) lines.push(`🕒 ${fmtDur(min * 60)}${wh !== null ? ` · ⚡ ${kwhTxt(wh)}` : ''}`);
    return [...lines, ...partial.map((p) => `⚠️ ${p}`)].join('\n');
  }
  /**
   * AMS drying: afterwards all spools of this unit get “last dried” = today.
   * @param {Record<string, any>} raw report from the printer
   * @param {import('../core/core.js').PrinterRuntime} rt runtime of the printer (pid, dryingSince, lastAms)
   * @returns {void}
   */
  function trackDrying(raw, rt) {
    const p = raw.print || {};
    if (!p.ams || !Array.isArray(p.ams.ams)) return;
    const ams = summarizePrinter(raw, (getRow('printers', rt.pid) || {}).model).ams;
    rt.lastAms = ams.map((a) => ({ ...a, pid: rt.pid }));
    const map = amsToApp(ams, rt.pid);
    const finished = dryingChanges(ams, map, rt);
    if (!finished.length) return;
    const upd = db.prepare('UPDATE spools SET dried_at = MAX(COALESCE(dried_at, ?), ?) WHERE id = ?');
    for (const done of finished) {
      const u = map.get(done.a.id);
      if (u) markUnitDried(done, u, rt, upd);
    }
  }

  Object.assign(core, /** @satisfies {CoreAmsDrying} */ ({ trackDrying }));
}
