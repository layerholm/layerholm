// Capture prints: result (good/flawed/partial/failed), costs, book items per spool, link the order,
// save the preview image and put the file into the print archive; plus the per-spool usage log (usage_log).
// Entry points: createConsumptionLog, createPrintCapture (savePrint, resultFields) – core parts, created in lib/core/core.js (PARTS).
// Needs computeCost (lib/printing/print-costs.js), spoolCharge (lib/inventory/spool-booking.js), queueArchive (lib/printing/prints-archive.js, via core.late).
// Change/delete afterwards: lib/printing/prints-rebooking.js; automatic booking from the printer: lib/printing/print-auto-booking.js.
import { writeWhole } from '../core/write-failure.js';
import { MAX_PRINT_GRAMS, MAX_PRINT_NAME, MAX_PRINT_SECONDS, badGrams, tooManyGrams } from './print-limits.js';
import { strictChoice, strictNumber } from '../core/input-values.js';
import fs from 'node:fs';
import path from 'node:path';
import { plateThumb } from '../util/zip3mf.js';
import { gcodeThumb, gcodeEnds } from './gcode-meta.js';
import { errorText, parseAmount } from '../util/util.js';
import { spoolCharge } from '../inventory/spool-booking.js';
import { takeJobUse, returnStrayUse, strayReports } from '../inventory/job-use.js'; // Spoolman deductions of the job go back first, the booking takes the whole print
import { autoAssign } from '../inventory/product-assign.js';
import { savePlate } from '../util/print-plate.js';
import { activePrinters } from '../printers/empty-record.js';
import { addDays } from '../util/time-units.js';
import { fieldLabel } from '../util/field-labels.js';
import { cutText } from '../../shared/cut-text.js';
import { wasteColumns } from './waste-items.js';
import { cleanMark } from './print-rating.js';
import { wishCountStart } from '../guests/wish-counted.js';

/** @typedef {import('../core/types.js').DbRow} DbRow */
/** @typedef {import('../core/core.js').Core} Core */

/** measured power per print at most 100 kWh; no home printer needs more, larger values are typos */
const MAX_PRINT_ENERGY_WH = 100000;
/** Largest amount per item (20 kg) and longest print time (30 days): 99 999 999 g or 1e12 s produced million-level costs (F9d-07) */
/** the error message shows this many characters of an unreadable input */
/** at most this many small parts per print item */
const MAX_SMALL_PARTS = 10000;
/** maximum length of a print's name */
/**
 * There is no print job (job_id): 404 instead of a print without a job (audit run 9, F9e-01).
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {never}
 */
function orderMissing(HttpError) {
  throw new HttpError(404, 'Druck vom Drucker nicht gefunden');
}
/**
 * Read and check the item amounts (audit run 9, F9e-02/03/06): read like amounts ("1.000" = 1000 g as with the spool,
 * previously 1 g), unreadable or negative → 400 instead of silently 0 g, at most MAX_PRINT_GRAMS per spool (also across several
 * items of the same spool). An empty amount or 0 stays allowed (the item is skipped). Writes the parsed number back.
 * @param {Record<string, any>} body input (items is modified)
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {void}
 */
function quantitiesRead(body, HttpError) {
  if (body.items !== undefined && body.items !== null && !Array.isArray(body.items)) throw new HttpError(400, 'Positionen als Liste angeben');
  /** @type {Map<unknown, number>} */
  const perSpool = new Map();
  for (const it of body.items || []) {
    if (!it || typeof it !== 'object' || it.grams === undefined || it.grams === null || it.grams === '') continue;
    const g = parseAmount(it.grams);
    if (!Number.isFinite(g) || g < 0) throw new HttpError(400, badGrams(it.grams));
    it.grams = g;
    perSpool.set(it.spool_id, (perSpool.get(it.spool_id) || 0) + g);
  }
  if ([...perSpool.values()].some((g) => g > MAX_PRINT_GRAMS)) throw new HttpError(400, tooManyGrams());
}
/**
 * Check the inputs when capturing a print: amount per item, print time (unreadable or negative used to be silently 0), date at most tomorrow
 * (audit run 9, F9d-07). An empty print time stays allowed.
 * @param {Record<string, any>} body input
 * @param {string} date date read
 * @param {string} today YYYY-MM-DD
 * @param {(v: unknown) => number|null} parseNumber read a number with comma
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {void}
 */
