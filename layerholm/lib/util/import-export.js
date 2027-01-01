// Core › import (CSV, Excel, Spoolman) and export (CSV) – see lib/core/core.js.
// Core parts createImport (preview, accept, undo, build CSV) and createImportRoutes (/api/import/…, GET export/<kind>.csv).
import { VAT_CSV_COLUMNS, saveVat, vatConfig } from '../inventory/vat-price.js';
import { importMarks, sinceImport } from './import-marks.js';
import { removePrintRows } from '../printing/prints-rebooking.js';
import { reprintWithdraw } from '../printing/reprint-withdraw.js';
import { isOn } from '../core/features.js';
import { monoMs } from './clock.js';
import { guessMapping, plainText, toSpools, toRecords, readTable, spoolmanRows, KINDS as IMPORT_KINDS } from './importer.js';
import { formatEuro, csvCell, counted, round2, germanDay } from './util.js';
import { SECONDS_PER_HOUR, MS_PER_HOUR } from './time-units.js';
import { TEXT_LONG_MAX } from '../http/text-limits.js';

/** @param {number} n */
const onlyDuplicatesText = (n) => `Alles schon vorhanden (${counted(n, 'Dublette', 'Dubletten')}). Es wurde nichts angelegt`;
/** different reasons named in one message */
const REASONS_SHOWN = 3;
/**
 * Why nothing is left to import: duplicates and the reasons of the skipped rows; only rows without a required value point to the mapping.
 * @param {{ why: string }[]} skipped
 * @param {number} duplicates
 * @param {number} leftOut roll lines of the stock that a cost import does not create
 * @param {string} required names of the required columns
 * @returns {string}
 */
function nothingToImportText(skipped, duplicates, leftOut, required) {
  if (leftOut) return `Nichts angelegt. Der Import lässt die Zeilen für Rollen aus dem Lager aus (${leftOut}). Nimm den Haken weg, wenn du sie trotzdem brauchst`;
  const reasons = [...new Set(skipped.map((s) => s.why))].slice(0, REASONS_SHOWN).join('; ');
  const unreadable = `${counted(skipped.length, 'Zeile', 'Zeilen')} übersprungen: ${reasons}`;
  if (duplicates) return skipped.length ? `${onlyDuplicatesText(duplicates)}. ${unreadable}` : onlyDuplicatesText(duplicates);
  if (skipped.length && !/fehlt/i.test(reasons)) return `Nichts angelegt. ${unreadable}`;
  return `Nichts erkannt: ${required} müssen zugeordnet sein`;
}
import { readRawLimited, sendBuffer, MB } from '../http/routes-helper.js';
import { settingDelete } from '../core/setting-save.js';
import { importKindNew } from './import-kinds.js';
import { createDuplicateFilter, createSpoolInserter, fitPlaces, createPrintInserter, undoImportedSorts, undoImportedPlates, fetchSpoolmanSpools } from './import-helpers.js';
import { importNotes, isSpoolLine } from './import-notes.js';
import { brokenAddress, schemeMissing, schemeMissingText } from './util.js';
import { undoImportedPlaces } from './import-places.js';
import { foreignOwnFile } from './own-files.js';
import { rawTableHeads } from '../backup/data-export.js';
import { cutText } from '../../shared/cut-text.js';
import { carryPrintStock } from '../inventory/product-carry.js';

/** Models that belong to PrusaLink or Klipper (Moonraker) on import; everything else is Bambu */
const IMPORT_PRUSA = /^(MK4|MK3|MINI|XL|CORE1)$/;
const IMPORT_KLIPPER = /^(VORON|K1|K2|K2PLUS|K2PRO|U1|ENDER|COREXY|SLINGER|BOX)$/;
/** largest import file (CSV, Excel) */
const IMPORT_MAX_BYTES = 20 * MB;
/** an import takes at most this many rows (more is almost certainly the wrong file) */
export const IMPORT_MAX_ROWS = 5000;
/**
 * What to do with more rows than one import takes. The Spoolman import by address has no file to split.
 * @param {number} count rows
 * @param {string} source
 * @returns {string}
 */
const tooManyRowsText = (count, source) => (source === 'Spoolman'
  ? `Zu viele Rollen in Spoolman (${count}, höchstens ${IMPORT_MAX_ROWS}). Exportiere sie dort als CSV und teile die Datei in Teile mit höchstens ${IMPORT_MAX_ROWS} Zeilen`
  : `Zu viele Zeilen (${count}, höchstens ${IMPORT_MAX_ROWS} je Datei). Teile die Datei: Jeder Teil bekommt die Überschriftzeile und `
    + `höchstens ${IMPORT_MAX_ROWS} Zeilen darunter. Lies die Teile nacheinander ein. „Letzten Import zurücknehmen“ nimmt nur den letzten Teil zurück`);

/** longest file name that is remembered as the source */
const IMPORT_NAME_MAX = 120;
/** wait this long for Spoolman */
const SPOOLMAN_TIMEOUT_MS = 15000;

