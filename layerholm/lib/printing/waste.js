// Flush and prime tower per print (feature "waste", off by default): after a booking the print file is read once (lib/printing/waste-file.js),
// older prints can be looked up on a click, and the report feeds the overview and the reviews. Values by hand: lib/printing/waste-items.js.
// Core part createPrintWaste, created in lib/core/core.js (PARTS).
import fs from 'node:fs';
import path from 'node:path';
import { isOn } from '../core/features.js';
import { brokenOffSql } from '../db/open-print.js';
import { errorText } from '../util/util.js';
import { periodCondition } from '../util/period.js';
import { plateInName } from '../util/print-plate.js';
import { readWaste } from './waste-file.js';
import { filamentsOf, handWaste, positionWaste } from './waste-items.js';
import { wasteReport } from './waste-report.js';

/** Print files looked at per click for older prints */
const SCAN_MAX_FILES = 200;

/** @typedef {import('../core/core.js').Core} Core */
/**
 * What createPrintWaste registers in the core.
 * @typedef {object} CorePrintWaste
 * @property {() => boolean} wasteOn
 * @property {(printId: number, body: Record<string, any>, archived?: Promise<void>) => Promise<void>} wasteAfterPrint body: the capture input
 * @property {(printId: number, entries: any, write: boolean) => void} wasteByHand
 * @property {(period: any) => object|undefined} wasteOfPeriod
 * @property {(from: string, to: string) => object|undefined} wasteOfDays
 * @property {import('../core/types.js').RouteTable} WASTE_ROUTES
 */

/** Hints from the positions of an input: spool → filament numbers of the file. @param {Array<Record<string, any>>} items */
function hintsOfItems(items) {
  /** @type {Map<number, number[]>} */
  const hints = new Map();
  for (const it of items) {
    const id = Number(it.filament);
    if (it.spool_id && Number.isInteger(id) && id > 0) hints.set(Number(it.spool_id), [...(hints.get(Number(it.spool_id)) || []), id]);
  }
  return hints;
}

/** Hints of the automatic booking (printer_jobs.booking holds pairs spool and position in the file). @param {any} job @param {Array<{ id: number }>} filaments */
function hintsOfJob(job, filaments) {
  let pairs = [];
  try { pairs = JSON.parse(job?.booking || '{}').auto || []; } catch { pairs = []; } // broken note: match by grams
  return hintsOfItems(pairs.map((/** @type {number[]} */ [spool, i]) => ({ spool_id: spool, filament: filaments[i]?.id })));
}

/**
 * The print file of a print: the archive copy, else the one in the share.
 * @param {Core} core
 * @param {string} name
 * @returns {string|null}
 */
function fileOf(core, name) {
  try {
    const safe = core.safeName(name);
    return [core.ARCHIVE_DIR, core.PRINTFILES_DIR].map((dir) => path.join(dir, safe)).find((full) => fs.existsSync(full)) || null;
  } catch { return null; } // a name the app does not accept: no file
}

/**
 * Store flush and tower on the positions that have no value yet.
 * @param {Core} core
 * @param {number} printId
 * @param {Awaited<ReturnType<typeof readWaste>>} file
 * @param {Map<number, number[]>} hints
 * @returns {number} positions with a value
 */
function store(core, printId, file, hints) {
  const { db } = core;
  const print = /** @type {any} */ (db.prepare(`SELECT ${brokenOffSql('prints')} AS failed FROM prints WHERE id = ?`).get(printId));
  if (!print) return 0; // deleted meanwhile
  const items = /** @type {any[]} */ (db.prepare('SELECT id, spool_id, grams, waste_source FROM print_items WHERE print_id = ?').all(printId));
  const job = db.prepare('SELECT booking FROM printer_jobs WHERE print_id = ? ORDER BY id DESC LIMIT 1').get(printId);
  const all = file ? new Map([...hintsOfJob(job, /** @type {any} */ (file.filaments)), ...hints]) : hints;
  let found = 0;
  for (const item of items.filter((i) => i.waste_source === null)) {
    const value = file && positionWaste(item, filamentsOf(item, /** @type {any} */ (file.filaments), all, items.length), file, Boolean(print.failed));
    found += value ? 1 : 0;
    db.prepare('UPDATE print_items SET flush_g = ?, tower_g = ?, waste_source = ? WHERE id = ?')
      .run(value ? value.flush_g : null, value ? value.tower_g : null, value ? value.source : 'unknown', item.id);
  }
  return found;
}

/** The plate of a print: the one saved with it, else its job's, else the one in its name. @param {Core['db']} db @param {number} printId @returns {number|null} */
export function plateOfPrint(db, printId) {
  const jobPlate = '(SELECT plate FROM printer_jobs j WHERE j.print_id = prints.id ORDER BY j.id DESC LIMIT 1)';
  const print = /** @type {any} */ (db.prepare(`SELECT name, COALESCE(file_plate, ${jobPlate}) AS plate
    FROM prints WHERE id = ?`).get(printId));
  return Number(print?.plate) || plateInName(print?.name);
}

/** Older prints with a position without a value and a file that is still there. @param {Core} core @returns {Array<{ id: number, full: string }>} */
function openPrints(core) {
  const rows = core.db.prepare(`SELECT p.id, p.file_name FROM prints p WHERE p.file_name IS NOT NULL
    AND EXISTS (SELECT 1 FROM print_items i WHERE i.print_id = p.id AND i.waste_source IS NULL) ORDER BY p.date DESC, p.id DESC`).all();
  return /** @type {any} */ (rows.map((p) => ({ id: p.id, full: fileOf(core, /** @type {string} */ (p.file_name)) })).filter((p) => p.full));
}

