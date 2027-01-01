// Printing › one build plate for several printers. A plate is one object: `printer_id` is the printer it belongs to right now,
// `other_printers` (JSON list of ids, NULL = none) are the further printers it fits. It lies in at most one of them (`is_default`).
import { HttpError } from '../http/http-error.js';
import { withoutEmpty } from '../printers/empty-record.js';

const CENTS_PER_EURO = 100;
const BAD_LIST = 'Die Liste der Drucker ist ungültig';

/**
 * A plate without a printer (the shipped one first of all) belongs to the printer while there is only one. Called before and after a printer
 * is created, so the first one gets it and a second one finds it assigned. With several printers nothing is guessed.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function platesToSolePrinter(db) {
  const printers = withoutEmpty(db, db.prepare('SELECT id FROM printers').all());
  if (printers.length === 1) db.prepare('UPDATE plates SET printer_id = ? WHERE printer_id IS NULL').run(printers[0].id);
}

/**
 * Stores a new record; around a new printer the plates without one are given to the only printer there is.
 * @param {import('../core/types.js').Db} db
 * @param {string} table table of the new record
 * @param {() => number} add stores it, returns its id
 * @returns {number}
 */
export function withPlates(db, table, add) {
  if (table !== 'printers') return add();
  platesToSolePrinter(db);
  const id = add();
  platesToSolePrinter(db);
  return id;
}

/** A list of ids as sorted unique numbers; null if it is none. @param {unknown} value @returns {number[]|null} */
function idList(value) {
  let list = value;
  if (typeof value === 'string') { try { list = JSON.parse(value); } catch { return null; } } // no JSON = no list: the caller says so
  if (!Array.isArray(list) || !list.every((x) => Number.isInteger(Number(x)) && Number(x) > 0)) return null;
  return [...new Set(list.map(Number))].sort((a, b) => a - b);
}

/**
 * Input of the column: a list of printer ids (or its JSON), empty = null.
 * @param {unknown} value
 * @returns {string|null}
 * @throws {HttpError} 400 if it is no list of ids
 */
export function cleanPrinterList(value) {
  if (value === null || value === undefined || value === '') return null;
  const list = idList(value);
  if (!list) throw new HttpError(400, BAD_LIST);
  return list.length ? JSON.stringify(list) : null;
}

/** The further printers of a plate; an unreadable value counts as none. @param {Record<string, any>} row @returns {number[]} */
const plateOtherIds = (row) => idList(row.other_printers ?? []) ?? [];

/** All printers a plate fits; empty for a plate without a printer (it counts for all). @param {Record<string, any>} row @returns {number[]} */
export const platePrinterIds = (row) => (row.printer_id ? idList([row.printer_id, ...plateOtherIds(row)]) ?? [] : []);

/**
 * The share of one printer in the price: split evenly over all printers of the plate, to the cent. The order is by id, so that
 * moving the plate from one of them to another changes nothing.
 * @param {number} price
 * @param {number[]} ids printers of the plate, sorted
 * @param {number} printerId one of them
 * @returns {number}
 */
export function plateShare(price, ids, printerId) {
  if (ids.length < 2) return price; // nothing to split: the price as stored
  const cents = Math.round(price * CENTS_PER_EURO), base = Math.trunc(cents / ids.length), rest = cents - base * ids.length;
  return (base + (ids.indexOf(printerId) < rest ? 1 : 0)) / CENTS_PER_EURO;
}

/** Ids that are new in the change must be printers. @param {import('../core/types.js').Db} db @param {number[]} added @returns {void} */
function refuseUnknown(db, added) {
  const known = db.prepare('SELECT 1 FROM printers WHERE id = ?');
  if (added.some((id) => !known.get(id))) throw new HttpError(400, 'Diesen Drucker gibt es nicht');
}

/**
 * A plate that lies in a printing printer is only taken from it after a yes.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} existing
 * @param {number|null|undefined} own printer after the change
 * @param {boolean} takeAnyway
 * @returns {void}
 */
function refuseBusy(db, existing, own, takeAnyway) {
  if (takeAnyway || !existing.is_default || !existing.printer_id || !own || own === existing.printer_id) return;
  const busy = db.prepare(`SELECT p.name FROM printer_jobs j JOIN printers p ON p.id = j.printer_id
    WHERE j.printer_id = ? AND j.ended_at IS NULL`).get(existing.printer_id);
  if (!busy) return;
  const message = `Auf „${busy.name}“ läuft gerade ein Druck und die Platte liegt dort. Trotzdem in den anderen Drucker umbuchen?`;
  throw Object.assign(new HttpError(409, message), { reason: 'plate_busy' });
}

/**
 * The further printers after the change. Moving to one of them keeps the old one.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} rec
 * @param {Record<string, any>} existing
 * @param {number} own printer after the change
 * @returns {number[]}
 */
function othersAfter(db, rec, existing, own) {
  const before = plateOtherIds(existing);
  if (!('other_printers' in rec)) {
    return existing.printer_id && own !== existing.printer_id && before.includes(own) ? [...before, existing.printer_id] : before;
  }
  const sent = plateOtherIds(rec);
  refuseUnknown(db, sent.filter((id) => !before.includes(id)));
  return sent;
}

/**
 * Before a plate is saved: check and complete `other_printers`, and ask before it leaves a printing printer. A retired
 * plate lies in no printer.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} rec change (is adjusted)
 * @param {Record<string, any>} existing previous record ({} on create)
 * @param {boolean} takeAnyway the person said yes
 * @returns {void}
 * @throws {HttpError} 400 unknown printer, 409 (reason plate_busy) the other printer is printing
 */
export function preparePlatePrinters(db, rec, existing, takeAnyway) {
  if ((rec.retired ?? existing.retired) && (rec.is_default ?? existing.is_default)) rec.is_default = 0;
  if (!('other_printers' in rec) && !('printer_id' in rec)) return;
  const own = 'printer_id' in rec ? rec.printer_id : existing.printer_id;
  refuseBusy(db, existing, own, takeAnyway);
  const others = own ? idList(othersAfter(db, rec, existing, own).filter((id) => id !== own)) ?? [] : [];
  const stored = others.length ? JSON.stringify(others) : null;
  if ('other_printers' in rec || stored !== (existing.other_printers ?? null)) rec.other_printers = stored;
}
