// Fix a queue entry to one printer (planned_prints.pinned_printer_id): the recommendation, the plan and the timeline follow it.
// It only plans, nothing is ever sent or started. A printer the entry does not fit is stored only after the person saw why (anyway).
import path from 'node:path';
import { mustExist } from '../http/http-error.js';
import { parseAny } from './queue.js';
import { bambuModel } from '../printers/discover.js';
import { stockColorNames } from '../inventory/color-rules.js';

/** @typedef {import('../core/core.js').Core} Core */

/** Comma number with unit. @param {number} d @returns {string} */
const mm = (d) => `${String(d).replace('.', ',')} mm`;

/** @type {Map<string, Map<number, string>>} stored queue file → plate → printer model the plate is sliced for (the files never change) */
const slicedFor = new Map();

/**
 * Model (as the app names it) the plate of an entry is sliced for.
 * @param {Core} core
 * @param {Record<string, any>} item queue entry
 * @returns {string} '' = the file does not say it in a way the app knows (only Bambu codes are known)
 */
function modelOfFile(core, item) {
  if (!item.file) return '';
  const plates = slicedFor.get(item.file) ?? new Map(), index = Number(item.plate) || 0;
  if (!plates.has(index)) {
    try {
      const all = parseAny(path.join(core.QUEUE_DIR, item.file), core.queueShown(item.file)).plates || [];
      const plate = all.find((x) => x.index === index) || all[0];
      plates.set(index, bambuModel(String(plate?.printer_model || '')) || '');
    } catch { return ''; } // unreadable or gone: nothing to compare
    slicedFor.set(item.file, plates);
  }
  return /** @type {string} */ (plates.get(index));
}

/**
 * The file is sliced for another model than the printer: size of the build space and settings may not fit.
 * @param {Core} core
 * @param {Record<string, any>} item queue entry
 * @param {number} printerId
 * @returns {string} '' = same model or unknown
 */
export function otherModelNote(core, item, printerId) {
  const wanted = modelOfFile(core, item);
  const has = wanted && core.getRow('printers', printerId)?.model;
  if (!has || has === wanted) return '';
  return `Die Datei ist für das Modell ${wanted} geslict, dieser Drucker ist ein ${has}. Prüfe Bauraum und Einstellungen im Slicer`;
}

/** Missing filaments as words. @param {Record<string, any>[]} missing @param {(hex: string) => string} nameOf @returns {string} */
const missingText = (missing, nameOf) => [...new Set(missing.map((f) => [f.type || 'Filament', nameOf(f.color)].filter(Boolean).join(' ')))].join(', ');

/**
 * Why the printer takes nothing or the app cannot know.
 * @param {Record<string, any>} p fit of the entry for the printer
 * @returns {string[]}
 */
const printerReasons = (p) => [
  p.locked ? `Der Drucker ist gesperrt: ${p.locked.reason}` : '',
  p.defect ? 'Der Drucker ist als defekt gemeldet' : '',
  p.fault ? 'Der Drucker meldet einen Fehler' : '',
  p.connected ? '' : 'Der Drucker ist nicht verbunden. Die App plant dort keinen Termin',
];

/**
 * Why the file does not fit what is in the printer.
 * @param {Record<string, any>} p
 * @param {(hex: string) => string} nameOf
 * @returns {string[]}
 */
const fileReasons = (p, nameOf) => [
  p.nozzle && !p.nozzle.ok ? `Die Düse passt nicht: Datei ${mm(p.nozzle.need)}, verbaut ${p.nozzle.have.map(mm).join(' / ')}` : '',
  p.missing.length ? `Filament fehlt: ${missingText(p.missing, nameOf)}` : '',
  p.unknown ? 'Für diesen Drucker ist keine passende Rolle eingetragen' : '',
  ...(p.short || []).map((/** @type {any} */ s) => `${s.label} reicht nicht`),
];

/**
 * Everything the person should know before fixing the entry to this printer.
 * @param {Core} core
 * @param {Record<string, any>} item queue entry
 * @param {number} printerId
 * @returns {string[]} empty = it fits
 */
function pinWarnings(core, item, printerId) {
  const row = /** @type {any[]} */ (core.queueFit()).find((r) => r.id === item.id);
  const p = row?.printers.find((/** @type {any} */ x) => x.id === printerId);
  if (!p) throw new core.HttpError(400, 'Drucker nicht gefunden');
  return [...printerReasons(p), ...fileReasons(p, stockColorNames(core.db)), otherModelNote(core, item, printerId)].filter(Boolean);
}

/**
 * Fix an entry to a printer or release it (printer_id null).
 * @param {Core} core
 * @param {number} id queue entry
 * @param {Record<string, any>} body printer_id, anyway
 * @returns {{ ok: boolean, warnings: string[] }} ok = false: nothing stored, the warnings say why
 */
export function pinEntry(core, id, body) {
  const item = mustExist(core.getRow('planned_prints', id), 'Eintrag nicht gefunden');
  /** Store the printer. @param {number|null} printerId */
  const store = (printerId) => core.db.prepare('UPDATE planned_prints SET pinned_printer_id = ? WHERE id = ?').run(printerId, id);
  if (body.printer_id === null) { store(null); return { ok: true, warnings: [] }; }
  if (item.done) throw new core.HttpError(409, 'Der Eintrag ist schon abgehakt. Lade die Seite neu');
  const printerId = Number(body.printer_id);
  const warnings = pinWarnings(core, { ...item, filaments: JSON.parse(item.filaments || '[]') }, printerId);
  if (warnings.length && body.anyway !== true) return { ok: false, warnings };
  store(printerId);
  return { ok: true, warnings };
}

/**
 * The fixed printer of a queue row. A printer that no longer exists stays named: the entry is not planned until someone releases
 * it (printers are normally only switched off; numbers are never given out again).
 * @param {Core} core
 * @param {Record<string, any>} item queue entry
 * @returns {{ id: number, name: string, active: boolean, note: string, gone?: boolean }|null} null = none
 */
export function pinOf(core, item) {
  if (!item.pinned_printer_id) return null;
  const printer = core.getRow('printers', item.pinned_printer_id);
  if (!printer) return { id: item.pinned_printer_id, name: 'einem gelöschten Drucker', active: false, note: '', gone: true };
  return { id: printer.id, name: printer.name, active: !!printer.active, note: otherModelNote(core, item, printer.id) };
}