function printInputCheck(body, date, today, parseNumber, HttpError) {
  quantitiesRead(body, HttpError);
  // "1,5" with a comma becomes a number, previously discarded (F9e-06)
  for (const k of ['energy_wh', 'grid_wh']) if (typeof body[k] === 'string' && body[k].trim()) body[k] = parseAmount(body[k]);
  for (const p of Array.isArray(body.parts) ? body.parts : []) { // small parts without an upper limit: 1e12 pieces produced 100 billion EUR (A9e-01)
    const n = parseAmount(p && p.qty);
    if (p && p.qty !== undefined && p.qty !== '' && !(n >= 0 && n <= MAX_SMALL_PARTS)) throw new HttpError(400, `Kleinteile: 0 bis ${MAX_SMALL_PARTS} Stück`);
  }
  const raw = body.duration_s;
  const duration = raw === undefined || raw === null || raw === '' ? 0 : parseNumber(raw);
  if (duration === null || !(duration >= 0 && duration <= MAX_PRINT_SECONDS)) throw new HttpError(400, 'Druckzeit: 0 bis 30 Tage');
  if (date > addDays(today, 1)) throw new HttpError(400, 'Das Datum liegt in der Zukunft');
}

/**
 * What createConsumptionLog registers in the core (scopes: see core in lib/core/core.js).
 * @typedef {object} CoreUsageLog
 * @property {(printId: number, it: DbRow) => number} deductedOf
 * @property {(before: number | null, after: number | null, grams: number) => number | null} deductedNow Amount actually deducted: difference before/after,
 *   at most grams.
 * @property {(spoolId: number, date: string | null, delta: number, after: number | null, source: string,
 *   printId?: number | null) => void} logUsage Write the consumption of a spool into the log (usage_log); delta 0 = nothing.
 */
/**
 * Usage per spool: what a print actually deducted, and entries in the usage log (usage_log).
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createConsumptionLog(core) {
  const { db, round2, today } = core;

  // How much did this print item actually deduct from the spool? New prints remember it (deducted_g);
  // for older ones from the usage log: if the spool ended at 0 afterwards, only the remainder from before,
  // and nothing if its weight was unknown then (a later weighing already shows what the print took).
  /**
   * Returns grams.
   * @param {number} printId
   * @param {DbRow} it print item (print_items)
   * @returns {number} grams
   */
  function deductedOf(printId, it) {
    if (it.deducted_g !== null && it.deducted_g !== undefined) return Number(it.deducted_g);
    const own = db.prepare("SELECT id, remaining_after FROM usage_log WHERE print_id = ? AND spool_id = ? AND source = 'print' ORDER BY id LIMIT 1").get(printId, it.spool_id);
    if (own && own.remaining_after === null) return 0;
    if (!own || own.remaining_after > 0) return it.grams;
    const prev = db.prepare('SELECT remaining_after FROM usage_log WHERE spool_id = ? AND id < ? AND remaining_after IS NOT NULL ORDER BY id DESC LIMIT 1').get(it.spool_id,
      own.id);
    return prev && prev.remaining_after >= 0 && prev.remaining_after < it.grams ? round2(prev.remaining_after) : it.grams;
  }
  /**
   * Amount actually deducted: difference before/after, at most grams.
   * @param {number|null} before
   * @param {number|null} after
   * @param {number} grams
   * @returns {number|null} null = unknown
   */
  const deductedNow = (before, after, grams) => (before === null || after === null ? null : round2(Math.min(grams, before - after)));

  /**
   * Write the consumption of a spool into the usage log (usage_log); delta 0 = nothing.
   * @param {number} spoolId
   * @param {string|null} date YYYY-MM-DD (empty = today)
   * @param {number} delta Grams (− used/booked off, + credited; evaluations count only negative values)
   * @param {number|null} after remainder afterwards
   * @param {string} source e.g. print, manual, scale
   * @param {number|null} [printId]
   * @returns {void}
   */
  function logUsage(spoolId, date, delta, after, source, printId = null) {
    if (!delta && source !== 'print-undo' && source !== 'manual') return; // 0 g: print no longer counts, or weighed by hand
    db.prepare('INSERT INTO usage_log (spool_id, date, delta_g, remaining_after, source, print_id) VALUES (?, ?, ?, ?, ?, ?)')
      .run(spoolId, date || today(), round2(delta), after === null || after === undefined ? null : round2(after), source, printId);
  }

  Object.assign(core, /** @satisfies {CoreUsageLog} */ ({ deductedOf, deductedNow, logUsage }));
}

