// "All as ZIP" (function "export"): all data to take along into other programs – an Excel workbook (one sheet per table),
// the same data as CSV per table and a README. Credentials, sessions and internal counters stay out.
//   GET comfort/all.zip → 'layerholm-daten-<day>.zip' (admin only)
// The data backup is meant for restoring, not this export.
import { germanDay } from '../util/util.js';
import { zipFiles } from '../util/zip.js';
import { README_FILE, dataExportName } from '../util/user-file-names.js';
import { draftWithoutPhotos } from '../inventory/incoming-photos.js';
import { zonedNow } from '../util/local-time.js';
import { multicolorText } from '../core/terms.js';
import { TABLE_RENAMES, COLUMN_RENAMES } from '../db/names-migration.js';
import { cutText } from '../../shared/cut-text.js';

// Tables that do NOT belong in the export (credentials, sessions, internal counters, large measurement series).
// trash: deleted rows as JSON (including printers with their access code), ai_jobs: whole order mails with address, lib_sources: folders/shares
// Bookkeeping of the app, no data of the workshop: the marks of the sample and test data, the queues of the guest gateway, the list of archived copies.
// Every new table must be named in tests/export-tables-test.mjs, as data or as bookkeeping.
const BOOKKEEPING = 'demo_|test_project_state$|receipt_archive_files$|wish_traces$|'
  + 'gateway_(reset_links|wish_ref)$|spoolman_job_use$|';
const SKIP = new RegExp('^(' + BOOKKEEPING + 'sqlite_|settings$|users?$|sessions?$|auth|api_keys?|tokens?|alert_state$|notify_queue$|power_log$|power_log_rev$'
  + '|power_price_log$|power_meter$|printfile_archived$|scale_log$|job_events$|spool_photos$|quote_photos$|label_map$|app_log|log$|trash$|ai_jobs$|lib_sources$|_)', 'i');
// Columns with credentials (printers.code = Bambu access code / API key / password, login = user name on the printer)
const SECRET_COL = /^(code|login|pass|pin)$|token|password|passwd|secret|access_code|pass_hash|totp|api_key|apikey/i;
// Sheet names for known tables; their order is also the order of the sheets
const NICE = { spools: 'Rollen', prints: 'Drucke', print_items: 'Druck-Filamente', expenses: 'Kosten', projects: 'Projekte', customers: 'Kunden', printers: 'Drucker',
  locations: 'Lagerorte', sorts: 'Steckbriefe', hotends: 'Hotends', plates: 'Druckplatten', parts: 'Kleinteile', purchases: 'Einkäufe', planned_prints: 'Warteschlange',
  usage_log: 'Verbrauch', /** Sheet name with the current name of the multicolor unit. @returns {string} */
  get ams_units() { return multicolorText('Mehrfarb-Einheiten'); },
  maint_tasks: 'Wartung', calib: 'Kalibrierung', wishes: 'Druckwünsche', shopping: 'Einkaufszettel', inventories:
  'Inventuren',
  accessory_stock: 'Zubehör-Bestand', overhead_contributions: 'Unkostenbeiträge' };