/**
 * What createImport registers in the core (for the areas see the core in lib/core/core.js).
 * @typedef {object} CoreImport
 * @property {(table: import("./importer.js").TableRows, source: string, kind?: string) => Record<string, any>} importPreview Preview of an import: guess the mapping,
 *   convert, cache the rows for 1 hour.
 * @property {(body: object) => object} importRun Run the import (or with dry only remap and return the preview).
 * @property {() => { removed: number; kept: number; kind: string; }} importUndo Undo the last import – only what has not been touched yet.
 * @property {(kind: string) => string} exportCsv Export as CSV: stock, costs or prints (otherwise error 404).
 */
/** @typedef {import('../core/core.js').Core} Core */

/** What an import had to create besides its entries.
 * @typedef {{ sorts: number[], plates: number[], projects: import('./import-places.js').Made[], locations: import('./import-places.js').Made[],
 *   own_kinds: import('./import-places.js').Made[] }} Made */
/** Grams per kilogram. */
const GRAMS_PER_KG = 1000;
/** Spool weight: below 1 kg in grams ("50 g"). @param {number} g @returns {string} */
const weightText = (g) => (g < GRAMS_PER_KG ? `${g} g` : `${String(g / GRAMS_PER_KG).replace('.', ',')} kg`);

/** Which rows an import leaves out, from the ticks of the request. @param {Record<string, any>} body */
const convertOptions = (body) => ({ skipDuplicates: body.skip_duplicates !== false, skipSpoolLines: body.skip_spool_lines !== false });
/** Names of the required columns of an import kind. @param {string} kind @returns {string} */
const requiredNames = (kind) => IMPORT_KINDS[kind].required.map((r) => IMPORT_KINDS[kind].labels[r]).join(' und ');
/** Number for CSV (German comma, at most 2 decimals, always 2 with fixed for amounts; empty stays empty). @param {any} n @param {boolean} [fixed] @returns {string} */
const csvNum = (n, fixed = false) => (n === null || n === undefined || n === '' ? '' : (fixed ? round2(Number(n)).toFixed(2) : String(round2(Number(n)))).replace('.', ','));
/** German words of a roll status in the stock export; the import reads them like the stored words. @type {Record<string, string>} */
const STATUS_WORDS = { new: 'Neu', opened: 'Angebrochen', empty: 'Verbraucht' };
/** Word of a status, an unknown one stays as it is. @param {string} status @returns {string} */
const statusWord = (status) => STATUS_WORDS[status] || status;
/** Columns of the stock export: heading and value of a roll. A new column is one line here. @type {Array<[string, (r: Record<string, any>) => any]>} */
const STOCK_CSV_COLUMNS = [
  ['Hersteller', (r) => r.manufacturer], ['Material', (r) => r.material], ['Farbe', (r) => r.color], ['Farbcode', (r) => r.color_hex],
  ['Status', (r) => statusWord(r.status)], ['Lagerort', (r) => r.location], ['Restgewicht g', (r) => csvNum(r.remaining_g)], ['Rollengewicht g', (r) => csvNum(r.weight_g)],
  ['Preis €', (r) => csvNum(r.price, true)], ['Listenpreis €', (r) => csvNum(r.list_price, true)], ['Kaufdatum', (r) => r.purchase_date], ['Shop', (r) => r.shop],
  ['Angebrochen', (r) => r.opened_at], ['Verbraucht', (r) => r.emptied_at], ['Getrocknet', (r) => r.dried_at], ['Notiz', (r) => r.notes],
  ['Fach', (r) => r.bin || ''], ['Refill', (r) => (r.refill ? 'ja' : '')], ['Eigene Art', (r) => r.own_kind], ['Probe', (r) => (r.is_sample ? 'ja' : '')],
  ['Weitere Farben', (r) => String(r.more_colors || '').replaceAll(',', ', ')],
  // for reading only, the import leaves them: the number on the label and who has the roll
  ['Rollennummer', (r) => r.id], ['Verliehen an', (r) => r.lent_to || '']];

