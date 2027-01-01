// What the send dialog shows before a print starts (GET planned/<id>/notes): the question about the build plate and due maintenance.
// Only hints and a question in the dialog: nothing here changes a command to the printer and nothing blocks a start.
import path from 'node:path';
import { mustExist } from '../http/http-error.js';
import { fumeHint } from './fumes.js';
import { bedQuestion } from './bed-plate.js';
import { parseAny } from './queue.js';
import { overdueTasks } from '../printers/printer-hints.js';
import { memoOf } from '../printers/printer-memo.js';

/** @typedef {import('../core/core.js').Core} Core */

/**
 * Plate of this printer that is entered as "in the printer". One without a printer counts for every printer.
 * @param {Core} core
 * @param {number} printerId
 * @returns {{ name: string, type: string|null }|null}
 */
function enteredPlate(core, printerId) {
  if (!core.featOn('plates')) return null;
  const sql = 'SELECT name, type FROM plates WHERE is_default = 1 AND retired = 0 AND (printer_id = ? OR printer_id IS NULL) ORDER BY printer_id IS NULL, id LIMIT 1';
  return /** @type {any} */ (core.db.prepare(sql).get(printerId)) || null;
}

/**
 * Bed type of the plate of a queue entry, as written in its file.
 * @param {Core} core
 * @param {Record<string, any>} item queue entry
 * @returns {string} empty if the file says nothing or cannot be read
 */
export function fileBedType(core, item) {
  if (!item.file) return '';
  try {
    const plates = parseAny(path.join(core.QUEUE_DIR, item.file), core.queueShown(item.file)).plates || [];
    return (plates.find((x) => x.index === Number(item.plate)) || plates[0])?.bed_type || '';
  } catch { return ''; } // unreadable or gone: the send itself reports that
}

/**
 * Notes for starting a queue entry on a printer.
 * @param {Core} core
 * @param {number} id queue entry
 * @param {URL} url request address with printer_id
 * @returns {{ bed: { question: string, entered: string }|null, memo: import('../printers/printer-memo.js').PrinterMemo|null, overdue: string[], fumes: string|null }}
 */
export function startNotes(core, id, url) {
  const item = mustExist(core.getRow('planned_prints', id), 'Eintrag nicht gefunden');
  const printerId = Number(url.searchParams.get('printer_id'));
  const bed = core.featOn('plate_question') ? bedQuestion(fileBedType(core, item), enteredPlate(core, printerId)) : null;
  const memo = core.featOn('printer_memo') ? memoOf(core.getRow('printers', printerId) || {}) : null;
  const fumes = core.featOn('fume_hint') ? fumeHint(JSON.parse(item.filaments || '[]')) : null;
  return { bed, memo, overdue: overdueTasks(core.featOn, core.maintenance).get(printerId) || [], fumes };
}
