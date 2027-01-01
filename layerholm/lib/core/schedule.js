// Core › queue schedule: which printer fits when (filament loaded, quiet hours, PV), see lib/core/core.js.
import { TZ, errorText } from '../util/util.js';
import { colorDistanceHex, COLOR_PRINT_FITS_DISTANCE } from '../inventory/color-rules.js';
import { spoolHex } from '../inventory/color-names.js';
import { unitPrinters } from '../printing/spool-pick.js';
import { MS_PER_MINUTE, MS_PER_HOUR, MS_PER_DAY } from '../util/time-units.js';
import { sendSuffixes } from '../printers/printer-types.js';
import { readScope } from '../util/read-scope.js';
import { zoneInstant } from '../util/local-time.js';
import { brandOfKind } from '../util/material-name.js';
import { slotFacts } from '../printing/ams-plan.js';

/**
 * What createSchedule adds to the core (areas see core in lib/core/core.js).
 * @typedef {object} CoreSchedule
 * @property {(need: any, have: any) => boolean} typeFits Does the material type fit (empty = any, „PLA“ fits „PLA+“)?
 * @property {(spec: string, from: number, days?: number) => Array<[number, number]>} windowsOf
 * @property {(pid: number) => string} quietFor Quiet time of the printer (its own, otherwise the one for all).
 * @property {(l: Record<string, any> | null) => boolean} isBusy Is this printer printing right now?
 * @property {() => object[]} queueFit Queue with printer choice and schedule: when is which printer free, when would each planned print be done?
 */
/**
 * What createPrinterFit adds to the core (areas see core in lib/core/core.js).
 * @typedef {object} CorePrinterFit
 * @property {(items: object[], printers: object[], lives: Map<number, object>) => Map<number,
 *   number>} runningEntries Per printer: which queue entry is running right now? (current job ↔ queue)
 * @property {(it: object, p: object, { items, lives, runningId, defectSet }: { items: object[]; lives: Map<number, object>; runningId: Map<number, number>;
 *   defectSet: Set<number>; }) => object} printerFitFor Does this entry fit this printer? Filament loaded, nozzle, defective, currently running, with a swap suggestion.
 */
/** @typedef {import('./core.js').Core} Core */

// A gap between quiet times is searched this far ahead; the times repeat daily, so later days bring no other gaps
const QUIET_SEARCH_MS = 2 * MS_PER_DAY;
/** Overlapping or touching intervals as one. @param {Array<[number, number]>} wins sorted by start @returns {Array<[number, number]>} */
function mergeWindows(wins) {
  const out = /** @type {Array<[number, number]>} */ ([]);
  for (const [a, b] of wins) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}
/**
 * Start of a print with regard to quiet times: the first gap that holds it. Fits it in none, it starts right after the next
 * quiet time and runs into a later one (the plan says so). Quiet around the clock: the start stays.
 * @param {number} start earliest start (ms)
 * @param {number} dur duration of the print (ms)
 * @param {Array<[number, number]>} wins quiet times (windowsOf)
 * @returns {number} start (ms)
 */
function avoidQuiet(start, dur, wins) {
  const ahead = mergeWindows(wins).filter(([, b]) => b >= start);
  let at = start;
  for (const [a, b] of ahead) {
    if (a - at >= dur) return at;
    if (at - start > QUIET_SEARCH_MS) break;
    at = Math.max(at, b);
  }
  const next = ahead.length ? Math.max(start, ahead[0][1]) : start;
  return next - start > QUIET_SEARCH_MS ? start : next;
}

/** Time of a print that lies in the windows (ms). @param {Array<[number, number]>} wins @param {number} start @param {number} dur @returns {number} */
const sunTime = (wins, start, dur) => wins.reduce((s, [a, b]) => s + Math.max(0, Math.min(start + dur, b) - Math.max(start, a)), 0);

/** Material type for comparing (upper case only). @param {any} s @returns {string} */
const typeKey = (s) => String(s || '').toUpperCase().replace(/[^A-Z]/g, '');
/** Does the material type fit (empty = any, „PLA“ fits „PLA+“ and „PolyTerra PLA“)? @param {any} need @param {any} have @returns {boolean} */
const typeFits = (need, have) => {
  const a = typeKey(need), b = typeKey(have);
  return !a || !b || a === b || a.startsWith(b) || b.startsWith(a) || brandOfKind(have, need) || brandOfKind(need, have);
};