/**
 * Is the measured power from the input (API, interface) plausible? A typo like 1e9 Wh otherwise produced 320 000 EUR of power,
 * which went into the calculation and the evaluation. Empty stays allowed (then the job's value or the flat rate).
 * @param {Record<string, any>} body input
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {void}
 */
function checkEnergyInput(body, HttpError) {
  for (const key of ['energy_wh', 'grid_wh']) {
    if (body[key] === undefined || body[key] === null || body[key] === '') continue;
    const wh = parseAmount(body[key]); // "1,5" with a comma like everywhere, previously a silent value 0 (F9e-06)
    if (!Number.isFinite(wh) || wh < 0 || wh > MAX_PRINT_ENERGY_WH) throw new HttpError(400, `${fieldLabel(key)}: 0 bis ${MAX_PRINT_ENERGY_WH} Wh`);
  }
}
/**
 * Is the print marked as a sale? Empty = private, an unknown word is refused.
 * @param {any} v input (true, 1, '1', 'on', 'selling' = sale; false, 0, '0', 'private' = private)
 * @returns {0|1} 1 = sale
 */
function isSale(v) {
  if ([true, 1, '1', 'on'].includes(v)) return 1;
  if ([false, 0, '0'].includes(v)) return 0;
  return strictChoice(v, ['private', 'selling'], 'Zweck') === 'selling' ? 1 : 0;
}

/**
 * What createPrintCapture registers in the core (scopes: see core in lib/core/core.js).
 * @typedef {object} CorePrintCapture
 * @property {string[]} REASONS
 * @property {(body: object, prev?: object | null) => object} resultFields Result fields of a print (success, flawed, waste_pct, parts_ok/total, fail_reason).
 * @property {(v: any) => 0 | 1} isSale
 * @property {string} THUMB_DIR
 * @property {(body: object, alongside?: (printId: number) => void) => { id: number; cost: object; emptied: object[]; unknown: object[]; }} savePrint Capture a print:
 *   calculate costs, create print and items, debit spools, archive the file. alongside writes what belongs to the booking, in its transaction.
 */

/**
 * Share the booking with the spools that took over, inside the transaction of the capture. The split has its own savepoint: an error
 * takes back the split only, the print stays.
 * @param {(jobId: number, printId: number) => unknown} split applyBackupSplit
 * @param {number} jobId ended job
 * @param {number} printId print
 * @returns {void}
 */
function shareSpools(split, jobId, printId) {
  try { split(jobId, printId); } catch (e) { console.error('Ersatzrolle:', errorText(e)); }
}
/**
 * What the printer reported during this job on spools the input does not name.
 * @param {{ db: any, getRow: Function, spoolLabel: Function }} deps
 * @param {any} body input of the preview: job_id, items
 * @returns {Array<{ spool_id: number, grams: number, label: string }>}
 */
export function strayUseOf({ db, getRow, spoolLabel }, body) {
  const named = (body.items || []).filter((i) => i && i.spool_id && (Number(i.grams) || 0) > 0).map((i) => Number(i.spool_id));
  if (!body.job_id || !named.length) return [];
  return strayReports(db, Number(body.job_id), named).map((r) => {
    const s = getRow('spools', r.spool_id);
    return s ? { ...r, label: spoolLabel(s) } : null;
  }).filter(Boolean);
}