/** @typedef {{ running: boolean, total: number, done: number, found: number, cancelled: boolean, more: boolean }} ScanState */

/**
 * Read one file after the other until the list ends or somebody stops.
 * @param {Core} core
 * @param {ScanState} state
 * @param {(job: () => Promise<any>) => Promise<any>} inTurn
 * @param {Array<{ id: number, full: string }>} list
 */
async function runScan(core, state, inTurn, list) {
  /** One print. @param {{ id: number, full: string }} p */
  const one = async (p) => {
    const file = await readWaste(p.full, plateOfPrint(core.db, p.id), { stopped: () => state.cancelled });
    if (!state.cancelled) state.found += store(core, p.id, file, new Map()) ? 1 : 0;
  };
  for (const p of list) {
    if (state.cancelled) break;
    await inTurn(() => one(p));
    state.done++;
  }
}

/**
 * Looking up older prints: one file at a time, can be stopped, at most SCAN_MAX_FILES per run.
 * @param {Core} core
 * @param {(job: () => Promise<any>) => Promise<any>} inTurn
 */
function createScan(core, inTurn) {
  /** @type {ScanState} */
  const state = { running: false, total: 0, done: 0, found: 0, cancelled: false, more: false };
  /** Start, unless one is running. */
  function start() {
    if (state.running) return state;
    const list = openPrints(core);
    const total = Math.min(list.length, SCAN_MAX_FILES);
    Object.assign(state, { running: true, total, done: 0, found: 0, cancelled: false, more: list.length > total });
    runScan(core, state, inTurn, list.slice(0, total))
      .catch((e) => console.error('Spülmenge:', errorText(e))).finally(() => { state.running = false; });
    return state;
  }
  /** Stop after the file that is being read. */
  const stop = () => { state.cancelled = state.running; return state; };
  return { state, start, stop };
}

/**
 * Values typed when editing a print: checked first (write = false), then written. Both fields empty = not known.
 * @param {Core} core
 * @param {number} printId
 * @param {any} entries [{ id, flush_g, tower_g }]
 * @param {boolean} write
 */
function byHand(core, printId, entries, write) {
  const { db, HttpError, getRow } = core;
  if (entries === undefined) return;
  if (!Array.isArray(entries)) throw new HttpError(400, 'Spülung und Wischturm als Liste angeben');
  for (const e of entries) {
    const item = /** @type {any} */ (getRow('print_items', Number(e?.id) || 0));
    if (!item || item.print_id !== printId) throw new HttpError(404, 'Position im Druck nicht gefunden');
    const value = handWaste(e, item.grams, HttpError);
    if (write) {
      db.prepare('UPDATE print_items SET flush_g = ?, tower_g = ?, waste_source = ? WHERE id = ?')
        .run(value.flush_g ?? null, value.tower_g ?? null, value.flush_g === undefined ? 'unknown' : 'hand', item.id);
    }
  }
}

/** A queue so that only one print file is read at a time. */
function oneAtATime() {
  let queue = Promise.resolve();
  return (/** @type {() => Promise<any>} */ job) => {
    const next = queue.then(job);
    queue = next.catch((e) => console.error('Spülmenge:', errorText(e)));
    return next;
  };
}

/** /api/waste/scan: state, start, stop. @param {Core} core @param {ReturnType<typeof createScan>} scan */
function scanRoutes({ readBody, reply, getSettings }, scan) {
  return { scan: {
    /** State of the look-up. */
    GET: (/** @type {any} */ { res }) => reply(res, 200, scan.state),
    /** Start the look-up (only with the feature on). */
    POST: async (/** @type {any} */ { req, res }) => { await readBody(req); return reply(res, 200, isOn(getSettings(), 'waste') ? scan.start() : scan.state); },
    /** Stop the look-up. */
    DELETE: (/** @type {any} */ { res }) => reply(res, 200, scan.stop()),
  } };
}

/** Core part: flush and tower. @param {Core} core */
export function createPrintWaste(core) {
  const { db, getSettings } = core;
  const inTurn = oneAtATime();
  /** Is the feature on? */
  const wasteOn = () => isOn(getSettings(), 'waste');
  /** Read the file of a new print. @type {CorePrintWaste['wasteAfterPrint']} */
  function wasteAfterPrint(printId, body, archived = Promise.resolve()) {
    if (!wasteOn()) return Promise.resolve();
    return inTurn(async () => {
      await archived;
      const name = /** @type {any} */ (db.prepare('SELECT file_name FROM prints WHERE id = ?').get(printId))?.file_name;
      const full = name && fileOf(core, name);
      const plate = Number(body.plate_index) || plateOfPrint(db, printId);
      if (full) store(core, printId, await readWaste(full, plate), hintsOfItems(body.items || []));
    }).catch(() => {}); // already in the log; the print is booked
  }
  /** Waste of a period (undefined = feature off). @param {any} period */
  const wasteOfPeriod = (period) => { if (!wasteOn()) return undefined; const r = periodCondition(period, 'p.date'); return wasteReport(db, r.sql, r.args); };
  /** Waste between two days. @param {string} from @param {string} to */
  const wasteOfDays = (from, to) => (wasteOn() ? wasteReport(db, 'p.date BETWEEN ? AND ?', [from, to]) : undefined);
  const WASTE_ROUTES = scanRoutes(core, createScan(core, inTurn));
  /** Check or write the values typed when editing. */
  const wasteByHand = (/** @type {number} */ printId, /** @type {any} */ entries, /** @type {boolean} */ write) => byHand(core, printId, entries, write);
  Object.assign(core, /** @satisfies {CorePrintWaste} */ ({ wasteOn, wasteAfterPrint, wasteByHand, wasteOfPeriod, wasteOfDays, WASTE_ROUTES }));
}