/**
 * Queue schedule: which printer has the filament loaded, when is it free, quiet hours and PV windows,
 * swapping of AMS slots.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createSchedule(core) {
  const { db, getSettings } = core;
  // Parts that are created later: looked up at call time (modules and values are returned by the call without arguments)
  const { queueRows, bambuLive, featOn, ACTIVE: getActive, assist: getAssist, runtimes: getRuntimes } = core.late;

  // ---------- Queue: which printer currently has the filament loaded for a planned print? ----------
  // Time window "HH:MM-HH:MM" (local time, also across midnight) → intervals in ms for the next days
  /**
   * Returns a point in time in ms.
   * @param {string} ymd YYYY-MM-DD
   * @param {string} hm HH:MM local time
   * @returns {number} point in time in ms
   */
  const localMs = (ymd, hm) => {
    const [y, mo, d] = ymd.split('-').map(Number), [h, mi] = hm.split(':').map(Number);
    return zoneInstant(TZ, y, mo, d, h, mi).getTime();
  };
  /**
   * A time window ("HH:MM" to "HH:MM") on every day from yesterday up to `days` days ahead.
   * @param {string} fromHm start
   * @param {string} toHm end (smaller than start = across midnight)
   * @param {number} noon noon UTC of the reference day (ms)
   * @param {number} days days ahead
   * @returns {Array<[number, number]>} intervals in ms
   */
  function dailyWindows(fromHm, toHm, noon, days) {
    const out = /** @type {Array<[number, number]>} */ ([]);
    /** Date n days after the reference day. @param {number} n @returns {string} YYYY-MM-DD */
    const day = (n) => new Date(noon + n * MS_PER_DAY).toISOString().slice(0, 10);
    for (let i = -1; i <= days; i++) {
      const a = localMs(day(i), fromHm);
      const b = localMs(day(i), toHm);
      out.push([a, b > a ? b : localMs(day(i + 1), toHm)]); // past midnight
    }
    return out;
  }
  /**
   * Returns intervals in ms, sorted by start.
   * @param {string} spec time window „22:00-07:00“, several separated by , or ;
   * @param {number} from reference time (ms)
   * @param {number} [days] days ahead
   * @returns {Array<[number, number]>} intervals in ms, sorted by start
   */
  function windowsOf(spec, from, days = 10) {
    const out = [];
    // calendar days counted from noon UTC: adding 24 h to a local time would be an hour off when the clocks change
    const noon = Date.parse(`${new Date(from).toLocaleDateString('sv-SE', { timeZone: TZ })}T12:00:00Z`);
    for (const part of String(spec || '').split(/[,;]/)) {
      const m = part.trim().match(/^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/);
      if (m) out.push(...dailyWindows(m[1], m[2], noon, days));
    }
    return out.sort((x, y) => x[0] - y[0]);
  }
  /**
   * Quiet time of the printer (its own, otherwise the one for all). Read without a copy: asked in every comparison.
   * @param {number} pid
   * @returns {string} e.g. „22:00-07:00“, empty = none
   */
  const quietFor = (pid) => { const q = (core.settingsView ?? getSettings)().quiet_hours || {}; return String(q[pid] ?? q.all ?? '').trim(); };
  // Schedule: at most this many copies per entry, a pause to clear between two prints
  const QUEUE_PLAN_MAX_COPIES = 20;
  const QUEUE_CLEAR_BED_MS = 5 * MS_PER_MINUTE;
  // PV window: only evaluate prints from 2 hours; below 50 % in the sun hours, suggest a better start
  const PV_PLAN_MIN_MS = 2 * MS_PER_HOUR;
  const PV_PLAN_GOOD_PCT = 50;
  const PV_WINDOW_DEFAULT = '10:00-16:00';
  /**
   * Is this printer printing right now?
   * @param {Record<string, any>|null} l live state (bambuLive)
   * @returns {boolean}
   */
  const isBusy = (l) => !!(l && l.print && getActive().has(l.print.state));
  /**
   * From when is each connected printer free? (if it is printing, then after the reported remaining time)
   * @param {object[]} printers printers
   * @param {Map<number, object>} lives printer ID → live state
   * @param {number} now now (ms)
   * @returns {Map<number, number>} printer ID → free from (ms)
   */
  function printerFreeTimes(printers, lives, now) {
    const connected = printers.filter((p) => { const l = lives.get(p.id); return l && l.status === 'connected' && !l.silent; }); // silent: state unknown
    return new Map(connected.map((p) => {
      const l = lives.get(p.id);
      return [p.id, isBusy(l) ? now + Math.max(0, Number(l.print.remaining_min) || 0) * MS_PER_MINUTE : now];
    }));
  }
  /**
   * PV window (feature „solar_printing“): how much of the print lies in the sun hours, and when would a better start be?
   * @param {object} entry plan entry (gets pv_pct and possibly pv_start)
   * @param {number} start planned start (ms)
   * @param {number} dur duration (ms)
   * @param {number} now now (ms)
   * @returns {void}
   */
  function addPvHint(entry, start, dur, now) {
    if (!(featOn('solar_printing') && dur >= PV_PLAN_MIN_MS)) return;
    const wins = windowsOf(getSettings().pv_window || PV_WINDOW_DEFAULT, now);
    const inside = sunTime(wins, start, dur);
    entry.pv_pct = Math.round((inside / dur) * 100);
    if (entry.pv_pct >= PV_PLAN_GOOD_PCT) return;
    // only a later start that brings more of the print into the sun: the printer is not free before the planned one
    const better = wins.map(([a]) => Math.max(a, start)).find((at) => sunTime(wins, at, dur) > inside);
    if (better !== undefined) entry.pv_start = new Date(better).toISOString();
  }
  /**
   * Schedule one copy: a matching printer (colors loaded) preferred, otherwise the earliest with the hint „Filament wechseln“.
   * @param {Record<string, any>} q queue row
   * @param {Map<number, number>} free printer ID → free from (ms); is updated as it goes
   * @param {number} now now (ms)
   * @returns {object|null} plan entry or null if no printer is free or the duration is missing
   */
  function planOneCopy(q, free, now) {
    const cands = q.printers.filter((p) => free.has(p.id) && !p.locked && !p.fault && !p.defect && (!q.pinned || p.id === q.pinned.id)); // out of order: none; fixed: there only
    if (!cands.length || !q.duration_s) return null;
    const fit = cands.filter((p) => p.fits);
    const dur = q.duration_s * 1000;
    /** Quiet times (feature „quiet_hours“) around the time the printer is free. @param {Record<string, any>} p @returns {Array<[number, number]>} */
    const quietOf = (p) => (featOn('quiet_hours') && quietFor(p.id) ? windowsOf(quietFor(p.id), free.get(p.id)) : []);
    /**
     * Earliest start on the printer (shifted after quiet times).
     * @param {Record<string, any>} p printer candidate
     * @returns {number}
     */
    const startOf = (p) => (quietOf(p).length ? avoidQuiet(free.get(p.id), dur, quietOf(p)) : free.get(p.id));
    const pool = fit.length ? fit : cands, going = pool.filter((p) => !p.paused); // a paused printer has no known end: only without another
    const pick = (going.length ? going : pool).slice().sort((a, b) => startOf(a) - startOf(b))[0];
    const plain = free.get(pick.id), start = startOf(pick), end = start + dur;
    const quietRun = quietOf(pick).some(([a, b]) => start < b && end > a);
    free.set(pick.id, end + QUEUE_CLEAR_BED_MS);
    const entry = { printer_id: pick.id, printer: pick.name, start: new Date(start).toISOString(), end: new Date(end).toISOString(), change: !pick.fits && pick.missing.length > 0,
      quiet_shift: start > plain, quiet_run: quietRun };
    addPvHint(entry, start, dur, now);
    return entry;
  }
  /**
   * Schedule all still open copies of an entry (the copies that are running right now do not count).
   * @param {Record<string, any>} q queue row
   * @param {Map<number, number>} free printer ID → free from (ms)
   * @param {number} now now (ms)
   * @returns {object[]} plan entries
   */
  function planCopies(q, free, now) {
    const plan = [];
    const copies = Math.max(0, q.qty - q.printers.filter((p) => p.running).length);
    for (let i = 0; i < copies && i < QUEUE_PLAN_MAX_COPIES; i++) {
      const entry = planOneCopy(q, free, now);
      if (!entry) break;
      plan.push(entry);
    }
    return plan;
  }
  /**
   * Queue with printer choice and schedule: when is which printer free, when would each planned print be done?
   * Same order as in the list.
   * @returns {object[]} rows like queueRows, each with plan
   */
  function queueFit() {
    const items = getAssist().plannedList(undefined, { demand: false }).items.filter((i) => !i.done);
    const printers = db.prepare('SELECT id, name, model FROM printers WHERE active = 1 ORDER BY id').all().filter((p) => getRuntimes().has(p.id));
    const lives = new Map(printers.map((p) => [p.id, bambuLive(p.id)]));
    const rows = queueRows(items, printers, lives);
    const now = Date.now();
    const free = printerFreeTimes(printers, lives, now);
    for (const q of rows) q.plan = planCopies(q, free, now);
    return rows;
  }

  Object.assign(core, /** @satisfies {CoreSchedule} */ ({ typeFits, windowsOf, quietFor, isBusy, queueFit }));
}

