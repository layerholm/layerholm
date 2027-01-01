// Change or delete recorded prints afterwards: rebook filament (spool/grams), recompute costs for a new duration,
// credit spools back on deletion (trash).
// Entry point: createPrintRebooking (updatePrint, rebookPrintItems, costsNewCompute, deletePrint), core part, created in lib/core/core.js (PARTS).
// Needs spoolCharge (lib/inventory/spool-booking.js), durationCosts and costRates (lib/printing/print-costs.js), usage log (lib/printing/prints-capture.js).
// Why the name: not to be confused with createPrintBooking (lib/printing/print-auto-booking.js), which books printer jobs automatically or by button.
import { usedRow } from '../inventory/vat-price.js';
import { MAX_PRINT_NAME, changedLimitsCheck, gramsChanged, withSpoolLimit } from './print-limits.js';
import { nominalWeight, pricePerGram, durationCosts } from './print-costs.js';
import { restRound, spoolCharge, printLineOf, handSince, handOpened, unknownRestFit, creditCeiling } from '../inventory/spool-booking.js';
import { mustExist } from '../http/http-error.js';
import { withSpool, emptiedBefore } from '../db/trashed-spool.js';
import { strictNumber } from '../core/input-values.js';
import { cleanMark, cleanRating } from './print-rating.js';
import { UNSEEN_NOTE } from './job-resume.js';
import { cutText } from '../../shared/cut-text.js';
import { recostAround } from '../inventory/product-costs.js';
import { givenAround, answerCounts } from '../guests/wish-given.js';
import { reprintWithdraw, reprintRated } from './reprint-withdraw.js';
import { wishRecount } from '../guests/wish-counted.js';

/** Does the change name the result itself? @param {any} body */
const sendsRating = (body) => 'success' in body || 'result' in body;
/** Gram amounts closer than this are the same */
const SAME_G = 0.01;
/** A rated print drops the request to check it. @param {Record<string, any>} f changed fields @param {Record<string, any>} p print before @returns {Record<string, any>} */
const withoutUnseenNote = (f, p) => (f.review === 0 && (f.notes ?? p.notes) === UNSEEN_NOTE ? { ...f, notes: null } : f);

/**
 * Store the changed fields of a print. A new project also changes what the finished pieces cost the projects.
 * @param {{ db: import('../core/types.js').Db, transaction: <T>(fn: () => T) => T }} at
 * @param {Record<string, any>} p print before
 * @param {number} id
 * @param {Record<string, any>} f changed fields
 * @returns {void}
 */