// The other tables: a sheet only when they hold something. Every exported table has a German name here or above (tests/export-tables-test.mjs).
const MORE_NAMES = { ai_alias: 'KI-Zuordnungen', dry_log: 'Trocknungen', dunnings: 'Mahnungen', empty_spool_log: 'Leerspulen-Verlauf', empty_spools: 'Leerspulen',
  filament_profiles: 'Filament-Profile', gateway_block_pending: 'Gast-Zugang Sperren offen', gateway_delete_pending: 'Gast-Zugang Löschungen offen',
  gateway_delete_times: 'Gast-Zugang Löschzeiten', gateway_deleted: 'Gast-Zugang gelöschte Wünsche',
  gateway_deletion: 'Gast-Zugang Löschaufträge',
  gateway_deletion_log: 'Gast-Zugang Lösch-Protokoll', gateway_files: 'Gast-Zugang Dateien', gateway_guests: 'Gast-Zugang Gäste',
  gateway_inquiry_open: 'Gast-Zugang Auskünfte offen',
  humidity_log: 'Luftfeuchte-Verlauf', incoming: 'Unterwegs', invoice_logos: 'Rechnungs-Logos', invoice_numbers_issued: 'Vergebene Rechnungsnummern',
  invoices: 'Rechnungen', label_prints: 'Gedruckte Etiketten', loc_sensors: 'Lagerort-Sensoren', maint_log: 'Wartungs-Verlauf', model_parts: 'Modell-Teile',
  model_profiles: 'Modell-Profile', models: 'Modelle', nfc_tags: 'NFC-Chips', own_kinds: 'Eigene Arten', parts_log: 'Kleinteile-Verlauf', payments: 'Zahlungen',
  planned_parts: 'Warteschlange Kleinteile', price_history: 'Preisverlauf', print_products: 'Drucke für den Vorrat', printer_jobs: 'Drucke vom Drucker',
  print_reprints: 'Nachdruck-Antworten', queue_ticks: 'Warteschlange abgehakt',
  product_moves: 'Bestandsbuchungen', product_parts: 'Produkt-Teile', product_transfers: 'Umlagerungen fertiger Teile',
  product_variants: 'Produkt-Varianten', products: 'Produkte', purchase_receipt_devices: 'Kaufbelege Geräte',
  purchase_receipt_docs: 'Kaufbelege', project_slips: 'Auftragszettel', slip_steps: 'Auftragszettel-Schritte',
  repair_log: 'Reparatur-Verlauf', repairs: 'Reparaturen', shop_groups: 'Shop-Gruppen', shop_links: 'Shop-Links',
  shop_shipping: 'Shop-Versandkosten', sort_codes: 'Sorten-Codes', sort_tags: 'Sorten-Chips', spool_tare: 'Leerspulen-Gewichte',
  spool_tare_size: 'Leerspulen-Gewichte je Größe', webhooks: 'Webhooks', wish_images: 'Wunsch-Fotos', wish_messages: 'Wunsch-Nachrichten', wish_parts: 'Wunsch-Teile' };
// Excel allows at most 31 characters per sheet name; duplicate names are shortened to 28 and get "_<number>" appended
const MAX_SHEET_NAME = 31;
const SHEET_NAME_BEFORE_SUFFIX = 28;
// unknown tables come after all known ones
const UNKNOWN_TABLE_RANK = 999;
// Excel holds at most 32,767 characters per cell – truncate with some margin
const MAX_CELL_TEXT = 32000;
// Column names A–Z, AA …: 26 letters starting at character code 65 ("A")
const LETTERS = 26;
const CHAR_CODE_A = 65;
// Byte order mark at the start of every CSV file so that Excel recognizes it as UTF-8
const UTF8_BOM = '﻿';

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_PACKAGE_RELS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const NS_OFFICE_RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const CT_OFFICE = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
// Style sheet: font 0 normal, font 1 bold (for the header row, cell format s="1")
const STYLES_XML = `${XML_HEAD}<styleSheet xmlns="${NS_MAIN}">`
  + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
  + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
  + '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0"/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>';

/** Escape text for XML; control characters that XML does not allow are dropped. @param {unknown} text @returns {string} */
const xmlEscape = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

/**
 * Excel column name for a column number (0 → A, 25 → Z, 26 → AA).
 * @param {number} index column, starting at 0
 * @returns {string}
 */
function columnName(index) {
  let name = '';
  let rest = index + 1;
  while (rest) {
    const letter = (rest - 1) % LETTERS;
    name = String.fromCharCode(CHAR_CODE_A + letter) + name;
    rest = Math.floor((rest - 1) / LETTERS);
  }
  return name;
}

/**
 * One cell as XML; numbers as numbers, everything else as text (header row bold).
 * @param {unknown} value
 * @param {number} row row, starting at 1
 * @param {number} column column, starting at 0
 * @returns {string} '' for empty cells
 */
function cellXml(value, row, column) {
  const ref = `${columnName(column)}${row}`;
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${ref}"><v>${value}</v></c>`;
  const text = xmlEscape(cutText(String(value), MAX_CELL_TEXT));
  return `<c r="${ref}" t="inlineStr"${row === 1 ? ' s="1"' : ''}><is><t xml:space="preserve">${text}</t></is></c>`;
}