/**
 * Spools from stock for a missing filament: most similar color first, on a tie the one with less remainder.
 * @param {any} h filamentMatches, effRemaining
 * @param {object} f missing filament
 * @param {object[]} stock spools in stock
 * @returns {object[]}
 */
function swapCandidates({ filamentMatches, effRemaining }, f, stock) {
  return stock.filter((s) => filamentMatches(f, s.material, spoolHex(s)))
    .sort((a, b) => (colorDistanceHex(f.color, spoolHex(a)) - colorDistanceHex(f.color, spoolHex(b))) || ((effRemaining(a) ?? 1e9) - (effRemaining(b) ?? 1e9)));
}
/**
 * Spools on the shelf that can go into a slot; a lent spool is not on the shelf.
 * @param {import('../util/read-scope.js').ReadScope} reads
 * @param {boolean} lentOn
 * @returns {object[]}
 */
const swapStock = (reads, lentOn) => reads.once('swap stock', () => reads.prepare("SELECT * FROM spools WHERE status <> 'empty' AND ams_unit_id IS NULL "
  + 'AND COALESCE(is_sample, 0) = 0').all().filter((s) => !(lentOn && s.lent_to)));

/**
 * Entries another printer can still run: an entry runs on as many printers as it has copies.
 * @param {Record<string, any>[]} items open entries
 * @param {Map<number, number>} runningId printer ID → entry ID so far
 * @returns {Record<string, any>[]}
 */