/** Input of a change: reason and part counts that were not sent stay as stored, a sent empty value empties. @param {any} body @param {any} prev */
const withStored = (body, prev) => (prev ? { fail_reason: prev.fail_reason, parts_ok: prev.parts_ok, parts_total: prev.parts_total, ...body } : body);
/** from this many missing grams a spool counts as "please weigh" (small rounding remainders do not) */
const WEIGH_THRESHOLD_G = 1;
/** Stand-in where the capture is built without the waste part (some tests): no print file is read. */
const NO_WASTE = () => {};
/** Was a stored failed print "partly good"? @param {Record<string, any>} prev @returns {boolean} */
const wasPartial = (prev) => Boolean(prev.parts_total && prev.parts_ok != null) || (prev.waste_pct > 0 && prev.waste_pct < 100);
/**
 * Parts on the plate of a print that is good or failed as a whole: parts_total without parts_ok. A print that counts on a wish keeps the number
 * when it is rated anew.
 * @param {string} result
 * @param {Record<string, any>} body input
 * @param {number} total
 * @param {Record<string, any>|null} prev previous print
 * @returns {number|null}
 */
const plateParts = (result, body, total, prev) => (result !== 'partial' && total > 0 && (prev?.wish_part_id || (body.parts_ok ?? '') === '') ? total : null);
/**
 * Capture prints: result (good/failed), preview image, project, book items per spool, link the order.
 * The printed file then goes into the print archive (queueArchive, lib/printing/prints-archive.js).
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createPrintCapture(core) {
  const {
    ctx, parseNumber, HttpError, DATA_DIR, PRINTFILES_DIR, db, round2, getRow, today, transaction, storage, effRemaining, spoolLabel, deductedNow, logUsage,
    computeCost, safeName, isGcode, deleteFile, getSettings,
  } = core;
  // Parts that are created only later (queueArchive: createPrintArchive right after): looked up at call time
  const { stockTick, applyBackupSplit, queueArchive, wasteAfterPrint = NO_WASTE } = core.late;

  // ---------- Prints ----------
  // Result of a print: good, with flaws (usable), partially good (x of y parts) or failed print
  const REASONS = ['Haftung', 'Stringing', 'Verstopfung', 'Filamentende', 'Überhänge', 'Oberfläche', 'Maßhaltigkeit', 'Sonstiges'];
  const RESULTS = ['good', 'flawed', 'partial', 'failed'];
  /**
   * Result from the input: result directly, otherwise from success, otherwise the stored value (prev), otherwise "good".
   * @param {object} body input
   * @param {object|null} prev previous print (when changing)
   * @returns {string} good | flawed | partial | failed
   */
  function resultOf(body, prev) {
    let result = body.result;
    if (!result) {
      if ('success' in body) result = body.success === false || body.success === 0 || body.success === '0' ? 'failed' : 'good';
      else if (prev) result = prev.success ? (prev.flawed ? 'flawed' : 'good') : (wasPartial(prev) ? 'partial' : 'failed');
      else result = 'good';
    }
    if (!RESULTS.includes(result)) throw new HttpError(400, 'Ergebnis: good, flawed, partial oder failed');
    return result;
  }
  /**
   * Result fields of a print (success, flawed, waste_pct, parts_ok/total, fail_reason).
   * @param {object} input result or success, parts_ok, parts_total, fail_reason
   * @param {object|null} [prev] previous print
   * @returns {object} fields for the prints table
   * @throws {HttpError} 400 for "partially good" without a sensible part count
   */
  function resultFields(input, prev = null) {
    const body = withStored(input, prev), result = resultOf(body, prev);
    const total = strictNumber(body.parts_total, 'Anzahl Teile', { min: 0, whole: true }) ?? 0;
    let ok = strictNumber(body.parts_ok, 'Gute Teile', { min: 0, whole: true }) ?? 0;
    let waste = 0, pOk = null, pTotal = plateParts(result, body, total, prev);
    const given = body.fail_reason ? cutText(String(body.fail_reason), 60) : null;
    if (result === 'flawed') return { success: 1, flawed: 1, waste_pct: 0, parts_ok: null, parts_total: pTotal, fail_reason: given };
    if (result === 'failed') waste = 100;
    if (result === 'partial') {
      if (!total) throw new HttpError(400, 'Bei „Teilweise gut“ die Anzahl der Teile angeben');
      ok = Math.min(ok, total);
      if (ok >= total) throw new HttpError(400, 'Bei „Teilweise gut“ muss mindestens ein Teil misslungen sein. Ist alles brauchbar, aber nicht perfekt, wähle „Mit Mängeln“');
      pOk = ok; pTotal = total;
      waste = Math.round(((total - ok) / total) * 1000) / 10;
    }
    const reason = result === 'good' ? null : (REASONS.includes(body.fail_reason) ? body.fail_reason : given);
    return { success: result === 'good' ? 1 : 0, flawed: 0, waste_pct: waste, parts_ok: pOk, parts_total: pTotal, fail_reason: reason };
  }

  const THUMB_DIR = path.join(DATA_DIR, 'photos');
  /**
   * Save the plate's preview image from the print file as the print's photo (errors only go to the log).
   * @param {number} printId
   * @param {string} fileName file in the share
   * @param {number} plateNo plate number (from 1)
   * @returns {void}
   */
  function saveThumb(printId, fileName, plateNo) {
    try {
      const full = path.join(PRINTFILES_DIR, safeName(fileName));
      if (!fs.existsSync(full)) return;
      const img = isGcode(fileName) ? gcodeThumb(gcodeEnds(fs.readFileSync(full)).toString('utf8')) : plateThumb(fs.readFileSync(full), plateNo);
      if (!img || !storage.canWrite(img.length)) return;
      fs.mkdirSync(THUMB_DIR, { recursive: true });
      const f = `preview-${printId}.png`;
      writeWhole(path.join(THUMB_DIR, f), img);
      db.prepare('UPDATE prints SET thumb = ? WHERE id = ?').run(f, printId);
    } catch (e) { console.error('Vorschaubild:', errorText(e)); }
  }
  /**
   * Project of the new print: given or, with a name, newly created.
   * @param {object} body project_id or new_project_name
   * @returns {number|null}
   */
  function projectForNewPrint(body) {
    const projectId = body.project_id ? Number(body.project_id) : null;
    const newName = body.new_project_name ? String(body.new_project_name).trim() : '';
    if (projectId || !newName) return projectId;
    return Number(db.prepare('INSERT INTO projects (name) VALUES (?)').run(newName).lastInsertRowid);
  }
  /**
   * Create the row in prints (base data, costs, result).
   * @param {object} body input
   * @param {{name: string, date: string, duration: number, cost: object, rf: object}} p processed values
   * @returns {number} ID of the print
   */
  function insertPrintRow(body, { name, date, duration, cost, rf }) {
    const grams = round2(cost.items.reduce((s, i) => s + i.grams, 0));
    const id = Number(db.prepare(`INSERT INTO prints (printer_id, name, date, duration_s, success, plate_id, hotend_ids, project_id, notes, grams,
      cost_material, cost_depreciation, cost_consumables, cost_power, cost_markup, cost_total, file_name, wear_cost, wear_maint)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      cost.rates.printer ? cost.rates.printer.id : null, name, date, duration, rf.success,
      body.plate_id ? Number(body.plate_id) : null, JSON.stringify((body.hotend_ids || []).map(Number)), projectForNewPrint(body),
      body.notes ? String(body.notes) : null, grams, cost.material, cost.depreciation, cost.consumables, cost.power, cost.markup, cost.total,
      body.file_name || null, cost.wear?.cost ?? null, cost.wear?.maint ?? null).lastInsertRowid);
    // planned print time according to the slicer, only together with the real print time from the printer (for the experience value)
    const planned = Math.round(parseNumber(body.planned_s) || 0);
    db.prepare(`UPDATE prints SET waste_pct = ?, parts_ok = ?, parts_total = ?, fail_reason = ?, flawed = ?, sale = ?, energy_wh = ?, grid_wh = ?, planned_s = ?,
      cost_parts = ?, mark = ? WHERE id = ?`)
      .run(rf.waste_pct, rf.parts_ok, rf.parts_total, rf.fail_reason, rf.flawed, isSale(body.sale), cost.energy_wh, cost.grid_wh, planned > 0 && body.job_id ? planned :
      null, cost.parts || null, cleanMark(body.mark), id);
    return autoAssign(db, getSettings(), savePlate(db, id, body, name, getRow), body.file_name);
  }
  /**
   * Mark the printer's job as captured.
   * @param {object} body job_id or file_name
   * @param {number} printId new print
   * @returns {number|null} the job if it has already ended: its spools are then shared once the items are booked
   */
  function linkPrintJob(body, printId) {
    if (!body.job_id) {
      // only the most recent open job of this file: the same file printed twice → the second job stays open
      // and can be captured with its job_id (previously all attached to the first print, the own capture gave 409)
      if (body.file_name) {
        db.prepare(`UPDATE printer_jobs SET print_id = ? WHERE id = (SELECT id FROM printer_jobs WHERE file_name = ? AND print_id IS NULL
          ORDER BY id DESC LIMIT 1)`).run(printId, body.file_name);
      }
      return null;
    }
    // The same job may be captured only once (double click, two devices, auto booking + manual capture), otherwise
    // the spool would be charged several times. Runs inside the transaction of savePrint: the error rolls back the new print.
    // A deleted print (trash) releases the job again.
    const linked = db.prepare('SELECT p.id FROM printer_jobs j JOIN prints p ON p.id = j.print_id WHERE j.id = ?').get(Number(body.job_id));
    if (linked) throw new HttpError(409, `Dieser Druck ist schon als Druck #${linked.id} erfasst`);
    db.prepare('UPDATE printer_jobs SET print_id = ? WHERE id = ?').run(printId, Number(body.job_id));
    const job = getRow('printer_jobs', Number(body.job_id));
    return job && job.ended_at ? job.id : null;
  }
  /**
   * Deduct a position's filament from the spool (create item, remaining weight, status, usage log).
   * @param {number} printId print
   * @param {{spool_id: number, grams: number, cost: number, flush_g?: number, tower_g?: number}} it item
   * @param {string} date print date
   * @param {{emptied: object[], unknown: object[]}} out collects emptied spools / spools with unknown remainder
   * @returns {void}
   */
  function bookPrintItem(printId, it, date, out) {
    const s = getRow('spools', it.spool_id);
    if (!s) return;
    const before = effRemaining(s);
    const after = spoolCharge(db, s, it.grams, before, date);
    db.prepare('INSERT INTO print_items (print_id, spool_id, label, grams, cost, deducted_g, flush_g, tower_g, waste_source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(printId, s.id, spoolLabel(s), it.grams, it.cost, deductedNow(before, after, it.grams), ...wasteColumns(it));
    logUsage(s.id, date, -it.grams, after, 'print', printId);
    // according to the app the spool is not enough, but the printer did print: remember the shortfall (hint "please weigh")
    if (before !== null && it.grams - before > WEIGH_THRESHOLD_G) {
      db.prepare('UPDATE spools SET weigh_g = ? WHERE id = ?').run(round2((Number(getRow('spools', s.id).weigh_g) || 0) + it.grams - before), s.id);
    }
    if (after === 0) out.emptied.push({ id: s.id, label: spoolLabel(s) });
    if (after === null) out.unknown.push({ id: s.id, label: spoolLabel(s) });
  }
  /**
   * After capturing: save the preview image, archive the file and take it out of the share.
   * @param {Record<string, any>} body file_name, job_id, plate_index, delete_file, items (with filament numbers of the file)
   * @param {number} printId print
   * @returns {void}
   */
  function afterPrintFile(body, printId) {
    if (!body.file_name) return;
    // save the plate's preview image before the file is gone
    const job = body.job_id ? getRow('printer_jobs', Number(body.job_id)) : null;
    saveThumb(printId, body.file_name, Number(body.plate_index) || (job && job.plate) || 1);
    // print file into the archive (for reprinting) before it disappears from the share, in the background: copying a large 3MF
    // to a share takes time, the answer to "capture print" should not wait for it
    const fileName = body.file_name;
    wasteAfterPrint(printId, body, queueArchive(fileName, body.delete_file === false ? null : () => {
      try { deleteFile(fileName); } catch { /* file already gone, nothing left to do */ }
    }));
  }
  /**
   * Everything the capture writes, in one transaction: print, job, items, what belongs to the booking, share of a replacement spool.
   * @param {object} body input
   * @param {{name: string, date: string, duration: number, cost: any, rf: object}} row processed values
   * @param {{emptied: object[], unknown: object[]}} booked collects spools
   * @param {(printId: number) => void} [alongside]
   * @returns {number} ID of the print
   */
  function writePrint(body, row, booked, alongside) {
    return transaction(() => {
      const id = insertPrintRow(body, row);
      const ended = linkPrintJob(body, id), settle = takeJobUse(db, id, row.cost.items);
      for (const it of row.cost.items) bookPrintItem(id, it, row.date, booked);
      wishCountStart(db, id, body); // after the job is linked: a print of the printer is counted by the queue
      alongside?.(id); // before the split: it reads what the app booked on its own
      if (ended) shareSpools(applyBackupSplit, ended, id);
      return returnStrayUse(db, id, body.return_reported), settle(), id; // first the reports the person calls wrong (asked before saving, strayUseOf)
    });
  }
  /**
   * Capture a print: calculate costs, create print and items, debit spools, archive the file.
   * @param {object} body input from form, Telegram or job from the printer
   * @param {(printId: number) => void} [alongside] further writes that belong to the booking
   * @returns {{id: number, cost: object, emptied: object[], unknown: object[]}}
   */
  function savePrint(body, alongside) {
    const date = ctx.cleanValue('date', body.date, 'date') || today();
    checkEnergyInput(body, HttpError); printInputCheck(body, date, today(), parseNumber, HttpError); // F9d-07, F9e-02/03: check the amounts before anything reads them
    const items = (body.items || []).filter((i) => i && i.spool_id && (Number(i.grams) || 0) > 0);
    const name = cutText(String(body.name || '').trim(), MAX_PRINT_NAME) || 'Druck'; // length was unbounded and filled the database (F9e-06)
    const duration = Math.max(0, Math.round(parseNumber(body.duration_s) || 0));
    const printer = activePrinters(db)[0];
    const jobRow = body.job_id ? getRow('printer_jobs', Number(body.job_id)) || orderMissing(HttpError) : null; // invented job_id bypassed the lock (F9e-01)
    // printer: given, otherwise the job's (several printers), otherwise the first
    const printerId = Number(body.printer_id) || (jobRow && jobRow.printer_id) || (printer && printer.id);
    // measured power from the input (API, interface) counts like in the preview prints/preview, otherwise the job's
    const cost = computeCost({ duration_s: duration, items, printer_id: printerId, job_id: body.job_id, name, energy_wh: body.energy_wh, grid_wh: body.grid_wh,
      ...(Array.isArray(body.parts) ? { parts: body.parts } : {}) });
    const booked = { emptied: [], unknown: [] };
    const rf = resultFields(body);
    const res = writePrint(body, { name, date, duration, cost, rf }, booked, alongside);
    afterPrintFile(body, res);
    stockTick(); // spool almost empty now / type below minimum stock?
    return { id: res, cost, emptied: booked.emptied, unknown: booked.unknown };
  }

  Object.assign(core, /** @satisfies {CorePrintCapture} */ ({ REASONS, resultFields, isSale, THUMB_DIR, savePrint }));
}