/**
 * One worksheet (header row frozen).
 * @param {string[]} head column names
 * @param {Record<string, any>[]} rows rows
 * @returns {string}
 */
function sheetXml(head, rows) {
  const all = [head, ...rows.map((row) => head.map((h) => row[h]))];
  const frozenHeader = '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>';
  const rowsXml = all.map((row, i) => `<row r="${i + 1}">${row.map((v, c) => cellXml(v, i + 1, c)).join('')}</row>`).join('');
  return `${XML_HEAD}<worksheet xmlns="${NS_MAIN}">${frozenHeader}<sheetData>${rowsXml}</sheetData></worksheet>`;
}

/**
 * [Content_Types].xml of the workbook: which part is which file type.
 * @param {number} count number of sheets
 * @returns {string}
 */
function contentTypesXml(count) {
  const sheets = Array.from({ length: count }, (_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${CT_OFFICE}.worksheet+xml"/>`);
  return `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
    + `<Override PartName="/xl/workbook.xml" ContentType="${CT_OFFICE}.sheet.main+xml"/>`
    + `<Override PartName="/xl/styles.xml" ContentType="${CT_OFFICE}.styles+xml"/>${sheets.join('')}</Types>`;
}

/** Workbook and its references to sheets and styles. @param {{ name: string }[]} sheets @returns {{ workbook: string, workbookRels: string }} */
function workbookXml(sheets) {
  const sheetList = sheets.map((s, i) => `<sheet name="${xmlEscape(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('');
  const sheetRels = sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS_OFFICE_RELS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('');
  return {
    workbook: `${XML_HEAD}<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_OFFICE_RELS}"><sheets>${sheetList}</sheets></workbook>`,
    workbookRels: `${XML_HEAD}<Relationships xmlns="${NS_PACKAGE_RELS}">${sheetRels}`
      + `<Relationship Id="rId${sheets.length + 1}" Type="${NS_OFFICE_RELS}/styles" Target="styles.xml"/></Relationships>`,
  };
}

/**
 * Excel workbook (.xlsx = ZIP of XML parts), one sheet per table.
 * @param {{ name: string, head: string[], rows: Record<string, any>[] }[]} sheets
 * @returns {Buffer}
 */
function xlsx(sheets) {
  const { workbook, workbookRels } = workbookXml(sheets);
  const rootRels = `${XML_HEAD}<Relationships xmlns="${NS_PACKAGE_RELS}">`
    + `<Relationship Id="rId1" Type="${NS_OFFICE_RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  /** @type {Array<[string, string|Buffer]>} */
  const files = [
    ['[Content_Types].xml', contentTypesXml(sheets.length)],
    ['_rels/.rels', rootRels],
    ['xl/workbook.xml', workbook],
    ['xl/_rels/workbook.xml.rels', workbookRels],
    ['xl/styles.xml', STYLES_XML],
  ];
  sheets.forEach((s, i) => files.push([`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s.head, s.rows)]));
  return zipFiles(files);
}

/**
 * CSV cell for the export: numbers with a German decimal comma. Text starting with = + - @ would be executed by Excel as a formula
 * → defuse with ' – unlike csvCell (util.js) also text such as "-12,5", because in the export a text column is text
 * and should not turn into a number on opening. Real numbers (typeof number) stay numbers.
 * @param {unknown} value
 * @returns {string}
 */