/** Headings the import knows the print columns by */
const HEAD = IMPORT_KINDS.prints.labels;
/** Words of the marks in files; the import reads them back. @type {Record<string, string>} */
const PRINT_MARK_WORDS = IMPORT_KINDS.prints.marks;
/** Columns of the print export: heading and value of a print. @type {Array<[string, (r: Record<string, any>) => any]>} */
const PRINT_CSV_COLUMNS = [
  [HEAD.date, (r) => r.date], [HEAD.name, (r) => r.name], [HEAD.duration, (r) => csvNum(r.duration_s / SECONDS_PER_HOUR)], [HEAD.grams, (r) => csvNum(r.grams)],
  [HEAD.success, (r) => (r.unrated ? 'noch nicht bewertet' : r.success ? 'ja' : 'nein')], [HEAD.plate, (r) => r.plate_name || ''],
  [HEAD.printer, (r) => r.printer_name || ''], [HEAD.mark, (r) => PRINT_MARK_WORDS[r.mark] || ''],
  [HEAD.project, (r) => r.project_name || ''], ['Filamente', (r) => r.items.map((i) => `${i.label} ${csvNum(i.grams)} g`).join(', ')],
  [HEAD.cost_material, (r) => csvNum(r.cost_material, true)], [HEAD.cost_depreciation, (r) => csvNum(r.cost_depreciation, true)],
  [HEAD.cost_consumables, (r) => csvNum(r.cost_consumables, true)], [HEAD.cost_power, (r) => csvNum(r.cost_power, true)],
  [HEAD.cost_parts, (r) => csvNum(r.cost_parts, true)], [HEAD.cost_markup, (r) => csvNum(r.cost_markup, true)],
  [HEAD.cost_total, (r) => csvNum(r.cost_total, true)], [HEAD.notes, (r) => r.notes || '']];

/** Columns of the cost export; the import reads the printer by its name. @param {Map<number, string>} printers */
const costCsvColumns = (printers) => /** @type {Array<[string, (r: Record<string, any>) => any]>} */ ([['Datum', (r) => r.date], ['Kategorie', (r) => r.category],
  ['Beschreibung', (r) => r.description], ['Shop', (r) => r.shop], ['Betrag €', (r) => csvNum(r.amount, true)], ['Bestellnummer', (r) => r.order_no || ''],
  ['Garantie bis', (r) => r.warranty_until || ''], ['Drucker', (r) => printers.get(r.printer_id) || ''], ['Notiz', (r) => r.notes || '']]);

/** Waste columns of the print export, only with the feature on: empty where a position of the print is not known. @type {Array<[string, (r: Record<string, any>) => any]>} */
const WASTE_CSV_COLUMNS = [['Spülung g', (r) => wasteCell(r, (i) => i.flush_g)], ['Wischturm g', (r) => wasteCell(r, (i) => i.tower_g)],
  ['Abfall €', (r) => wasteCell(r, (i) => (i.grams > 0 ? (i.cost * (i.flush_g + i.tower_g)) / i.grams : 0), true)]];
/** A sum over the positions of a print, '' if one of them is not known. @param {Record<string, any>} r @param {(i: any) => number} value @param {boolean} [fixed] */
const wasteCell = (r, value, fixed = false) => (r.items.length && r.items.every((/** @type {any} */ i) => i.flush_g !== null)
  ? csvNum(r.items.reduce((/** @type {number} */ s, /** @type {any} */ i) => s + value(i), 0), fixed) : '');

/** The skipped rows to list: the first ones and every one that must be named. @param {Array<{ always?: boolean }>} skipped @param {number} first */
const shownSkipped = (skipped, first) => skipped.filter((s, i) => i < first || s.always);
/**
 * The own print export lists several filaments in one cell; marks these rows so that each filament becomes an item again. With its note
 * column, the note comes back exactly (only the formula guard of the export is taken off) and gets no import mark.
 * @param {Record<string, any>[]} items converted rows
 * @param {{ header: string[], rows: any[][] }} table header and rows of the file
 * @param {Record<string, any>} mapping
 * @returns {void}
 */