function writeChanges({ db, transaction }, p, id, f) {
  const keys = Object.keys(f);
  if (!keys.length) return;
  /** The update itself. */
  const write = () => {
    db.prepare(`UPDATE prints SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => f[k]), id);
  };
  if (!('project_id' in f) || f.project_id === p.project_id) { write(); return; }
  transaction(() => recostAround(db, id, write));
}

/** @typedef {import('../core/types.js').DbRow} DbRow */
/** @typedef {import('../core/core.js').Core} Core */

/**
 * What createPrintRebooking registers in the core (for the areas see the core in lib/core/core.js).
 * @typedef {object} CorePrintRebooking
 * @property {(p: object, changes: object[]) => object[]} rebookPrintItems Change the filament of a recorded print afterwards (another spool and/or another gram amount).
 * @property {(id: number, body: object) => object} updatePrint Change a print; with items the filament positions are rebooked.
 * @property {(id: number) => DbRow} costsNewCompute Recompute the costs of a print with unchanged duration.
 * @property {(id: number, restore: boolean) => { ok: true; trash_id: number | null; }} deletePrint Delete a print (into the trash);
 *   with restore the spools get their filament back.
 */
/** Write the changes; a wish and a waiting reprint follow the new counts and result. @param {any} core @param {any} p @param {number} id @param {any} f */
function writeFollowed(core, p, id, f) {
  const { db, transaction } = core;
  transaction(() => {
    givenAround(db, id, () => {
      reprintRated(core, p, f);
      writeChanges({ db, transaction }, p, id, f);
      answerCounts(db, p, f);
    });
    wishRecount(db, id); // after the answer: pieces it no longer gives up are open again
  });
}

/**
 * Delete the rows of a print. Bookings that took its pieces out of the stock get new figures, and a wish gets back what "do not print again" took.
 * @param {any} db
 * @param {number} id
 * @param {() => void} [before] further removal that has to run while the print still counts
 * @returns {void}
 */
export function removePrintRows(db, id, before) {
  givenAround(db, id, () => recostAround(db, id, () => {
    before?.();
    wishRecount(db, id, true);
    db.prepare('DELETE FROM print_items WHERE print_id = ?').run(id);
    db.prepare('DELETE FROM prints WHERE id = ?').run(id);
  }));
}

/**
 * Positions of a stored print: give a spool its filament back, add a forgotten position, remove it again.
 * @param {Core} core
 * @param {{ creditSpool: Function, debitSpool: (s: object, grams: number, p: object) => { before: number|null, after: number|null } }} book
 */
function createItemExtras(core, { creditSpool, debitSpool }) {
  const { db, round2, HttpError, getRow, spoolLabel, deductedOf, deductedNow } = core;
  /**
   * Take a position's filament off its spool again: the spool gets the amount back, its own line in the usage log goes.
   * @param {Record<string, any>} p Print
   * @param {Record<string, any>} it Position
   * @returns {void}
   */
  function giveBack(p, it) {
    if (it.spool_id) withSpool(db, it.spool_id, () => {
      const old = /** @type {DbRow} */ (getRow('spools', it.spool_id));
      if (old.remaining_g !== null) creditSpool(old, round2(Number(old.remaining_g) + deductedOf(p.id, it)), p);
    });
    dropUsage(p.id, it);
  }
  /** Delete the usage of one position; other positions of the print on the same spool keep theirs. @param {number} printId @param {any} it */
  function dropUsage(printId, it) {
    if (!db.prepare('SELECT 1 FROM print_items WHERE print_id = ? AND spool_id = ? AND id <> ?').get(printId, it.spool_id, it.id)) {
      db.prepare("DELETE FROM usage_log WHERE print_id = ? AND spool_id = ? AND source = 'print'").run(printId, it.spool_id);
      return;
    }
    // a spool that ran empty has a second line: what the app still thought was on it
    const written = Number(it.deducted_g ?? it.grams) - it.grams;
    for (const grams of written > SAME_G ? [it.grams, written] : [it.grams]) {
      db.prepare('DELETE FROM usage_log WHERE id = ?').run(printLineOf(db, printId, it.spool_id, grams) ?? null);
    }
  }
  /**
   * Add a forgotten position to a stored print and charge the spool.
   * @param {Record<string, any>} p Print
   * @param {{spool_id?: number|string, grams?: number|string}} ch spool and grams
   * @returns {object|null} {id, label} of the spool that became empty because of it, otherwise null
   * @throws {HttpError} 400 spool or grams missing, spool already part of the print
   */
  function addPrintItem(p, ch) {
    const s = ch.spool_id ? getRow('spools', Number(ch.spool_id)) : null;
    const grams = gramsChanged(ch.grams, 0, HttpError);
    if (!s || !(grams > 0)) throw new HttpError(400, 'Wähl die Rolle und gib die Gramm an');
    if (db.prepare('SELECT 1 FROM print_items WHERE print_id = ? AND spool_id = ?').get(p.id, s.id)) {
      throw new HttpError(400, 'Diese Rolle steht schon im Druck. Ändere dort die Gramm.');
    }
    const { before, after } = debitSpool(s, grams, p);
    db.prepare('INSERT INTO print_items (print_id, spool_id, label, grams, cost, deducted_g) VALUES (?, ?, ?, ?, ?, ?)').run(p.id, s.id, spoolLabel(s), grams,
      round2(grams * pricePerGram(usedRow(db, s))), deductedNow(before, after, grams));
    return after === 0 ? { id: s.id, label: spoolLabel(s) } : null;
  }
  /**
   * Remove a position: by its number (button in the window of the print) or by its spool (the way back after adding it).
   * @param {Record<string, any>} p Print
   * @param {{id?: number|string, spool_id?: number|string, added_g?: number}} ch position or spool; added_g = only as long as the position is still as it was added
   * @returns {null}
   * @throws {HttpError} 404 position missing, 409 changed since it was added
   */
  function removePrintItem(p, ch) {
    const by = ch.id ? 'id' : 'spool_id';
    const it = mustExist(db.prepare(`SELECT * FROM print_items WHERE print_id = ? AND ${by} = ?`).get(p.id, Number(ch[by])), 'Position im Druck nicht gefunden');
    if (ch.added_g !== undefined) refuseChangedSince(p, it, Number(ch.added_g));
    giveBack(p, it);
    db.prepare('DELETE FROM print_items WHERE id = ?').run(it.id);
    return null;
  }
  /** "Undo" of an added position: refuse if its grams changed or the spool was weighed or corrected since. */
  function refuseChangedSince(/** @type {any} */ p, /** @type {any} */ it, /** @type {number} */ added) {
    const line = printLineOf(db, p.id, it.spool_id, it.grams);
    if (Math.abs(it.grams - added) < SAME_G && line && !handSince(db, it.spool_id, line)) return;
    throw new HttpError(409, 'Rückgängig geht nicht mehr: Position oder Rolle wurden inzwischen geändert. Nichts wurde geändert.');
  }
  /**
   * New grams for a position whose spool is gone for good: there is no stock to move, the material cost follows the grams.
   * `deducted_g` keeps what was once taken from the spool.
   * @param {Record<string, any>} it Position
   * @param {number|null} spoolId spool asked for
   * @param {number} grams
   * @returns {null}
   * @throws {HttpError} 400 another spool was asked for and does not exist
   */
  function regramGone(it, spoolId, grams) {
    if (spoolId !== it.spool_id) throw new HttpError(400, 'Rolle nicht gefunden');
    const cost = it.grams ? round2((it.cost * grams) / it.grams) : 0;
    db.prepare('UPDATE print_items SET grams = ?, cost = ?, deducted_g = COALESCE(deducted_g, grams) WHERE id = ?').run(grams, cost, it.id);
    return null;
  }
  return { giveBack, addPrintItem, removePrintItem, regramGone };
}

/**
 * New duration or another printer of a recorded print: depreciation, power and the sum follow.
 * @param {Record<string, any>} p previous print
 * @param {Record<string, any>} body input
 * @param {{ getRow: Function, HttpError: any, costRates: Function, priceOf: (printId: number, durationS: number) => number|null }} deps priceOf: price of the job of a print
 * @returns {Record<string, any>} column → new value
 * @throws {Error} HttpError 400 for a printer that does not exist
 */
function timeAndPrinterChanges(p, body, { getRow, HttpError, costRates, priceOf }) {
  /** @type {Record<string, any>} */
  const f = {};
  if (body.printer_id && Number(body.printer_id) !== p.printer_id) {
    if (!getRow('printers', Number(body.printer_id))) throw new HttpError(400, 'Drucker nicht gefunden');
    f.printer_id = Number(body.printer_id);
  }
  if ('duration_s' in body) f.duration_s = Math.round(strictNumber(body.duration_s, 'Druckzeit') ?? 0);
  if ('duration_s' in f || 'printer_id' in f) Object.assign(f, durationCosts(p, f.duration_s ?? p.duration_s,
    costRates(f.printer_id ?? p.printer_id, priceOf(p.id, f.duration_s ?? p.duration_s))));
  return f;
}
/**
 * Filament back to the spools of a print that is deleted (also to spools that lie in the trash).
 * @param {Core} core
 * @param {(s: any, sum: number, print: Record<string, any>) => void} creditSpool
 * @returns {(p: Record<string, any>, items: Record<string, any>[], id: number) => { debits: object[], debits_print_id: number }}
 */
function createPrintCredit(core, creditSpool) {
  const { db, round2, today, logUsage, deductedOf } = core;
  /** A spool that is in the table (withSpool makes sure). @param {number} id @returns {DbRow} */
  const spoolRow = (id) => /** @type {DbRow} */ (core.getRow('spools', id));
  /** State of a spool before the deletion (status, remainder, days) for the trash. @param {number} sid */
  function spoolBefore(sid) {
    const s = spoolRow(sid);
    const emptied = s.status === 'empty' ? s.emptied_at : emptiedBefore(db, sid);
    return { prev: { status: s.status, remaining_g: s.remaining_g, opened_at: s.opened_at, emptied_at: s.emptied_at }, ...(emptied ? { emptied } : {}) };
  }
  /**
   * Credit the filament of one position back to its spool.
   * @param {Record<string, any>} p Print
   * @param {Record<string, any>} it Position
   * @param {number} id Print ID (as requested)
   * @returns {number} grams the remainder went up (less than the position if the spool is full)
   */
  function creditPosition(p, it, id) {
    const s = spoolRow(it.spool_id);
    const known = s.remaining_g !== null, back = known ? deductedOf(id, it) : 0; // nothing to credit: the print still counts no more
    const sum = known ? round2(Number(s.remaining_g) + back) : null, after = sum === null ? null : Math.min(creditCeiling(db, /** @type {any} */ (s), nominalWeight(s), p.id), sum);
    if (sum !== null) creditSpool(s, sum, p);
    logUsage(it.spool_id, today(), back, after, 'print-undo', id);
    unknownRestFit(db, it.spool_id);
    if (!known) return 0;
    const now = spoolRow(it.spool_id);
    return round2((now.remaining_g ?? nominalWeight(now)) - Number(s.remaining_g)); // no remainder any more: new again, full
  }
  /** Positions in order; `debits` is what the trash deducts again on restore. */
  return (p, items, id) => {
    // whoever weighs or corrects the spool after this line knows its remainder: a restore then charges nothing
    const mark = Number(/** @type {any} */ (db.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM usage_log').get()).id);
    const before = new Map(), debits = /** @type {object[]} */ ([]);
    for (const it of items.filter((x) => x.spool_id)) {
      withSpool(db, it.spool_id, () => {
        if (!before.has(it.spool_id)) before.set(it.spool_id, spoolBefore(it.spool_id));
        const grams = deductedOf(id, it);
        const credited = creditPosition(p, it, id);
        if (it.grams > 0) debits.push({ spool_id: it.spool_id, grams, credited, date: p.date, mark, ...before.get(it.spool_id) });
      });
    }
    return { debits, debits_print_id: id };
  };
}

/**
 * Change or delete recorded prints afterwards: rebook filament (spool/grams), recompute costs for a new
 * duration, credit spools back on deletion.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createPrintRebooking(core) {
  const {
    ctx, db, round2, HttpError, getRow, transaction, today, trash, effRemaining, spoolLabel, deductedNow, logUsage, costRates, resultFields,
    isSale,
  } = core;

  // Change the filament of a recorded print afterwards (another spool and/or another gram amount):
  // the old spool gets the amount back, the new spool is charged, material costs are recomputed.
  /**
   * Book credited filament back onto the spool. Opened by this print and exactly full again: "new" (more = weighed since); booked out: "opened".
   * @param {object} s Spool (state before booking back)
   * @param {number} sum Remaining weight plus the credit, not capped
   * @param {Record<string, any>} print the print (id, date)
   */
  function creditSpool(s, sum, { id, date: printDate }) {
    const full = nominalWeight(s), after = Math.min(creditCeiling(db, /** @type {any} */ (s), full, id), sum);
    if (sum <= s.remaining_g) return; // nothing comes back: an empty spool stays empty
    if (Math.abs(sum - full) < 0.01 && s.opened_at === printDate && s.status !== 'empty' && !handOpened(db, s.id)) {
      db.prepare("UPDATE spools SET status = 'new', opened_at = NULL, remaining_g = NULL WHERE id = ?").run(s.id);
      return;
    }
    db.prepare(`UPDATE spools SET remaining_g = ?${s.status === 'empty' ? ", status = 'opened', emptied_at = NULL" : ''} WHERE id = ?`).run(restRound(after), s.id);
    if (s.status === 'empty') core.onSpoolRevived(s.id);
  }
  /**
   * Charge the spool with the new amount (a new spool becomes "opened").
   * @param {object} s Spool
   * @param {number} grams Amount
   * @param {object} p Print (id, date)
   * @returns {{before: number|null, after: number|null}} Remainder before/after (null = unknown)
   */
  function debitSpool(s, grams, p) {
    const before = effRemaining(s);
    const after = spoolCharge(db, s, grams, before, p.date);
    logUsage(s.id, p.date, -grams, after, 'print', p.id);
    return { before, after };
  }
  const extra = createItemExtras(core, { creditSpool, debitSpool }), creditPrintSpools = createPrintCredit(core, creditSpool);
  /**
   * Rebook one position: the old spool gets its amount back, the new spool (or the same one with a new amount) is charged.
   * @param {object} p Print
   * @param {{id?: number|string, spool_id?: number|string, grams?: number|string, remove?: boolean}} ch Change of the position
   * @returns {object|null} {id, label} of the spool that became empty because of it, otherwise null
   * @throws {HttpError} 404 position missing, 400 spool missing
   */
  function rebookPrintItem(p, ch) {
    if (ch.remove) return extra.removePrintItem(p, ch);
    if (!ch.id) return extra.addPrintItem(p, ch);
    const it = mustExist(db.prepare('SELECT * FROM print_items WHERE id = ? AND print_id = ?').get(Number(ch.id), p.id), 'Position im Druck nicht gefunden');
    const newSpoolId = ch.spool_id ? Number(ch.spool_id) : it.spool_id;
    const newGrams = gramsChanged(ch.grams, it.grams, HttpError);
    if (newSpoolId === it.spool_id && Math.abs(newGrams - it.grams) < SAME_G) return null;
    if (getRow('spools', newSpoolId ?? 0)) return moveItem(p, it, newSpoolId, newGrams);
    // the same spool in the trash is booked there, so bringing it back shows the new grams; no question about it being empty
    const inTrash = newSpoolId === it.spool_id && withSpool(db, newSpoolId, () => !moveItem(p, it, newSpoolId, newGrams) || true);
    return inTrash ? null : extra.regramGone(it, newSpoolId, newGrams);
  }
  /**
   * Give the position back to its spool and charge the new one (or the same one with the new amount).
   * @param {Record<string, any>} p Print
   * @param {Record<string, any>} it Position
   * @param {number} spoolId spool to charge
   * @param {number} newGrams
   * @returns {object|null} {id, label} of the spool that became empty because of it
   */
  function moveItem(p, it, spoolId, newGrams) {
    extra.giveBack(p, it);
    // 2) charge the new spool (with the same spool, using the state just booked back)
    const s = getRow('spools', spoolId);
    const { before, after } = debitSpool(s, newGrams, p);
    const cost = round2(newGrams * pricePerGram(usedRow(db, s)));
    db.prepare('UPDATE print_items SET spool_id = ?, label = ?, grams = ?, cost = ?, deducted_g = ? WHERE id = ?').run(s.id, spoolLabel(s), newGrams, cost,
      deductedNow(before, after, newGrams), it.id);
    return after === 0 ? { id: s.id, label: spoolLabel(s) } : null;
  }
  /**
   * Change the filament of a recorded print afterwards (another spool and/or another gram amount).
   * @param {Record<string, any>} p Print
   * @param {object[]} changes Changes per position
   * @returns {object[]} spools that became empty because of it
   */
  function rebookPrintItems(p, changes) {
    /** The spools of the print as it is now. @returns {number[]} */
    const spoolsOf = () => db.prepare('SELECT spool_id FROM print_items WHERE print_id = ? AND spool_id IS NOT NULL').all(p.id).map((i) => Number(i.spool_id));
    const before = spoolsOf();
    const emptied = withSpoolLimit(db, p.id, HttpError, () => changes.map((ch) => rebookPrintItem(p, ch)).filter(Boolean));
    for (const id of new Set([...before, ...spoolsOf()])) withSpool(db, id, () => unknownRestFit(db, id));
    return emptied;
  }

  /**
   * Rebook positions, sum up material and grams again, then change the remaining fields (sum recomputed).
   * @param {object} p Print
   * @param {number} id Print ID (as requested)
   * @param {object} body Input with items
   * @returns {object} changed print including emptied
   */
  function updatePrintItems(p, id, body) {
    return transaction(() => {
      const emptied = rebookPrintItems(p, body.items);
      const rest = { ...body }; delete rest.items;
      const items = db.prepare('SELECT grams, cost FROM print_items WHERE print_id = ?').all(id);
      const material = round2(items.reduce((s2, i) => s2 + i.cost, 0));
      const grams = round2(items.reduce((s2, i) => s2 + i.grams, 0));
      db.prepare('UPDATE prints SET cost_material = ?, grams = ? WHERE id = ?').run(material, grams, id);
      // the sum depends on the new material: without a new duration recompute with the existing one (like costsNewCompute)
      if (!('duration_s' in rest)) rest.duration_s = getRow('prints', id).duration_s;
      return { ...updatePrint(id, rest), emptied };
    });
  }
  /** Price of a new duration from the printer's job of this print, null = base price or one price. @returns {number|null} */
  const priceOf = (/** @type {number} */ printId, /** @type {number} */ durationS) => {
    if (!core.pv || core.pv.tariff.mode() === 'single') return null; // "one price" never looks at the job
    return core.pv.tariff.jobPrice(db.prepare('SELECT * FROM printer_jobs WHERE print_id = ? ORDER BY id DESC LIMIT 1').get(printId), durationS);
  };
  /**
   * Changed fields of a print from the input (only those sent along).
   * @param {Record<string, any>} p Previous print
   * @param {object} body Input
   * @returns {object} Column → new value
   */
  function printFieldChanges(p, body) {
    const f = {};
    if ('name' in body && body.name !== p.name) f.name = cutText(String(body.name || '').trim(), MAX_PRINT_NAME) || p.name;
    if ('date' in body) f.date = ctx.cleanValue('date', body.date, 'date') || p.date;
    if (sendsRating(body) || ['fail_reason', 'parts_ok', 'parts_total'].some((key) => key in body)) {
      Object.assign(f, resultFields(body, p));
      if (sendsRating(body) && p.review === 1 && body.rated !== false) f.review = 0; // rated in the app
    }
    if ('plate_id' in body) f.plate_id = body.plate_id ? Number(body.plate_id) : null;
    if ('hotend_ids' in body) f.hotend_ids = JSON.stringify((body.hotend_ids || []).map(Number));
    if ('project_id' in body) f.project_id = body.project_id ? Number(body.project_id) : null;
    if ('notes' in body) f.notes = body.notes ? String(body.notes) : null; if ('rating' in body) f.rating = cleanRating(body.rating);
    if ('sale' in body) f.sale = isSale(body.sale);
    if ('mark' in body) f.mark = cleanMark(body.mark); if ('no_grams_ok' in body) f.no_grams_ok = body.no_grams_ok ? 1 : 0;
    if ('person' in body) f.person = cutText(String(body.person || '').trim(), 60) || null;
    return withoutUnseenNote({ ...f, ...timeAndPrinterChanges(p, body, { getRow, HttpError, costRates, priceOf }) }, p);
  }
  /**
   * Change a print; with items the filament positions are rebooked.
   * @param {number} id Print
   * @param {object} body only fields sent along are changed
   * @returns {object} print afterwards (with items: additionally emptied)
   * @throws {HttpError} 404 if the print does not exist
   */
  function updatePrint(id, body) {
    const p = mustExist(getRow('prints', id), 'Druck nicht gefunden');
    if (Array.isArray(body.items) && body.items.length) return updatePrintItems(p, id, body);
    const f = changedLimitsCheck(p, printFieldChanges(p, body), today(), HttpError);
    core.wasteByHand?.(id, body.waste, false); // checked before anything is written
    writeFollowed(core, p, id, f);
    core.wasteByHand?.(id, body.waste, true);
    return getRow('prints', id);
  }
  /**
   * Recompute the costs of a print (depreciation, consumables, power, markup, sum), e.g. after
   * material or positions have changed. The duration stays; updatePrint only recomputes if duration_s is sent along.
   * @param {number} id Print
   * @returns {DbRow} Print afterwards
   * @throws {HttpError} 404 if the print does not exist
   */
  function costsNewCompute(id) {
    const p = mustExist(getRow('prints', id), 'Druck nicht gefunden');
    return updatePrint(id, { duration_s: p.duration_s });
  }

  /**
   * Delete a print (into the trash); with restore the spools get their filament back.
   * @param {number} id Print
   * @param {boolean} restore Credit the filament back
   * @returns {{ok: true, trash_id: number|null}}
   * @throws {HttpError} 404 if the print does not exist
   */
  function deletePrint(id, restore) {
    const p = mustExist(getRow('prints', id), 'Druck nicht gefunden');
    let trash_id = null;
    transaction(() => {
      const items = db.prepare('SELECT * FROM print_items WHERE print_id = ?').all(id);
      // remember jobs from the printer: on restore the trash checks whether one has been recorded anew in the meantime
      const jobs = db.prepare('SELECT id FROM printer_jobs WHERE print_id = ?').all(id).map((j) => j.id);
      const extraData = { ...(restore ? creditPrintSpools(p, items, id) : {}), jobs };
      const reprint = reprintWithdraw(core, id);
      if (trash) trash_id = trash.put('print', `${p.name} · ${String(p.date).split('-').reverse().join('.')}${restore ? ' (Filament gutgeschrieben)' : ''}`, { prints: [p],
        print_items: items }, { ...extraData, reprint });
      removePrintRows(db, id);
    });
    return { ok: true, trash_id };
  }

  Object.assign(core, /** @satisfies {CorePrintRebooking} */ ({ rebookPrintItems, updatePrint, costsNewCompute, deletePrint }));
}