function csvCell(value) {
  if (value === null || value === undefined) return '';
  let text = typeof value === 'number' ? String(value).replace('.', ',') : String(value);
  if (typeof value !== 'number' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** One table as CSV (semicolon, UTF-8 with BOM, Windows line endings). @param {{ head: string[], rows: Record<string, any>[] }} sheet @returns {string} */
const sheetCsv = (sheet) => UTF8_BOM + [sheet.head.join(';'), ...sheet.rows.map((row) => sheet.head.map((h) => csvCell(row[h])).join(';'))].join('\r\n');

/** German sheet name of a table, empty if none. @param {string} table @returns {string|undefined} */
export const niceName = (table) => /** @type {Record<string, string>} */ (NICE)[table] ?? /** @type {Record<string, string>} */ (MORE_NAMES)[table];

/**
 * Sheet name and table for the list of renamed names: "Drucke (prints)" or just the table name.
 * @param {string} table table (new name)
 * @returns {string}
 */
const sheetLabel = (table) => (niceName(table) ? `Blatt „${niceName(table)}“ (Tabelle ${table})` : `Blatt ${table}`);

/**
 * Rows "old → new" for the README: tables whose sheet is named after the table name, and columns of the sheets. The list comes from the
 * renames of the database (lib/db/names-migration.js), so new renames appear in it without further upkeep. Excluded is whatever the export never contains.
 * @returns {string[]}
 */
export function renamedLines() {
  const tables = Object.entries(TABLE_RENAMES).filter(([, now]) => !SKIP.test(now) && !(now in NICE)).map(([old, now]) => `Blatt ${old} → ${niceName(now) ?? now}`);
  const named = Object.entries(MORE_NAMES).map(([table, now]) => `Blatt ${table} → ${now}`); // earlier exports called the sheet like the table
  const columns = Object.entries(COLUMN_RENAMES).filter(([table]) => !SKIP.test(table))
    .flatMap(([table, map]) => Object.entries(map).filter(([, now]) => !SECRET_COL.test(now)).map(([old, now]) => `${sheetLabel(table)}: Spalte ${old} → ${now}`));
  return [...tables, ...named, ...columns];
}

/**
 * Section of the README about renamed sheets and column headers (empty if there is nothing to mention).
 * @returns {string}
 */
const renamedText = () => {
  const lines = renamedLines();
  return lines.length ? `\r\nUmbenannt (alt → neu): Excel-Makros und Skripte, die diese Namen nutzen, brauchen die neuen Namen.\r\n${lines.join('\r\n')}\r\n` : '';
};

/**
 * Explanation in the ZIP of what is in it and what is not.
 * @param {string} day "YYYY-MM-DD"
 * @returns {string}
 */
const readmeText = (day) => `Layerholm: alle Daten vom ${germanDay(day)}\r\n\r\n`
  + `layerholm-${day}.xlsx: eine Excel-Mappe, ein Blatt je Bereich (Rollen, Drucke, Kosten …).\r\n`
  + 'csv/: dieselben Daten als CSV (Semikolon, UTF-8), für andere Programme.\r\n\r\n'
  + 'Nicht enthalten: Einstellungen mit Zugangsdaten, Benutzer und Passwörter, Fotos und Druckdateien.\r\n'
  + 'Zum Wiederherstellen ist die Datensicherung (Einstellungen › Datensicherung & Export) gedacht, nicht diese Datei.\r\n'
  + 'Der Import der App liest diese CSV-Dateien nicht. Dafür gibt es unter „Export (Excel / CSV)“ die Knöpfe „Lager“, „Ausgaben“ und „Drucke“.\r\n'
  + renamedText();

/**
 * Addresses may carry credentials. A camera address keeps everything but user, password and query; of a webhook only the server stays (the path
 * is often the secret itself).
 * @param {string} table
 * @param {Record<string, any>} row changed in place
 * @returns {void}
 */
export function addressWithoutSecrets(table, row) {
  const column = table === 'printers' ? 'camera_url' : table === 'webhooks' ? 'url' : '';
  if (!column || !row[column]) return;
  const url = URL.canParse(row[column]) ? new URL(row[column]) : null;
  if (!url?.host) row[column] = '';
  else row[column] = table === 'webhooks' ? `${url.protocol}//${url.host}` : `${url.protocol}//${url.host}${url.pathname}`;
}

/**
 * Column names of a table without BLOB columns (photos and other bytes do not belong in the export) and without secrets.
 * @param {import('../core/types.js').Db} db
 * @param {string} table
 * @returns {string[]}
 */
const exportColumns = (db, table) => db.prepare(`PRAGMA table_info(${table})`).all().filter((c) => !/blob/i.test(c.type || '') && !SECRET_COL.test(c.name))
  .map((c) => c.name);

/** Exportable tables: known ones first (order as NICE), then the rest alphabetically. @param {import('../core/types.js').Db} db @returns {string[]} */
function exportTables(db) {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((t) => String(t.name)).filter((t) => !SKIP.test(t));
  const order = Object.keys(NICE);
  const rank = (table) => order.indexOf(table) + 1 || UNKNOWN_TABLE_RANK;
  return tables.sort((a, b) => (rank(a) - rank(b)) || a.localeCompare(b));
}

/**
 * The columns a CSV of "All as ZIP" can have, per table: today's names and the ones of earlier versions.
 * @param {import('../core/types.js').Db} db
 * @returns {{ table: string, columns: string[], old: string[] }[]}
 */
export const rawTableHeads = (db) => exportTables(db).map((table) => ({ table, columns: exportColumns(db, table),
  old: Object.keys(/** @type {Record<string, Record<string, string>>} */ (COLUMN_RENAMES)[table] || {}) }));

/**
 * Data export "All as ZIP".
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, featOn: (key: string) => boolean }} deps
 * @returns {{ sendExportZip: (req: any, res: any) => void }}
 */
export function createDataExport({ db, HttpError, featOn }) {
  /**
   * Unique sheet name (Excel does not distinguish case, forbids \ / ? * [ ] :).
   * @param {string} table
   * @param {Set<string>} usedNames already assigned names (lower case); is appended to
   * @returns {string}
   */
  function sheetName(table, usedNames) {
    let name = cutText((niceName(table) || table).replace(/[\\/?*[\]:]/g, '_'), MAX_SHEET_NAME);
    while (usedNames.has(name.toLowerCase())) name = `${cutText(name, SHEET_NAME_BEFORE_SUFFIX)}_${usedNames.size}`;
    usedNames.add(name.toLowerCase());
    return name;
  }

  /**
   * Sheets per table: without secret columns; empty unknown tables are dropped.
   * @returns {{ table: string, name: string, head: string[], rows: Record<string, any>[] }[]}
   */
  function collectSheets() {
    const sheets = [];
    const usedNames = new Set();
    for (const table of exportTables(db)) {
      const head = exportColumns(db, table);
      if (!head.length) continue;
      const rows = db.prepare(`SELECT ${head.map((h) => `"${h}"`).join(', ')} FROM "${table}"`).all();
      if (table === 'incoming') for (const row of rows) row.draft = draftWithoutPhotos(row.draft);
      for (const row of rows) addressWithoutSecrets(table, row);
      if (!rows.length && !NICE[table]) continue;
      sheets.push({ table, name: sheetName(table, usedNames), head, rows });
    }
    return sheets;
  }

  /** All data as ZIP (Excel workbook + CSV per table + README). @returns {{ name: string, buf: Buffer, sheets: { name: string, rows: number }[] }} */
  function exportAll() {
    const sheets = collectSheets();
    const day = zonedNow().ymd;
    /** @type {Array<[string, string|Buffer]>} */
    const files = [[`layerholm-${day}.xlsx`, xlsx(sheets)]];
    for (const sheet of sheets) files.push([`csv/${sheet.name}.csv`, sheetCsv(sheet)]);
    files.push([README_FILE, readmeText(day)]);
    return { name: dataExportName(day), buf: zipFiles(files), sheets: sheets.map((s) => ({ name: s.name, rows: s.rows.length })) };
  }

  /**
   * GET comfort/all.zip: admin only, ZIP as download.
   * @param {any} req request
   * @param {any} res response
   * @returns {void}
   */
  function sendExportZip(req, res) {
    if (!featOn('export')) throw new HttpError(404, 'Export ist unter Einstellungen › Funktionen abgeschaltet');
    if (!(req.me && req.me.role === 'admin')) throw new HttpError(403, 'Nur für Admins');
    const zip = exportAll();
    res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${zip.name}"`, 'Content-Length': zip.buf.length });
    res.end(zip.buf);
  }

  return { sendExportZip };
}