function markOwnExport(items, { header, rows }, mapping) {
  /** Heading of the column mapped to an app column. */
  const heading = (/** @type {string} */ c) => String(header[Number(mapping[c] ?? -1)] ?? '').trim();
  if (heading('filament') !== 'Filamente') return;
  const notes = heading('notes') === 'Notiz';
  for (const x of items) Object.assign(x, { item_list: true }, notes ? { own_export: true, notes: ownNote(rows[x.line - FILE_HEADER_LINES]?.[Number(mapping.notes)]) } : {});
}
/** Line number of a row in the file = index in the rows + this (header line, counting from 1) */
const FILE_HEADER_LINES = 2;
/** Note cell of the own export without the formula guard; empty → null. @param {unknown} v @returns {string|null} */
const ownNote = (v) => cutText(String(v ?? '').replace(/^'(?=[=+\-@\t\r])/, '').trim(), TEXT_LONG_MAX) || null;
/**
 * Display of a preview row (title, line below, colour).
 * @param {string} kind import kind
 * @param {Record<string, any>} x converted row
 * @returns {{ title: string, sub: string, hex?: string, more?: string, color?: string }}
 */
const viewOf = (kind, x) => kind === 'spools' ? { title: [x.manufacturer, x.material, x.color].filter(Boolean).join(' '), sub: [weightText(x.weight_g),
  x.status === 'opened' ? `Rest ${x.remaining_g ?? '?'} g` : x.status === 'empty' ? STATUS_WORDS.empty : 'neue Rolle',
  x.price ? formatEuro(x.price) : '', x.location, germanDay(x.purchase_date)].filter(Boolean)
    .join(' · '), hex: x.color_hex, more: x.more_colors, color: x.color }
  : kind === 'costs' ? { title: x.description, sub: [germanDay(x.date), x.category, formatEuro(x.price), x.shop, x.printer].filter(Boolean).join(' · ') }
    : kind === 'printers' ? { title: x.name, sub: [x.model, x.price ? formatEuro(x.price) : '', germanDay(x.purchase_date),
      `${x.lifetime_hours} h`, `${x.power_w} W`].filter(Boolean)
      .join(' · ') }
      : { title: x.name, sub: [germanDay(x.date), x.duration_s ? `${String(Math.round(x.duration_s / 360) / 10).replace('.', ',')} h` : '', x.grams ? `${x.grams} g` : '',
        x.open_outcome ? 'noch nicht bewertet' : x.success ? 'gelungen' : 'misslungen', x.mark ? PRINT_MARK_WORDS[x.mark] : '', x.printer, x.project].filter(Boolean).join(' · ') };
/**
 * Derive the connection type from the model.
 * @param {string|null} mdl model
 * @returns {string|null}
 */
const importIfaceFor = (mdl) => (!mdl ? null : IMPORT_PRUSA.test(mdl) ? 'prusalink' : IMPORT_KLIPPER.test(mdl) ? 'moonraker' : 'bambu');
const IMPORT_PRINTER_SQL = `INSERT INTO printers (name, price, purchase_date, lifetime_hours, power_w, notes, model, iface, active, added_by_user)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1)`;
/** Fields the VAT feature adds to an import kind */
const VAT_FIELDS = new Set(['vat_mode', 'vat_pct', 'price_net']);
/** The fields an import offers; those of "purchase_vat" only while it is on.
 * @param {import('../core/types.js').Db} db
 * @param {string} kind
 * @returns {Record<string, string>} */
function fieldLabels(db, kind) {
  const all = IMPORT_KINDS[kind].labels;
  return vatConfig(db).on ? all : Object.fromEntries(Object.entries(all).filter(([field]) => !VAT_FIELDS.has(field)));
}
/** With the feature "purchase_vat" on, the columns say what each price was. @param {import('../core/types.js').Db} db
 *   @param {Array<[string, (r: Record<string, any>) => any]>} cols */
const withVat = (db, cols) => (vatConfig(db).on ? [...cols, ...VAT_CSV_COLUMNS] : cols);
/**
 * An imported record with what its line says about VAT.
 * @param {import('../core/types.js').Db} db
 * @param {string} table
 * @param {Record<string, any>} x the imported record
 * @param {number|bigint} row id of the new record
 */
const withSavedVat = (db, table, x, row) => { saveVat(db, table, Number(row), x.vat); return Number(row); };
/**
 * Import from CSV, Excel or Spoolman: preview, accept, undo the last import; export as CSV for Excel.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createImport(core) {
  const { today, HttpError, db, transaction, getRow, setSettingValue, getSettings, listPrints, allCosts } = core;
  // Parts that are created later: looked up at call time (the call without arguments returns the values)
  const { syncPrinters, PRINTER_MODELS: getPrinterModels } = core.late;

  // ---------- Import (CSV / Excel / Spoolman) ----------
  const importCache = new Map(); // id → { rows, source, kind, at }
  const withoutDuplicates = createDuplicateFilter(db, allCosts);
  /**
   * Spools from the rows (as items).
   * @param {import('./importer.js').TableRows} rows
   * @param {Record<string, number|string|null>} mapping
   * @returns {{ items: any[], skipped: any[], bad_dates: any[] }}
   */
  const toSpoolItems = (/** @type {any[]} */ rows, /** @type {any} */ mapping) => {
    const r = toSpools(rows, mapping, { today });
    return { items: fitPlaces(db, r.spools), skipped: r.skipped, bad_dates: r.bad_dates };
  };
  /**
   * Convert the rows of the file into spools or records.
   * @param {string} kind import kind
   * @param {import('./importer.js').TableRows} rows rows without header
   * @param {Record<string, number|string|null>} mapping app column → column number
   * @param {{ skipDuplicates?: boolean, skipSpoolLines?: boolean }} [opts] leave out entries that already exist, and cost lines for rolls of the stock
   * @returns {{ items: any[], skipped: Array<{ line: number, why: string, always?: boolean }>, bad_dates: any[], duplicates: number, today_dates: number,
   *   spool_lines: number, leftOut: any[] }}
   */
  const convert = (kind, rows, mapping, { skipDuplicates = true, skipSpoolLines = true } = {}) => {
    const r = kind === 'spools' ? toSpoolItems(rows, mapping) : toRecords(kind, rows, mapping, { today });
    const { fresh, duplicates } = skipDuplicates ? withoutDuplicates(kind, r.items) : { fresh: r.items, duplicates: [] };
    const spoolLines = kind === 'costs' ? fresh.filter(isSpoolLine) : [], leftOut = skipSpoolLines ? spoolLines : [];
    const items = leftOut.length ? fresh.filter((x) => !isSpoolLine(x)) : fresh;
    const todayRows = new Set(items.filter((x) => x.date_given === false && (x.date || x.purchase_date)).map((x) => x.line));
    return { items, skipped: r.skipped, bad_dates: r.bad_dates, duplicates: duplicates.length, today_dates: todayRows.size, spool_lines: spoolLines.length, leftOut };
  };
  /** The expense rows of the app, for the note of the stock import. @returns {Record<string, any>[]} */
  const expenseRows = () => db.prepare('SELECT category, description, price FROM expenses').all();
  /**
   * Preview of an import: guess the mapping, convert, cache the rows for 1 hour.
   * @param {import('./importer.js').TableRows} table table including header
   * @param {string} source file name or "Spoolman"
   * @param {string} [kind] import kind (spools, costs, printers, prints)
   * @returns {Record<string, any>} token, mapping, examples, number of detected/skipped rows
   */
  function importPreview(table, source, kind = 'spools') {
    if (!IMPORT_KINDS[kind]) throw new HttpError(400, 'Unbekannte Import-Art');
    if (!table.length) throw new HttpError(400, 'Die Datei ist leer');
    const [header, ...rows] = table;
    const foreign = foreignOwnFile(header, rawTableHeads(db));
    if (foreign) throw new HttpError(400, foreign);
    if (!rows.length) throw new HttpError(400, 'Nur eine Überschriftzeile, keine Daten gefunden');
    if (rows.length > IMPORT_MAX_ROWS) throw new HttpError(400, tooManyRowsText(rows.length, source));
    for (const [k, v] of importCache) if (monoMs() - v.at > MS_PER_HOUR) importCache.delete(k);
    const token = Math.random().toString(36).slice(2, 12);
    importCache.set(token, { header: header.map(String), rows, source, kind, at: monoMs() });
    const mapping = guessMapping(header, kind);
    const { items, skipped, duplicates, bad_dates, today_dates, spool_lines, leftOut } = convert(kind, rows, mapping);
    const { label: kind_label, required } = IMPORT_KINDS[kind];
    return { token, duplicates, spool_lines, source, kind, kind_label, required, header: header.map(String), sample: rows.slice(0, 8),
      rows: rows.length, mapping,
      labels: fieldLabels(db, kind), count: items.length, skipped: skipped.length, skipped_lines: shownSkipped(skipped, 10), bad_dates, today_dates,
      notes: importNotes({ kind, header: header.map(String), rows, map: mapping, items, leftOut, costs: expenseRows, printerIdOf: importPrinterId }),
      view: items.slice(0, 8).map((x) => viewOf(kind, x)) };
  }
  /**
   * Returns the ID of a printer with the same name.
   * @param {string} name printer name from the import file
   * @returns {number|null} ID of a printer with the same name
   */
  const importPrinterId = (name) => {
    const p = name ? db.prepare('SELECT id FROM printers WHERE namekey(name) = namekey(?1) ORDER BY name = ?1 DESC').get(name) : null;
    return p ? p.id : null;
  };
  /**
   * Returns the ID of the project with the same name – if it does not exist, it is created.
   * @param {string} name project name from the import file
   * @param {{ id: number, name: string }[]} created receives a new project
   * @returns {number|null}
   */
  function importProjectId(name, created) {
    if (!name) return null;
    const p = db.prepare('SELECT id FROM projects WHERE namekey(name) = namekey(?1) ORDER BY name = ?1 DESC').get(name);
    if (p) return p.id;
    const id = Number(db.prepare('INSERT INTO projects (name) VALUES (?)').run(name).lastInsertRowid);
    created.push({ id, name });
    return id;
  }
  /**
   * Map a model to the known drawings (otherwise null, the original goes into the note).
   * @param {string} s model from the import file, e.g. "Bambu Lab X1 Carbon"
   * @returns {string|null}
   */
  function importModelOf(s) {
    const k = String(s || '').toUpperCase().replace(/\s+|-|BAMBU|LAB|PRUSA|ORIGINAL|CREALITY/g, '').replace(/^X1(CARBON)?$/, 'X1C').replace(/^A1MINI$/, 'A1M')
      .replace(/^MK4S$/, 'MK4').replace(/^MK3S\+?$|^MK3\.9S?$/, 'MK3').replace(/^ENDER\d.*$/, 'ENDER').replace(/^K1(C|MAX)?$/, 'K1');
    return getPrinterModels().includes(k) ? k : null;
  }
  // Create costs, printers, prints from the import file – one function per kind that returns the new ID
  /** @type {Record<string, (x: Record<string, any>) => number>} converted row → new ID */
  const IMPORT_INSERTERS = {
    costs: (x) => withSavedVat(db, 'expenses', x, db.prepare(`INSERT INTO expenses (date, category, description, price, shop, notes,
      order_no, warranty_until, printer_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(x.date, x.category, x.description, x.price, x.shop, x.notes, x.order_no, x.warranty_until, importPrinterId(x.printer)).lastInsertRowid),
    /**
     * Creates an imported printer; without an address, connect it first under Settings › Printers (live stays on, but connects only with an IP).
     * @param {Record<string, any>} x converted row
     * @returns {number} new ID
     */
    printers: (x) => {
      const mdl = importModelOf(x.model);
      const notes = [x.notes, x.model && !mdl ? `Modell: ${x.model}` : ''].filter(Boolean).join(' · ') || null;
      return Number(db.prepare(IMPORT_PRINTER_SQL)
        .run(x.name, x.price, x.purchase_date, x.lifetime_hours, x.power_w, notes, mdl, importIfaceFor(mdl)).lastInsertRowid);
    },
  };
  /**
   * Create costs, printers or prints (all or nothing).
   * @param {'costs'|'printers'|'prints'} kind import kind
   * @param {object[]} items converted rows
   * @param {Pick<Made, 'plates'|'projects'>} made receives the plates and projects that did not exist
   * @returns {number[]} new IDs
   */
  function importOther(kind, items, { plates, projects }) {
    const insertPrint = createPrintInserter(db, { printerId: importPrinterId, projectId: (name) => importProjectId(name, projects), plates, mark: 'importiert' });
    const insert = kind === 'prints' ? insertPrint : Object.hasOwn(IMPORT_INSERTERS, kind) ? IMPORT_INSERTERS[kind] : null;
    const ids = [];
    transaction(() => {
      for (const x of insert ? items : []) ids.push(insert(x));
    });
    return ids;
  }
  const importSpools = createSpoolInserter(db, transaction);
  /** Connect new printers right away. @returns {void} */
  function syncImportedPrinters() {
    try { syncPrinters(); } catch { /* the sync catches up every minute, or the next start does */ }
  }
  /**
   * Run the import (or with dry only remap and return the preview).
   * @param {object} body token, mapping, dry
   * @returns {object} preview or {created, kind?, skipped, skipped_lines}
   * @throws {HttpError} 400 if the preview has expired or nothing was detected
   */
  function importRun(body) {
    const c = importCache.get(String(body.token || ''));
    if (!c) throw new HttpError(400, 'Vorschau abgelaufen. Wähle die Datei noch einmal');
    const mapping = body.mapping && typeof body.mapping === 'object' ? body.mapping : {};
    const kind = c.kind || 'spools';
    const { items, skipped, duplicates, bad_dates, today_dates, spool_lines, leftOut } = convert(kind, c.rows, mapping, convertOptions(body));
    if (body.dry) return { count: items.length, duplicates, spool_lines, skipped: skipped.length, skipped_lines: shownSkipped(skipped, 10), bad_dates, today_dates,
      notes: importNotes({ kind, header: c.header, rows: c.rows, map: mapping, items, leftOut, costs: expenseRows, printerIdOf: importPrinterId }),
      view: items.slice(0, 8).map((x) => viewOf(kind, x)) };
    if (!items.length) throw new HttpError(400, nothingToImportText(skipped, duplicates, leftOut.length, requiredNames(kind)));
    const other = kind !== 'spools';
    /** @type {Made} */
    const made = { sorts: [], plates: [], projects: [], locations: [], own_kinds: [] };
    const { sorts, plates, projects, locations, own_kinds: kinds } = made;
    if (kind === 'prints') markOwnExport(items, c, mapping);
    const ids = other ? importOther(kind, items, { plates, projects }) : importSpools(items, sorts, locations, kinds);
    importCache.delete(String(body.token));
    if (!other) core.syncReels(); // refills take their reusable spool before the marks; no "kind" = spools, as older imports look too
    const at = new Date().toISOString();
    const kept = Object.fromEntries(Object.entries(made).filter(([, list]) => list.length));
    if (kind === 'printers') syncImportedPrinters();
    setSettingValue('last_import', { ids, ...(other ? { kind } : {}), at, source: c.source, ...kept, marks: importMarks(db, kind, ids) });
    const answer = { created: ids.length, duplicates, left_out: leftOut.length, skipped: skipped.length, skipped_lines: shownSkipped(skipped, 20), sorts: sorts.length };
    return other ? { ...answer, kind } : answer;
  }
  /**
   * Delete an imported printer if nothing is attached to it yet (prints, costs, AMS) and it was not connected.
   * @param {number} id printer
   * @returns {'removed'|'kept'|null} null = does not exist (any more)
   */
  function undoImportedPrinter(id) {
    const p = getRow('printers', id);
    if (!p) return null;
    const used = db.prepare(`SELECT 1 FROM prints WHERE printer_id = ? UNION SELECT 1 FROM expenses WHERE printer_id = ? UNION SELECT 1 FROM ams_units WHERE
      printer_id = ? LIMIT 1`).get(id, id, id);
    if (used || p.ip) return 'kept';
    return db.prepare('DELETE FROM printers WHERE id = ?').run(id).changes ? 'removed' : null;
  }
  // Undo per import kind: returns 'removed', 'kept' or null (did not exist any more)
  /** @type {Record<string, (id: number) => 'removed'|'kept'|null>} */
  const UNDO_IMPORTED = {
    costs: (id) => (db.prepare('DELETE FROM expenses WHERE id = ?').run(id).changes ? 'removed' : null),
    /** Undo an imported print including its filament items (for the type see UNDO_IMPORTED). */
    prints: (id) => transaction(() => {
      if (!getRow('prints', id)) return null;
      reprintWithdraw(core, id);
      removePrintRows(db, id, () => carryPrintStock(db, [id])); // removed for good: the finished stock keeps its pieces
      return 'removed';
    }),
    printers: undoImportedPrinter,
  };
  /**
   * Costs / prints: simply delete; printers only if nothing is attached to them yet.
   * @param {{ids: number[], kind: string}} li last import
   * @returns {{removed: number, kept: number}}
   */
  function undoOtherImport(li) {
    const undo = Object.hasOwn(UNDO_IMPORTED, li.kind) ? UNDO_IMPORTED[li.kind] : null;
    let removed = 0, kept = 0;
    for (const id of undo ? li.ids : []) {
      const result = undo(id);
      if (result === 'removed') removed++;
      if (result === 'kept') kept++;
    }
    return { removed, kept };
  }
  /**
   * Delete spools that have not been touched yet (no print, no consumption, not in the AMS).
   * @param {{ids: number[]}} li last import
   * @returns {{removed: number, kept: number}}
   */
  function undoSpoolImport(li) {
    let removed = 0, kept = 0;
    for (const id of li.ids) {
      const used = db.prepare('SELECT 1 FROM print_items WHERE spool_id = ? UNION SELECT 1 FROM usage_log WHERE spool_id = ? LIMIT 1').get(id, id);
      const s = getRow('spools', id);
      if (!s) continue;
      if (used || s.ams_unit_id) { kept++; continue; }
      core.reelGiveBack(s); db.prepare('DELETE FROM spools WHERE id = ?').run(id);
      removed++;
    }
    return { removed, kept };
  }
  /**
   * Undo the last import – only what has not been touched yet.
   * @returns {{removed: number, kept: number, kind: string, kept_projects: string[], kept_locations: string[]}}
   * @throws {HttpError} 400 if there is no import to undo
   */
  function importUndo() {
    const stored = getSettings().last_import;
    if (!stored || !Array.isArray(stored.ids) || !stored.ids.length) throw new HttpError(400, 'Kein Import zum Zurücknehmen');
    const li = { ...stored, kind: importKindNew(String(stored.kind || 'spools')) }; // an import saved by an older version carries the German kind
    const other = li.kind !== 'spools', since = sinceImport(db, li), untouched = { ...li, ids: since.untouched };
    const { removed, kept } = other ? undoOtherImport(untouched) : undoSpoolImport(untouched);
    if (!other) undoImportedSorts(db, li.sorts);
    undoImportedPlates(db, li.plates);
    const places = undoImportedPlaces(db, li);
    settingDelete(db, 'last_import');
    return { removed, kept: kept + since.changed, kind: li.kind, ...places };
  }

  // ---------- Export (CSV for Excel) ----------
  /**
   * CSV for Excel (semicolon, BOM, formula protection).
   * @param {Record<string, any>[]} rows
   * @param {Array<[string, (r: Record<string, any>) => any]>} cols header and value per row
   * @returns {string}
   */
  function toCsv(rows, cols) {
    // the CSV cell helper: text starting with = + - @ would be executed by Excel as a formula (print and file names sometimes come from the printer) → leading '
    return '﻿' + [cols.map((c) => csvCell(c[0])).join(';'), ...rows.map((r) => cols.map((c) => csvCell(c[1](r))).join(';'))].join('\r\n');
  }
  /** Export as CSV: stock, costs or prints (otherwise error 404). @param {string} kind @returns {string} */
  function exportCsv(kind) {
    if (kind === 'stock') return toCsv(db.prepare(`SELECT s.*, k.name AS own_kind FROM spools s LEFT JOIN own_kinds k ON k.id = s.custom_kind
      ORDER BY sortkey(s.material), sortkey(s.manufacturer), sortkey(s.color), s.purchase_date`).all(), withVat(db, STOCK_CSV_COLUMNS));
    if (kind === 'costs') {
      const printers = new Map(db.prepare('SELECT id, name FROM printers').all().map((p) => [Number(p.id), String(p.name)]));
      return toCsv(allCosts(), withVat(db, costCsvColumns(printers)));
    }
    if (kind === 'prints') {
      return toCsv(listPrints(), isOn(getSettings(), 'waste') ? [...PRINT_CSV_COLUMNS, ...WASTE_CSV_COLUMNS] : PRINT_CSV_COLUMNS);
    }
    throw new HttpError(404, 'Unbekannter Export');
  }

  Object.assign(core, /** @satisfies {CoreImport} */ ({ importPreview, importRun, importUndo, exportCsv }));
}

/**
 * What createImportRoutes registers in the core (for the areas see the core in lib/core/core.js).
 * @typedef {object} CoreImportRoutes
 * @property {RouteTable} IMPORT_ROUTES
 * @property {({ res, method, action }: ApiRoute) => boolean} exportRoute GET export/<kind>.csv
 */
/** @typedef {import('../core/types.js').AppRequest} AppRequest */
/** @typedef {import('../core/types.js').JsonBody} JsonBody */
/** @typedef {import('../core/types.js').ApiRoute} ApiRoute */
/** @typedef {import('../core/types.js').RouteTable} RouteTable */
/**
 * API routes for import (file, Spoolman, accept, undo) and export as CSV.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createImportRoutes(core) {
  const { db, HttpError, readBody, today, reply, getSettings, importPreview, importRun, importUndo, exportCsv } = core;

  // ---------- Import: CSV / Excel / Spoolman → preview → accept (last import can be undone) ----------
  /**
   * Returns the preview (importPreview)
   * @param {AppRequest} req body = file
   * @param {URL} url ?name=, kind=
   * @returns {Promise<Record<string, any>>} preview (importPreview)
   */
  async function importFilePreview(req, url) {
    const name = cutText(plainText(url.searchParams.get('name') || 'import.csv'), IMPORT_NAME_MAX) || 'import.csv';
    const buf = await readRawLimited(req, IMPORT_MAX_BYTES, 'Datei zu groß (höchstens 20 MB)', HttpError);
    let rows;
    try { rows = readTable(buf, name); } catch (e) { throw new HttpError(400, e.message); }
    return importPreview(rows, name, importKindNew(String(url.searchParams.get('kind') || 'spools')));
  }
  /**
   * Preview of an import from Spoolman.
   * @param {JsonBody} body url
   * @returns {Promise<Record<string, any>>}
   */
  async function importSpoolmanPreview(body) {
    const base = String(body.url || '').trim().replace(/(?<!\/)\/+$/, '').replace(/\/api\/v1$/, '');
    if (schemeMissing(base)) throw new HttpError(400, schemeMissingText('Adresse des Spoolman-Servers', 'http://192.168.178.60:7912'));
    if (!/^https?:\/\/[\w.\-:[\]]+(\/[\w.\-/]*)?$/i.test(base)) throw new HttpError(400, 'Adresse wie http://192.168.178.60:7912');
    if (brokenAddress(base)) throw new HttpError(400, 'Adresse des Spoolman-Servers ungültig (Beispiel: http://192.168.178.60:7912)');
    return importPreview(spoolmanRows(await fetchSpoolmanSpools(base, { HttpError, maxBytes: IMPORT_MAX_BYTES, timeoutMs: SPOOLMAN_TIMEOUT_MS })), 'Spoolman');
  }
  /** Last import (for undo). @returns {{ at?: string, source?: string, count?: number, kind?: string, kind_label?: string }} */
  function lastImportInfo() {
    const last = getSettings().last_import;
    if (!last || !last.ids) return {};
    const kind = importKindNew(String(last.kind || 'spools'));
    /** @type {Record<string, { label?: string }>} */
    const kinds = IMPORT_KINDS;
    return { at: last.at, source: last.source, count: last.ids.length, kind, kind_label: (kinds[kind] || {}).label };
  }
  /** Import kinds with field names and required fields. @returns {Record<string, { label: string, labels: Record<string, string>, required: string[] }>} */
  const importKinds = () => Object.fromEntries(Object.entries(IMPORT_KINDS).map(([k, v]) => [k, { label: v.label, labels: fieldLabels(db, k), required: v.required }]));
  /** @type {RouteTable} */
  const IMPORT_ROUTES = {
    file: { POST: async ({ req, res, url }) => reply(res, 200, await importFilePreview(req, url)) },
    spoolman: { POST: async ({ req, res }) => reply(res, 200, await importSpoolmanPreview(await readBody(req))) },
    run: { POST: async ({ req, res }) => reply(res, 200, importRun(await readBody(req))) },
    undo: { POST: ({ res }) => reply(res, 200, importUndo()) },
    last: { GET: ({ res }) => reply(res, 200, lastImportInfo()) },
    kinds: { GET: ({ res }) => reply(res, 200, importKinds()) },
  };
  /** GET export/<kind>.csv @param {ApiRoute} route @returns {boolean} */
  function exportRoute({ res, method, action }) {
    if (method !== 'GET' || !action) return false;
    const kind = action.replace(/\.csv$/, '');
    const csv = exportCsv(kind);
    return sendBuffer(res, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${kind}-${today()}.csv"` }, csv);
  }

  Object.assign(core, /** @satisfies {CoreImportRoutes} */ ({ IMPORT_ROUTES, exportRoute }));
}