function stillFree(items, runningId) {
  const taken = [...runningId.values()];
  return items.filter((i) => taken.filter((id) => id === i.id).length < (i.qty || 1));
}

/**
 * Printer choice for a queue entry: filament loaded, nozzle, defective, currently running, spool swap.
 * Reads typeFits and isBusy from createSchedule.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createPrinterFit(core) {
  const { db, effRemaining, spoolLabel, typeFits, isBusy } = core;
  // Parts that are created later: looked up at call time (modules and values are returned by the call without arguments)
  const { nozzleCheck, matchJob, printerConfig, featOn, ACTIVE: getActive, assist: getAssist, mainPrinterId } = core.late;
  // this little filament is surely not what a print really needs (purge tower leftovers in the slicer)
  const MIN_USED_G = 0.5;
  /**
   * Does a filament of the file (type, color) fit a slot or a spool?
   * @param {{type?: string, color?: string}} f filament of the file
   * @param {string} type type or material of the slot/spool
   * @param {string} color color of the slot/spool
   * @returns {boolean}
   */
  const filamentMatches = (f, type, color) => typeFits(f.type, type) && (colorDistanceHex(f.color, color) ?? Infinity) < COLOR_PRINT_FITS_DISTANCE;
  /**
   * Per printer: which queue entry is running right now? (current job ↔ queue)
   * @param {object[]} items open entries
   * @param {object[]} printers printers
   * @param {Map<number, object>} lives printer ID → live state
   * @returns {Map<number, number>} printer ID → entry ID
   */
  function runningEntries(items, printers, lives) {
    const runningId = new Map();
    for (const p of printers) {
      const l = lives.get(p.id);
      if (!isBusy(l)) continue;
      const job = db.prepare('SELECT * FROM printer_jobs WHERE printer_id = ? ORDER BY id DESC LIMIT 1').get(p.id);
      const cur = job && !job.ended_at ? job : { name: l.print.file, file_name: l.print.file, started_at: new Date().toISOString(), plate: null };
      // Estimate the total duration from progress and remaining time (only from 3 %, before that the remaining time is too imprecise)
      const pct = Number(l.print.percent) || 0, rem = Number(l.print.remaining_min);
      const est = pct >= 3 && pct < 100 && Number.isFinite(rem) ? (rem * 60) / (1 - pct / 100) : null;
      const hit = matchJob(cur, stillFree(items, runningId), est);
      if (hit) runningId.set(p.id, hit.id);
    }
    return runningId;
  }
  /**
   * Slots for a spool swap, best first: empty ones, then those whose spool nobody needs, last those
   * whose spool a later entry needs.
   * @param {object[]} ams AMS units of the printer (live)
   * @param {(t: object) => boolean} needed does this entry need the slot?
   * @param {(t: object) => boolean} usedLater does another entry need the slot?
   * @returns {object[]}
   */
  function swapSlotOrder(ams, needed, usedLater) {
    const slots = ams.flatMap((a) => a.trays.map((t) => ({ ams: a.name, slot: t.slot, single: a.trays.length === 1, t })));
    const loaded = slots.filter((s) => !s.t.empty && !needed(s.t));
    return [...slots.filter((s) => s.t.empty), ...loaded.filter((s) => !usedLater(s.t)), ...loaded.filter((s) => usedLater(s.t))];
  }
  /**
   * Spool swap (feature „spool_swap“): which spool from stock into which slot, and what can come out for it.
   * @param {object} it queue entry
   * @param {object[]} items all open entries
   * @param {object} l live state of the printer (with ams)
   * @param {object[]} missing missing filaments
   * @param {import('../util/read-scope.js').ReadScope} reads scope of this request
   * @returns {object[]}
   */
  function swapPlan(it, items, l, missing, reads) {
    /** Does the entry need the filament of this slot? @type {(t: Record<string, any>) => boolean} */
    const needed = (t) => it.filaments.some((f) => filamentMatches(f, t.type, t.color));
    const otherQueue = items.filter((x) => x.id !== it.id).flatMap((x) => x.filaments);
    /** Is the filament of this slot needed by a later entry? @type {(t: Record<string, any>) => boolean} */
    const usedLater = (t) => otherQueue.some((f) => filamentMatches(f, t.type, t.color));
    const freeSlots = swapSlotOrder(l.ams, needed, usedLater);
    const stock = swapStock(reads, featOn('lent'));
    const taken = new Set();
    return missing.map((f) => {
      const cand = reads.once(`swap ${JSON.stringify([f.type, f.color])}`, () => swapCandidates({ filamentMatches, effRemaining }, f, stock)).find((s) => !taken.has(s.id));
      const into = freeSlots.shift();
      if (cand) taken.add(cand.id);
      return { need: { type: f.type, color: f.color }, take: cand ? { id: cand.id, label: spoolLabel(cand), location: cand.location, rest: effRemaining(cand),
        color_hex: cand.color_hex } : null,
        no_code: cand ? [] : reads.once(`swap nocode ${f.type}`, () => stock.filter((s) => !spoolHex(s) && typeFits(f.type, s.material)).map(spoolLabel)),
        into: into ? { ams: into.ams, slot: into.single ? null : into.slot, out: into.t.empty ? null : { type: into.t.type, color: into.t.color,
          later: usedLater(into.t) } } : null };
    });
  }
  /**
   * Colors loaded, but is the remaining weight of the spools enough? (feature „spool_enough“)
   * @param {object} it queue entry
   * @param {number} pid printer
   * @param {import('../util/read-scope.js').ReadScope} reads scope of this request
   * @returns {{ short: object[], unweighed: string[], rest_unchecked?: true }} scarce filaments, rolls with an unknown rest; the mark if the check failed (is logged)
   */
  function restCheck(it, pid, reads) {
    try {
      return { short: getAssist().shortages(it.filaments, pid, reads), unweighed: getAssist().unweighed(it.filaments, pid, reads) };
    } catch (e) {
      console.error('Restgewicht prüfen:', errorText(e));
      return { short: [], unweighed: [], rest_unchecked: true };
    }
  }
  /**
   * The slots of a printer: what its last report said; without a report the rolls the app has put into its units (known = false).
   * @param {number} pid printer
   * @param {Record<string, any>|undefined} l live state
   * @param {import('../util/read-scope.js').ReadScope} reads scope of this request
   * @returns {{ trays: Record<string, any>[], known: boolean }} trays without the empty ones
   */
  function loadedTrays(pid, l, reads) {
    /** @type {Record<string, any>[]} */
    const reported = l && l.last_msg_at !== null ? [...(l.ams || []).flatMap((a) => a.trays), ...(l.ext || [])] : [];
    if (reported.length) return { trays: reported.filter((t) => !t.empty), known: true };
    const main = reads.once('main printer', mainPrinterId), units = reads.once(`units ${main}`, () => unitPrinters(db, main));
    const spools = reads.prepare("SELECT * FROM spools WHERE status <> 'empty' AND ams_unit_id IS NOT NULL").all().filter((s) => units.get(s.ams_unit_id) === pid);
    return { trays: spools.map((s) => ({ type: s.material, color: spoolHex(s), empty: false })), known: false };
  }
  /**
   * Does this entry fit this printer? Filament loaded, nozzle, defective, currently running, with a swap suggestion.
   * @param {object} it queue entry
   * @param {Record<string, any>} p printer
   * @param {{items: object[], lives: Map<number, object>, runningId: Map<number, number>, defectSet: Set<number>,
   *   lockMap?: Map<number, import('../printers/printer-lock.js').PrinterLock>, reads?: import('../util/read-scope.js').ReadScope}} qc shared data
   * @returns {object}
   */
  function printerFitFor(it, p, { items, lives, runningId, defectSet, lockMap = new Map(), reads = readScope(db) }) {
    const l = /** @type {Record<string, any>|undefined} */ (lives.get(p.id));
    const { trays, known } = loadedTrays(p.id, l, reads);
    const unmatched = it.filaments.filter((f) => (f.used_g || 0) >= MIN_USED_G && !trays.some((t) => filamentMatches(f, t.type, t.color)));
    // without a report nothing is called missing: the app only knows what was entered
    const missing = known ? unmatched : [], unknown = !known && unmatched.length > 0;
    const busy = l && l.print && getActive().has(l.print.state);
    const running = !!busy && runningId.get(p.id) === it.id, fault = l?.status === 'connected' && !!l.error; // fault: the printer says so
    const check = !unmatched.length && !running && featOn('spool_enough'); // not for the print that is running right now
    const rest = check ? restCheck(it, p.id, reads) : { short: [], unweighed: [] };
    const swap = missing.length && !running && l && Array.isArray(l.ams) && featOn('spool_swap') ? swapPlan(it, items, l, missing, reads) : [];
    // Nozzle (feature „printer_pick“): does the diameter from the file fit what is in the printer?
    const noz = nozzleCheck(it, p.id, l, reads);
    const defect = defectSet.has(p.id); // reported defective (open repair case): never suggest as fitting
    // locked by a person (feature printer_lock): never offered, with reason and name
    const locked = lockMap.get(p.id) || null;
    const iface = reads.once(`iface ${p.id}`, () => printerConfig(p.id).iface);
    // send_ext: file extensions this type receives directly (lib/printers/printer-types.js); the browser then shows „An … senden“
    return { id: p.id, name: p.name, model: p.model, iface, send_ext: sendSuffixes(iface), connected: !!(l && l.status === 'connected' && !l.silent),
      silent: !!l?.silent, ready: l?.configured !== false, busy: !!busy, running, paused: l?.print?.state === 'PAUSE', fault, unknown,
      progress: running ? l.print.percent : null,
      fits: !unmatched.length && noz.ok && !defect && !locked && !fault, defect, locked, missing: missing.map((f) => ({ type: f.type, color: f.color })),
      nozzle: noz, ...rest, swap,
      ...slotFacts(core, { file: it.file, filaments: it.filaments, pid: p.id, iface, live: running ? undefined : l, check: check && !rest.rest_unchecked, reads }) };
  }

  Object.assign(core, /** @satisfies {CorePrinterFit} */ ({ runningEntries, printerFitFor }));
}
