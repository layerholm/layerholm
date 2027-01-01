// Spool import: CSV (Excel "CSV UTF-8" or Layerholm export), Excel file (.xlsx) or directly from a Spoolman server.
// Flow: file/address → preview with detected columns → accept. The last import can be undone
// as long as nothing has happened to the spools yet.
import { vatFromCells } from '../inventory/vat-price.js';
import { sortTemps } from './sort-temps.js';
import { isUtf8 } from 'node:buffer';
import { readZipEntries, zipUnpackedSize } from './zip3mf.js';
import { DEFAULT_SPOOL_G, parseAmount, germanDecimal, isPlausibleDate, isRealDate, countsAsOpened, categoryNow, round2, localDay } from './util.js';
import { MS_PER_DAY, MS_PER_SECOND } from './time-units.js';
import { TEXT_SHORT_MAX, TEXT_LONG_MAX } from '../http/text-limits.js';
import { cutText } from '../../shared/cut-text.js';

const HEADER_ROWS = 1;              // line number in the file = index + 1 (header) + 1 (counting from 1)
const FIRST_DATA_LINE = HEADER_ROWS + 1;
const LETTERS = 26;                 // column letters A–Z in Excel cell references
const CHAR_CODE_BEFORE_A = 64;      // 'A'.charCodeAt(0) - 1: A = 1
/** Limits of an Excel file: its last column is XFD; more unpacked text or cells than this is no list of spools */
const MAX_COLUMNS = 16384, MAX_SHEET_BYTES = 100 * 1024 * 1024, MAX_CELLS = 2_000_000;
const MAX_CODE_POINT = 0x10ffff;    // last Unicode character
const HEX_RADIX = 16;
const MAX_KG_GUESS = 20;            // "3" as a spool weight means kg – up to this value
const GRAMS_PER_KG = 1000;
const EXCEL_EPOCH_UTC = Date.UTC(1899, 11, 30); // day 0 of the Excel serial numbers
/** Rounding noise of a serial number that stands for midnight */
const EXCEL_SLACK = 1e-6;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_MINUTE = 60;
const MAX_QTY_COST = 999;           // quantity per cost entry
const MAX_QTY_SPOOLS = 50;          // spools per row
const DEFAULT_LIFETIME_H = 5000;    // service life of a printer if the file gives none
const DEFAULT_POWER_W = 150;        // power consumption of a printer if the file gives none
const CENTS = 100;                 // cents per euro (rounding the price per kg to a spool price)
const JSON_SNIFF_CHARS = 16;        // this many characters at the start show whether a file is JSON
const MORE_COLORS_MAX = 2;          // further color codes beside the first one
const MAX_TEMP_C = 400;            // higher temperatures in a file count as an error
const SHORT_NAME_CHARS = 4;         // column names this short must match exactly, longer ones only at the start (a "material type" header → material)
// Maximum lengths of the text fields: the same as in the app, so that the own export comes back whole
const TEXT_MAX = { short: TEXT_SHORT_MAX, notes: TEXT_LONG_MAX };

// App columns ← possible headers (compared in lowercase, without special characters)
const COLS = {
  manufacturer: ['hersteller', 'marke', 'brand', 'vendor', 'manufacturer', 'filamentvendorname', 'vendorname'],
  material: ['material', 'typ', 'type', 'filamentmaterial', 'sorte'],
  color: ['farbe', 'color', 'colour', 'farbname', 'filamentname', 'name'],
  color_hex: ['farbcode', 'hex', 'colorhex', 'filamentcolorhex', 'farbehex'],
  more_colors: ['weiterefarben', 'morecolors', 'multicolorhexes', 'filamentmulticolorhexes'],
  weight_g: ['rollengewicht', 'rollengewichtg', 'gewicht', 'gewichtg', 'initialweight', 'filamentweight', 'nettogewicht', 'weight', 'groesse', 'größe'],
  remaining_g: ['restgewicht', 'restgewichtg', 'rest', 'restg', 'remainingweight', 'remaining', 'verbleibend'],
  price: ['preis', 'preis€', 'preiseur', 'price', 'kosten', 'filamentprice'],
  list_price: [],
  purchase_date: ['kaufdatum', 'gekauft', 'datum', 'purchasedate', 'registered', 'date'],
  opened_at: [], emptied_at: [], dried_at: [],
  shop: ['shop', 'händler', 'haendler', 'gekauftbei', 'store'],
  location: ['lagerort', 'ort', 'location', 'regal', 'fach', 'platz'],
  // after location: a file with only a column "Fach" means the storage place by it, as before
  bin: ['fach'], refill: ['refill'],
  status: ['status', 'zustand', 'archived'],
  notes: ['notiz', 'notizen', 'bemerkung', 'kommentar', 'comment', 'notes'],
  qty: ['anzahl', 'menge', 'stück', 'stueck', 'qty', 'quantity', 'count'],
  nozzle_temp: ['düse', 'duese', 'düsec', 'duesec', 'düsentemperatur', 'düsentemperatur', 'nozzletemp', 'filamentsettingsextrudertemp', 'settingsextrudertemp'],
  bed_temp: ['bett', 'bettc', 'betttemperatur', 'bedtemp', 'filamentsettingsbedtemp', 'settingsbedtemp'],
  own_kind: ['eigeneart', 'ownkind'],
  is_sample: ['probe', 'sample'], vat_mode: ['mwstart'], vat_pct: ['mwst', 'mwstsatz'], price_net: ['netto', 'netto€'],
};
const COL_LABELS = { manufacturer: 'Hersteller', material: 'Material', color: 'Farbe', color_hex: 'Farbcode', more_colors: 'Weitere Farben',
  weight_g: 'Rollengewicht g', remaining_g: 'Restgewicht g',
  price: 'Preis €', list_price: 'Listenpreis €', purchase_date: 'Kaufdatum', opened_at: 'Angebrochen', emptied_at: 'Verbraucht',
  dried_at: 'Getrocknet', shop: 'Shop', location: 'Lagerort', bin: 'Fach', refill: 'Refill', status: 'Status', notes: 'Notiz', qty: 'Anzahl',
  nozzle_temp: 'Düse °C', bed_temp: 'Bett °C', own_kind: 'Eigene Art', is_sample: 'Probe', vat_mode: 'MwSt.-Art', vat_pct: 'MwSt. %', price_net: 'Netto €' };
/** Header for comparison: lowercase, without spaces and special characters. @param {unknown} s @returns {string} */
const key = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9äöüß€]/g, '');

/** @typedef {string[][]} TableRows table as rows of cells (texts) */

// ---------- Reading files ----------
/** Separator of the CSV file: the most frequent of ; tab , in the first line. @param {string} text @returns {string} */
function csvSeparator(text) {
  const first = text.split(/\r?\n/, 1)[0] || '';
  return [';', '\t', ','].map((c) => /** @type {[string, number]} */ ([c, first.split(c).length])).sort((a, b) => b[1] - a[1])[0][0];
}

/** Remove empty rows (only spaces). @param {TableRows} rows @returns {TableRows} */
const withoutEmptyRows = (rows) => rows.filter((r) => r.some((x) => String(x).trim()));

/** Read CSV (quotation marks, "" as a character, CRLF/LF/CR); a BOM at the start is removed. @param {string} text @param {string} [separator] if known @returns {TableRows} */
export function parseCsv(text, separator = '') {
  text = String(text).replace(/^﻿/, '');
  const sep = separator || csvSeparator(text);
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted && c === '"' && text[i + 1] === '"') { cell += '"'; i++; continue; }
    if (quoted && c === '"') { quoted = false; continue; }
    if (quoted) { cell += c; continue; }
    if (c === '"') { quoted = true; continue; }
    if (c === sep) { row.push(cell); cell = ''; continue; }
    if (c !== '\n' && c !== '\r') { cell += c; continue; }
    if (c === '\r' && text[i + 1] === '\n') i++;
    row.push(cell); rows.push(row); row = []; cell = '';
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return withoutEmptyRows(rows);
}

/** XML content as text: remove tags, resolve entities. @param {string} s @returns {string} */
const xmlText = (s) => String(s).replace(/<[^<>]+>/g, '').replace(/&#(x[0-9a-f]+|\d+);/gi, (whole, code) => characterOf(code) ?? whole)
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
/** Character of a numeric XML entity ("228", "xE4"), null for a number that is none. @param {string} code @returns {string|null} */
const characterOf = (code) => {
  const n = code[0].toLowerCase() === 'x' ? parseInt(code.slice(1), HEX_RADIX) : Number(code);
  return n <= MAX_CODE_POINT ? String.fromCodePoint(n) : null;
};

/** Column number (0-based) from a cell reference such as "AB12". @param {string} ref @returns {number} */
function columnIndex(ref) {
  let n = 0;
  for (const ch of ref.replace(/\d+/g, '')) n = n * LETTERS + (ch.charCodeAt(0) - CHAR_CODE_BEFORE_A);
  if (n > MAX_COLUMNS) throw new Error('Die Excel-Datei ist beschädigt: Eine Zelle liegt außerhalb der Tabelle');
  return n - 1;
}

/** Number of a worksheet from the file name ("sheet3.xml" → 3). @param {string} name @returns {number} */
const sheetNumber = (name) => Number(name.match(/(?<!\d)(\d+)\.xml/)[1]);

/**
 * First worksheet (lowest number) of the Excel file.
 * @param {Record<string, string>} entries unpacked files
 * @returns {string|undefined} file name in the archive
 */
const firstSheetName = (entries) => Object.keys(entries).filter((n) => /sheet\d+\.xml$/.test(n)).sort((a, b) => sheetNumber(a) - sheetNumber(b))[0];

/** Number formats of Excel that show a time of day or a duration (built in: h:mm …, mm:ss …) */
const TWO_DIGITS = 2;
const TIME_FORMATS = [18, 19, 20, 21, 45, 46, 47];
/** Is a format of the file a pure time? Text in quotes and color or locale blocks do not count. @param {string} code @returns {boolean} */
const isTimeCode = (code) => { const bare = code.replace(/&quot;.*?&quot;|\[(?![hms]+\])[^\]]*\]/gi, ''); return /[hs]/i.test(bare) && !/[yd]/i.test(bare); };

/**
 * Cell styles (s="…") that show a time: Excel stores "3:30" as the fraction of a day.
 * @param {string} styles xl/styles.xml
 * @returns {Set<string>} style numbers
 */
function timeStyles(styles) {
  const own = [...styles.matchAll(/<numFmt\b[^>]*?numFmtId="(\d+)"[^>]*?formatCode="([^"]*)"/g)].filter((m) => isTimeCode(m[2])).map((m) => Number(m[1]));
  const formats = new Set([...TIME_FORMATS, ...own]);
  const cellStyles = (/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles) || [])[1] || '';
  const ids = [...cellStyles.matchAll(/<xf\b[^>]*?(?:\/>|>)/g)].map((m) => Number((/numFmtId="(\d+)"/.exec(m[0]) || [])[1]));
  return new Set(ids.flatMap((id, i) => (formats.has(id) ? [String(i)] : [])));
}

/** A fraction of a day as "h:mm:ss". @param {number} days @returns {string} */
function clockText(days) {
  const total = Math.round(days * MS_PER_DAY / MS_PER_SECOND);
  /** At least two digits. @param {number} n @returns {string} */
  const two = (n) => String(n).padStart(TWO_DIGITS, '0');
  return `${Math.floor(total / SECONDS_PER_HOUR)}:${two(Math.floor(total / SECONDS_PER_MINUTE) % SECONDS_PER_MINUTE)}:${two(total % SECONDS_PER_MINUTE)}`;
}

/**
 * Value of a cell: shared text (t="s"), embedded text (inlineStr) or value.
 * @param {string} attrs attributes of the <c> tag
 * @param {string} inner content of the <c> tag
 * @param {{ shared: string[], times: Set<string> }} book shared texts from sharedStrings.xml and the time styles
 * @returns {string}
 */
function xlsxCellValue(attrs, inner, { shared, times }) {
  const t = (/\bt="(\w+)"/.exec(attrs) || [])[1];
  const v = (/<v>([\s\S]*?)<\/v>/.exec(inner) || [])[1];
  if (t === 's') return shared[Number(v)] ?? '';
  if (t === 'inlineStr') return xmlText((/<is>([\s\S]*?)<\/is>/.exec(inner) || [])[1] || '');
  const style = (/\bs="(\d+)"/.exec(attrs) || [])[1];
  if (v !== undefined && !t && style !== undefined && times.has(style) && Number(v) >= 0) return clockText(Number(v));
  // A numeric cell is stored with a decimal point (812.34500000000003): handed on with a comma, or 812.345 g would read as 812345
  if (v !== undefined && (t === undefined || t === 'n') && /[.eE]/.test(v) && Number.isFinite(Number(v))) return germanDecimal(Number(v));
  if (v !== undefined) return xmlText(v);
  return '';
}

/**
 * A <row> of the table as cells; gaps (missing cells) become empty.
 * @param {string} rowXml
 * @param {{ shared: string[], times: Set<string> }} book
 * @returns {string[]}
 */
function xlsxRow(rowXml, book) {
  const row = [];
  for (const cellMatch of rowXml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const attrs = cellMatch[1], inner = cellMatch[2] || '';
    const ref = (/\br="([A-Z]+\d+)"/.exec(attrs) || [])[1];
    row[ref ? columnIndex(ref) : row.length] = xlsxCellValue(attrs, inner, book);
  }
  return Array.from(row, (x) => x ?? '');
}

/** Message for a file beyond the limits */
const TOO_LARGE = 'Die Excel-Tabelle ist zu groß. Teile sie auf oder speichere sie als CSV';
/** All rows of a worksheet; a few rows with a cell far to the right must not fill the memory. @param {string} xml @param {{ shared: string[], times: Set<string> }} book */
function sheetRows(xml, book) {
  const rows = [];
  let cells = 0;
  for (const match of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = xlsxRow(match[1], book);
    if ((cells += row.length) > MAX_CELLS) throw new Error(TOO_LARGE);
    rows.push(row);
  }
  return rows;
}
/**
 * Read the first worksheet of an Excel file (.xlsx).
 * @param {Buffer} buf
 * @returns {TableRows}
 * @throws {Error} if the file contains no table
 */
export function parseXlsx(buf) {
  /** The parts that are read. @param {string} n */
  const wanted = (n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n) || n === 'xl/styles.xml';
  if (zipUnpackedSize(buf, wanted) > MAX_SHEET_BYTES) throw new Error(TOO_LARGE);
  const entries = readZipEntries(buf, wanted);
  const sheetName = firstSheetName(entries);
  if (!sheetName) throw new Error('Keine Tabelle in der Excel-Datei gefunden');
  const shared = [...String(entries['xl/sharedStrings.xml'] || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => xmlText(m[1]));
  const book = { shared, times: timeStyles(String(entries['xl/styles.xml'] || '')) };
  return withoutEmptyRows(sheetRows(String(entries[sheetName]), book));
}

// ---------- Interpreting values ----------
/**
 * Number from text ("1.000,50 €", "3 kg", "250g"), otherwise null. After removing the unit, the rule for amounts applies
 * (lib/util/util.js parseAmount): "1.000" = one thousand, "0.400" = 0.4 (previously 400 here – concept 01.12., F3).
 * @param {unknown} v
 * @returns {number|null}
 */
const parseNumber = (v) => {
  const s = String(v ?? '').trim().replace(/[€\s]|eur|kg|stk\.?|[ghwx]$/gi, '');
  if (!s) return null;
  const n = parseAmount(s);
  return Number.isFinite(n) ? n : null;
};
/**
 * Weight in grams. guessKg: for the spool weight, "1" or "3" certainly means kg; elsewhere only if "kg" is present.
 * @param {unknown} v
 * @param {boolean} [guessKg]
 * @returns {number|null}
 */
const grams = (v, guessKg = false) => {
  const s = String(v ?? '').trim();
  const n = parseNumber(s);
  if (n === null) return null;
  if (/kg/i.test(s) || (guessKg && n > 0 && n <= MAX_KG_GUESS && !/g/i.test(s))) return Math.round(n * GRAMS_PER_KG); // "1 kg", "3"
  return Math.round(n);
};
/** Date of a cell (readDate) if it is a real one in a sensible year, otherwise null. @param {unknown} v @returns {string|null} */
const parseDate = (v) => { const d = readDate(v); return d && isPlausibleDate(d) ? d : null; };
/** Date as YYYY-MM-DD from ISO, a German date (D.M.YY/YYYY) or an Excel serial number, otherwise null. @param {unknown} v @returns {string|null} */
const readDate = (v) => {
  const s = String(v ?? '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/.exec(s);
  if (m) return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  if (/^\d{5}([.,]\d+)?$/.test(s)) { // Excel date (days since EXCEL_EPOCH_UTC)
    // the whole part is the day, the fraction the time of day (rounding made an afternoon the next day)
    const d = new Date(EXCEL_EPOCH_UTC + Math.floor(Number(s.replace(',', '.')) + EXCEL_SLACK) * MS_PER_DAY);
    return d.toISOString().slice(0, 10);
  }
  return null;
};
/** Date of a cell: empty or a lone dash gives the fallback, unreadable the empty value (never today). @param {unknown} v @param {string} fallback @param {string|null} empty */
const cellDate = (v, fallback, empty) => (/^[-–—]?$/.test(String(v ?? '').trim()) ? fallback : parseDate(v) ?? empty);
/** Date columns per import kind @type {Record<string, string[]>} */
const DATE_CELLS = { spools: ['purchase_date', 'opened_at', 'emptied_at', 'dried_at'], costs: ['warranty_until'], printers: ['purchase_date'] };
/** Is the cell a real day after today (today in the app's time zone)? @param {unknown} v @param {() => string} today @returns {boolean} */
const isAhead = (v, today) => { const d = readDate(v); return !!d && isRealDate(d) && d > today(); };
/** Date columns of something that has happened; a warranty runs into the future. */
const PAST_CELLS = new Set(['purchase_date', 'opened_at', 'emptied_at', 'dried_at']);
/** The cells as the records read them: a day still to come in a past column counts as unreadable. @param {CellGetter} cell @param {() => string} today */
const withoutAhead = (cell, today) => (/** @type {string} */ c) => (PAST_CELLS.has(c) && isAhead(cell(c), today) ? '?' : cell(c));
/**
 * The filled date cells of a line that are no date or still to come, for the preview.
 * @param {string} kind key in KINDS
 * @param {(column: string) => unknown} cell
 * @param {number} line line number in the file
 * @param {() => string} today
 * @returns {Array<{ line: number, label: string, value: string, ahead?: boolean }>}
 */
const unreadableDates = (kind, cell, line, today) => (DATE_CELLS[kind] || []).flatMap((/** @type {string} */ c) => {
  const ahead = PAST_CELLS.has(c) && isAhead(cell(c), today);
  if (!ahead && cellDate(cell(c), '', null) !== null) return [];
  return [{ line, label: /** @type {any} */ (KINDS)[kind].labels[c], value: cutText(String(cell(c)).trim(), CELL_SHOW), ...(ahead && { ahead }) }];
});
/** Kinds whose date the database requires: a row with an unreadable one is left out, else it would miss in every year without a word */
const DATE_REQUIRED = ['costs', 'prints'];
/** Why a row with this date is left out, null if the date is fine or empty. @param {unknown} v @param {() => string} today @returns {string|null} */
function badDate(v, today) {
  const ahead = isAhead(v, today);
  if (!ahead && cellDate(v, '', null) !== null) return null;
  const value = cutText(String(v).trim(), CELL_SHOW);
  const why = ahead ? `Datum ${value} liegt in der Zukunft` : /^\d/.test(value) ? `Datum ${value} gibt es nicht` : `„${value}“ ist kein Datum`;
  return `${why}. Berichtige es in der Datei und lies sie noch einmal ein.`;
}
/** Date of a row, today without one; date_given keeps the duplicate check apart. @param {unknown} v @param {() => string} today */
const dateOrToday = (v, today) => ({ date: parseDate(v) || today(), date_given: !!parseDate(v) });
/** Temperature in °C (only 0 to 400, otherwise null). @param {unknown} v @returns {string|null} */
const temperature = (v) => { const n = parseNumber(v); return n !== null && n > 0 && n <= MAX_TEMP_C ? String(Math.round(n)) : null; };
/** Colour code #rrggbb (the alpha part is discarded), otherwise null. @param {unknown} v @returns {string|null} */
const colorHex = (v) => { const m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(String(v ?? '').trim()); return m ? `#${m[1].toLowerCase()}` : null; };

// ---------- Further import kinds: costs, printers, prints (history) ----------
// Per kind: columns (← headers), label, required columns. Templates: public/templates/import-<kind>.csv
export const KINDS = {
  spools: { label: 'Rollen', cols: COLS, labels: COL_LABELS, required: ['manufacturer', 'material'] },
  costs: {
    label: 'Ausgaben', required: ['description'],
    cols: {
      date: ['datum', 'date', 'kaufdatum', 'rechnungsdatum'], category: ['kategorie', 'category', 'art', 'typ'],
      description: ['beschreibung', 'artikel', 'bezeichnung', 'description', 'name', 'posten', 'produkt'],
      price: ['betrag', 'betrag€', 'betrageur', 'preis', 'preis€', 'price', 'amount', 'kosten', 'summe'], qty: ['anzahl', 'menge', 'stück', 'stueck', 'qty'],
      shop: ['shop', 'händler', 'haendler', 'store', 'lieferant'], order_no: ['bestellnummer', 'bestellnr', 'ordernumber', 'order', 'rechnungsnummer'],
      warranty_until: ['garantiebis', 'garantie', 'warranty'], printer: ['drucker', 'printer', 'gehörtzudrucker'], notes: ['notiz', 'notizen', 'bemerkung', 'notes'],
      vat_mode: ['mwstart'], vat_pct: ['mwst', 'mwstsatz'], price_net: ['netto', 'netto€'],
    },
    labels: {
      date: 'Datum', category: 'Kategorie', description: 'Beschreibung', price: 'Betrag €', qty: 'Anzahl', shop: 'Shop', order_no: 'Bestellnummer',
      warranty_until: 'Garantie bis', printer: 'Drucker', notes: 'Notiz', vat_mode: 'MwSt.-Art', vat_pct: 'MwSt. %', price_net: 'Netto €',
    },
  },
  printers: {
    label: 'Drucker', required: ['name'],
    cols: {
      name: ['name', 'drucker', 'bezeichnung', 'printer'], model: ['modell', 'model', 'typ', 'type'], price: ['preis', 'preis€', 'anschaffung', 'kaufpreis', 'price'],
      purchase_date: ['kaufdatum', 'gekauft', 'datum', 'purchasedate'], lifetime_hours: ['lebensdauer', 'lebensdauerh', 'lebensdauerstunden', 'lifetime'],
      power_w: ['watt', 'leistung', 'leistungw', 'strom', 'power'], notes: ['notiz', 'notizen', 'bemerkung', 'notes'],
    },
    labels: { name: 'Name', model: 'Modell', price: 'Preis €', purchase_date: 'Kaufdatum', lifetime_hours: 'Lebensdauer h', power_w: 'Watt', notes: 'Notiz' },
  },
  prints: {
    label: 'Drucke (Historie)', required: ['name'],
    cols: {
      date: ['datum', 'date', 'gedrucktam'], name: ['name', 'modell', 'datei', 'druck', 'bezeichnung', 'model', 'file'],
      duration: ['dauer', 'dauerh', 'druckzeit', 'zeit', 'duration', 'stunden'],
      // found by their labels (the headings of the export); before grams, whose "verbrauch" begins like the consumables
      cost_depreciation: ['abschreibung€'], cost_consumables: [], cost_power: [], cost_parts: [], cost_markup: [], cost_total: [], plate: [],
      grams: ['gramm', 'gewicht', 'filament g', 'filamentg', 'verbrauch', 'grams', 'g'],
      success: ['gelungen', 'erfolg', 'ok', 'status', 'success'], printer: ['drucker', 'printer'], project: ['projekt', 'project', 'auftrag', 'kunde'],
      // check costs before filament: a material-price header must not be detected as a filament column
      cost_material: ['material€', 'materialkosten', 'filamentkosten', 'kosten', 'kosten€'], filament: ['filament', 'material', 'rolle', 'filamente'],
      notes: ['notiz', 'notizen', 'bemerkung', 'notes'], mark: [],
    },
    marks: { test: 'Testdruck', aborted: 'Absichtlich abgebrochen' },
    labels: {
      date: 'Datum', name: 'Name', duration: 'Dauer h', grams: 'Gramm', success: 'Gelungen', mark: 'Markierung', printer: 'Drucker', project: 'Projekt', plate: 'Platte',
      filament: 'Filament', cost_material: 'Material €', cost_depreciation: 'Anteil Druckerpreis €', cost_consumables: 'Verbrauchsmaterial €', cost_power: 'Strom €',
      cost_parts: 'Kleinteile €', cost_markup: 'Aufschlag €', cost_total: 'Gesamt €', notes: 'Notiz',
    },
  },
};
/** Duration: "3,5" (hours), "3:30" (h:mm), "3 h 30 min", "210 min" → seconds. @param {unknown} v @returns {number} */
const durationSeconds = (v) => {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return 0;
  let m = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(s);
  if (m) return Number(m[1]) * SECONDS_PER_HOUR + Number(m[2]) * SECONDS_PER_MINUTE + Number(m[3] || 0);
  m = /^(?:(\d+(?:[.,]\d+)?)\s*h)?\s*(?:(\d+)\s*min)?$/.exec(s.replace(/stunden?|std/, 'h').replace(/minuten?/, 'min'));
  if (m && (m[1] || m[2])) return Math.round((parseNumber(m[1]) || 0) * SECONDS_PER_HOUR + Number(m[2] || 0) * SECONDS_PER_MINUTE);
  const n = parseNumber(s);
  return n === null ? 0 : Math.round(n * SECONDS_PER_HOUR);
};
/** Number columns per import kind: an unreadable or negative cell skips the line instead of being stored as 0 or a default */
const NUMBER_CELLS = { spools: ['weight_g', 'remaining_g', 'qty', 'price', 'list_price'], costs: ['qty', 'price'], printers: ['price', 'lifetime_hours', 'power_w'],
  prints: ['grams', 'cost_material', 'cost_depreciation', 'cost_consumables', 'cost_power', 'cost_parts', 'cost_markup', 'cost_total'] };
/** Amounts that may be negative: a credit note from a supplier, a discount on a print */
const NEGATIVE_OK = ['costs.price', 'prints.cost_markup', 'prints.cost_total'];
/** Characters of a cell repeated in the reason */
const CELL_SHOW = 20;
/**
 * Why a line cannot be taken over because of its numbers; empty cells and a lone dash stay empty.
 * @param {string} kind key in KINDS
 * @param {CellGetter} cell
 * @returns {string|null}
 */
function badNumber(kind, cell) {
  for (const column of NUMBER_CELLS[kind] || []) {
    const s = String(cell(column) ?? '').trim();
    if (!s || /^[-–—]$/.test(s)) continue;
    const n = parseNumber(s);
    if (n === null) return `${KINDS[kind].labels[column]}: „${cutText(s, CELL_SHOW)}“ ist keine Zahl`;
    if (n < 0 && !NEGATIVE_OK.includes(`${kind}.${column}`)) return `${KINDS[kind].labels[column]}: nicht negativ`;
  }
  return null;
}

/** Yes value? Empty counts as yes (print succeeded if nothing is given). @param {unknown} v @returns {boolean} */
const isYes = (v) => { const s = String(v ?? '').trim().toLowerCase(); return s === '' || /^(ja|j|yes|y|1|true|ok|gelungen|erfolg|x)$/.test(s); };

/**
 * Text of a cell as written. A content beginning with = + - @ or tab would run as a formula in Excel, so an export (ours and others) puts a '
 * in front; only that ' is taken off. The signs stay ("-20 °C"), our export guards them again.
 * @param {unknown} v
 * @returns {string}
 */
export const plainText = (v) => String(v ?? '').trim().replace(/^'(?=[=+\-@\t\r])/, '').trim();
/** Text shortened to n characters, without the guard ', empty → null. @param {unknown} v @param {number} n @returns {string|null} */
const limitText = (v, n) => cutText(plainText(v), n) || null;

/** @typedef {(column: string) => string|undefined} CellGetter cell of a row by the app column name */

/** Is a column of the file assigned to this app column? @param {Record<string, any>} map @param {string} c @returns {boolean} */
export const isMapped = (map, c) => map[c] !== undefined && map[c] !== null && map[c] !== '';

/**
 * Access to the cells of a row via the mapping app column → column number.
 * @param {string[]} row
 * @param {Record<string, number|string|null|undefined>} map
 * @returns {CellGetter}
 */
const cellGetter = (row, map) => (c) => (isMapped(map, c) ? row[Number(map[c])] : undefined);

/**
 * Cost entry from a row.
 * @param {CellGetter} cell
 * @param {number} line line number in the file
 * @param {() => string} today
 * @returns {object}
 */
function costRecord(cell, line, today) {
  const qty = Math.max(1, Math.min(MAX_QTY_COST, Math.round(parseNumber(cell('qty')) || 1)));
  const description = limitText(cell('description'), TEXT_MAX.notes);
  return {
    line, ...dateOrToday(cell('date'), today), category: categoryNow(limitText(cell('category'), TEXT_MAX.short) || 'Sonstiges'),
    description: qty > 1 ? `${description} ×${qty}` : description,
    price: round2(parseNumber(cell('price')) || 0), vat: vatCells(cell, round2(parseNumber(cell('price')) || 0)),
    shop: limitText(cell('shop'), TEXT_MAX.short), order_no: limitText(cell('order_no'), TEXT_MAX.short),
    warranty_until: parseDate(cell('warranty_until')), printer: limitText(cell('printer'), TEXT_MAX.short), notes: limitText(cell('notes'), TEXT_MAX.notes),
  };
}

/** What the VAT cells of a line say (lib/inventory/vat-price.js). @param {CellGetter} cell @param {number} price */
const vatCells = (cell, price) => vatFromCells({ mode: cell('vat_mode'), pct: cell('vat_pct'), net: cents(parseNumber(cell('price_net'))) }, price);

/** Printer from a row. @param {CellGetter} cell @param {number} line @returns {object} */
function printerRecord(cell, line) {
  return {
    line, name: limitText(cell('name'), TEXT_MAX.short), model: limitText(cell('model'), TEXT_MAX.short),
    price: round2(Math.max(0, parseNumber(cell('price')) || 0)), purchase_date: parseDate(cell('purchase_date')),
    lifetime_hours: Math.round(Math.max(0, parseNumber(cell('lifetime_hours')) || DEFAULT_LIFETIME_H)),
    power_w: Math.round(Math.max(0, parseNumber(cell('power_w')) || DEFAULT_POWER_W)), notes: limitText(cell('notes'), TEXT_MAX.notes),
  };
}

/** Explicitly failed (a negative or cancelled value)? */
const FAILED_RE = /^(nein|n|no|0|false|fehl|abgebrochen|misslungen)/i;

/** Whole cents, empty stays empty. @param {number|null} n @returns {number|null} */
const cents = (n) => (n === null ? null : round2(n));

/**
 * Cost columns of a print. A file without a total column (an older or foreign one) gets the sum of the parts.
 * @param {CellGetter} cell
 * @returns {Record<string, number|null>}
 */
function printCosts(cell) {
  const costs = Object.fromEntries(['cost_material', 'cost_depreciation', 'cost_consumables', 'cost_power', 'cost_markup']
    .map((c) => [c, round2(parseNumber(cell(c)) || 0)]));
  const parts = cents(parseNumber(cell('cost_parts')));
  const sum = Object.values(costs).reduce((a, b) => a + b, parts || 0);
  return { ...costs, cost_parts: parts, cost_total: cents(parseNumber(cell('cost_total'))) ?? round2(sum) };
}

/** Result of an imported print; our own export writes "noch nicht bewertet". @param {string} text @param {unknown} value @returns {object} */
function ratingOf(text, value) {
  if (/^noch nicht bewertet$/i.test(text)) return { success: true, open_outcome: true };
  return { success: isYes(value) && !FAILED_RE.test(text), open_outcome: false };
}

/** Mark of an imported print, read by the words the export writes. @param {unknown} value @returns {string|null} */
const markOf = (value) => Object.entries(KINDS.prints.marks).find(([, word]) => word.toLowerCase() === String(value ?? '').trim().toLowerCase())?.[0] ?? null;

/** Print (history) from a row. @param {CellGetter} cell @param {number} line @param {() => string} today @returns {object} */
function printRecord(cell, line, today) {
  return {
    line, ...dateOrToday(cell('date'), today), name: limitText(cell('name'), TEXT_MAX.short), duration_s: durationSeconds(cell('duration')),
    grams: Math.max(0, parseNumber(String(cell('grams') ?? '').replace(/g$/i, '')) || 0),
    ...ratingOf(String(cell('success') ?? '').trim(), cell('success')), mark: markOf(cell('mark')),
    printer: limitText(cell('printer'), TEXT_MAX.short), project: limitText(cell('project'), TEXT_MAX.short), plate: limitText(cell('plate'), TEXT_MAX.short),
    filament: plainText(cell('filament')) || null, ...printCosts(cell), notes: limitText(cell('notes'), TEXT_MAX.notes),
  };
}

/** Record builder per import kind (spools go through toSpools) */
const RECORD_BUILDERS = { costs: costRecord, printers: printerRecord, prints: printRecord };

/**
 * Convert rows of one kind into records (for costs, printers, prints).
 * @param {string} kind key in KINDS
 * @param {TableRows} rows rows without header
 * @param {Record<string, number|string|null>} map app column → column number
 * @param {{ today: () => string }} helpers
 * @returns {{ items: object[], skipped: Array<{ line: number, why: string }>, bad_dates: object[] }}
 */
export function toRecords(kind, rows, map, { today }) {
  const out = /** @type {object[]} */ ([]), skipped = /** @type {Array<{ line: number, why: string, always?: boolean }>} */ ([]), badDates = /** @type {object[]} */ ([]);
  const kindDef = KINDS[kind];
  const build = RECORD_BUILDERS[kind];
  rows.forEach((r, idx) => {
    const cell = cellGetter(r, map);
    const missing = kindDef.required.find((c) => !String(cell(c) ?? '').trim());
    if (missing) { skipped.push({ line: idx + FIRST_DATA_LINE, why: `${kindDef.labels[missing]} fehlt` }); return; }
    const bad = badNumber(kind, cell);
    if (bad) { skipped.push({ line: idx + FIRST_DATA_LINE, why: bad }); return; }
    const noDate = DATE_REQUIRED.includes(kind) ? badDate(cell('date'), today) : null;
    if (noDate) { skipped.push({ line: idx + FIRST_DATA_LINE, why: noDate, always: true }); return; }
    if (!build) return;
    badDates.push(...unreadableDates(kind, cell, idx + FIRST_DATA_LINE, today));
    out.push(build(withoutAhead(cell, today), idx + FIRST_DATA_LINE, today));
  });
  return { items: out, skipped, bad_dates: badDates };
}

/**
 * Is this heading one of the names of a column (also as a beginning), or exactly its label?
 * @param {string} k heading for comparison
 * @param {string[]} names
 * @param {string} label
 * @returns {boolean}
 */
const isNameOf = (k, names, label) => k === label || names.some((n) => k === n || (n.length > SHORT_NAME_CHARS && k.startsWith(n)));
/** Heading of a database column in seconds or with a record number ("duration_s", "project_id") */
const RAW_HEADING_RE = /_(s|id)$/;
/**
 * Headers → app columns. Besides the listed names, the label of a column counts (the export writes these headings).
 * @param {string[]} header header row
 * @param {string} [kind] key in KINDS
 * @returns {Record<string, number>} app column → column number
 */
export function guessMapping(header, kind = 'spools') {
  /** @type {Record<string, number>} */
  const map = {};
  const { cols, labels } = /** @type {any} */ (KINDS[kind] || KINDS.spools);
  const columns = Object.entries(cols).map(([col, names]) => /** @type {[string, string[], string]} */ ([col, names, key(labels[col])]));
  header.forEach((h, i) => {
    if (RAW_HEADING_RE.test(String(h).trim())) return; // database columns: seconds are no hours, a number is no name
    const k = key(h);
    const found = columns.find(([col, names, label]) => map[col] === undefined && isNameOf(k, names, label));
    if (found) map[found[0]] = i;
  });
  return map;
}

/** Is the file the own stock export? It carries all three date columns of a roll and no count (the template has one). @param {Record<string, any>} map
 * @returns {boolean} */
const isStockExport = (map) => ['opened_at', 'emptied_at', 'dried_at'].every((c) => isMapped(map, c)) && !isMapped(map, 'qty');

/** Words of the own export for a used-up roll */
const USED_UP_RE = /^(verbraucht|empty)$/;

/**
 * Why a spool row is left out, or null. The own stock export keeps used-up rolls.
 * @param {CellGetter} cell
 * @param {string} statusText
 * @param {boolean} own
 * @returns {string|null}
 */
function spoolSkipped(cell, statusText, own) {
  if (!plainText(cell('manufacturer')) || !plainText(cell('material'))) return 'Hersteller oder Material fehlt';
  if (/^(leer|verbraucht|empty|true|ja|archiviert)$/.test(statusText) && !(own && USED_UP_RE.test(statusText))) return 'leer/verbraucht';
  if (!own && grams(cell('remaining_g')) === 0) return 'Rest 0 g: verbraucht';
  return badNumber('spools', cell);
}

/**
 * Weights and status of a roll. The own export is taken as it is; other files get grams from "1 kg" and the status from the remainder.
 * @param {CellGetter} cell
 * @param {string} statusText
 * @param {boolean} own the own stock export
 * @returns {{ weight_g: number, remaining_g: number|null, status: string, rest_over?: true }} rest_over: the file says more than a full spool
 */
function spoolLevel(cell, statusText, own) {
  const weight = grams(cell('weight_g'), !own) || DEFAULT_SPOOL_G;
  let remaining = own ? parseNumber(cell('remaining_g')) : grams(cell('remaining_g'));
  const over = remaining !== null && remaining > weight;
  if (remaining !== null) remaining = round2(Math.max(0, Math.min(weight, remaining))); // the own export keeps what a print left over
  const opened = /^angebrochen|^opened|^offen/.test(statusText) || (!own && remaining !== null && countsAsOpened(remaining, weight));
  const status = USED_UP_RE.test(statusText) ? 'empty' : opened ? 'opened' : 'new';
  return { weight_g: weight, remaining_g: status === 'new' && !own ? null : remaining, status, ...(over ? { rest_over: true } : {}) };
}

/**
 * Color code of a roll. The own export keeps a transparent one (#rrggbbaa).
 * @param {unknown} v
 * @param {boolean} own
 * @returns {string|null}
 */
const spoolHex = (v, own) => {
  const m = own ? /^#?([0-9a-f]{6})([0-9a-f]{2})$/i.exec(String(v ?? '').trim()) : null;
  return m && m[2].toLowerCase() !== 'ff' ? `#${m[1]}${m[2]}`.toLowerCase() : colorHex(v);
};

/** The first color code and up to two further ones as lists from one cell ("#aaaaaa, #bbbbbb"). @param {unknown} v @returns {string[]} */
const colorCells = (v) => String(v ?? '').split(/[,;/ ]+/).filter(Boolean);
/**
 * Further color codes of a roll; unreadable ones are left out.
 * @param {unknown} v
 * @param {boolean} own
 * @returns {string|null}
 */
const moreHex = (v, own) => colorCells(v).map((c) => spoolHex(c, own)).filter(Boolean).slice(0, MORE_COLORS_MAX).join(',') || null;

/** A tick in a file: "ja" = 1. @param {unknown} v @returns {0|1} */
const yes = (v) => (/^ja$/i.test(String(v ?? '').trim()) ? 1 : 0);
/** Number of a compartment, null if the cell names none. @param {unknown} v @returns {number|null} */
const binCell = (v) => (/^[1-9]\d{0,2}$/.test(String(v ?? '').trim()) ? Number(v) : null);

/**
 * A spool from a row. "Opened", "used up" and "dried" come only from their own columns, never from the purchase date.
 * @param {CellGetter} cell
 * @param {{ today: () => string, own: boolean, statusText: string }} how
 * @returns {Record<string, any>}
 */
function spoolFromRow(cell, { today, own, statusText }) {
  return {
    manufacturer: cutText(plainText(cell('manufacturer')), TEXT_MAX.short), material: cutText(plainText(cell('material')), TEXT_MAX.short),
    color: limitText(cell('color'), TEXT_MAX.short), color_hex: spoolHex(cell('color_hex'), own), more_colors: moreHex(cell('more_colors'), own),
    ...spoolLevel(cell, statusText, own),
    price: round2(Math.max(0, parseNumber(cell('price')) || 0)), vat: vatCells(cell, round2(parseNumber(cell('price')) || 0)),
    list_price: cents(parseNumber(cell('list_price'))),
    purchase_date: cellDate(cell('purchase_date'), own ? null : today(), null), date_given: !!parseDate(cell('purchase_date')),
    opened_at: parseDate(cell('opened_at')), emptied_at: parseDate(cell('emptied_at')), dried_at: parseDate(cell('dried_at')),
    shop: limitText(cell('shop'), TEXT_MAX.short), location: limitText(cell('location'), TEXT_MAX.short), notes: limitText(cell('notes'), TEXT_MAX.notes),
    ...sortTemps(temperature(cell('nozzle_temp')), temperature(cell('bed_temp'))), own_kind: limitText(cell('own_kind'), TEXT_MAX.short),
    is_sample: yes(cell('is_sample')), refill: yes(cell('refill')), bin: binCell(cell('bin')),
  };
}

/**
 * Convert rows into spools (a row with quantity 3 = three spools).
 * @param {TableRows} rows rows without header
 * @param {Record<string, number|string|null>} map app column → column number
 * @param {{ today: () => string }} helpers
 * @returns {{ spools: object[], skipped: Array<{ line: number, why: string }>, bad_dates: object[] }}
 */
export function toSpools(rows, map, { today }) {
  const out = /** @type {object[]} */ ([]), skipped = /** @type {Array<{ line: number, why: string }>} */ ([]), badDates = /** @type {object[]} */ ([]);
  const own = isStockExport(map);
  rows.forEach((r, idx) => {
    const cell = cellGetter(r, map);
    const line = idx + FIRST_DATA_LINE;
    const statusText = String(cell('status') ?? '').trim().toLowerCase();
    const why = spoolSkipped(cell, statusText, own);
    if (why) { skipped.push({ line, why }); return; }
    badDates.push(...unreadableDates('spools', cell, line, today));
    const spool = spoolFromRow(withoutAhead(cell, today), { today, own, statusText });
    const qty = Math.max(1, Math.min(MAX_QTY_SPOOLS, Math.round(parseNumber(cell('qty')) || 1)));
    for (let i = 0; i < qty; i++) out.push({ ...spool, line });
  });
  return { spools: out, skipped, bad_dates: badDates };
}

/** Headers of the converted tables (Spoolman, Bambuddy): the columns of the spool import kind */
const STANDARD_HEADER = ['Hersteller', 'Material', 'Farbe', 'Farbcode', 'Rollengewicht', 'Restgewicht', 'Preis', 'Kaufdatum', 'Lagerort', 'Status', 'Notiz',
  'Düse °C', 'Bett °C', 'Weitere Farben'];

/**
 * Colors of a Spoolman filament. A filament with several colors has "multi_color_hexes" (comma-separated) instead of "color_hex".
 * @param {Record<string, any>} filament
 * @returns {{ first: string, more: string }}
 */
function spoolmanColors(filament) {
  const multi = colorCells(filament.multi_color_hexes);
  const [first = '', ...more] = multi.length ? multi : [filament.color_hex || ''];
  return { first, more: more.slice(0, MORE_COLORS_MAX).join(',') };
}

/** Spoolman keeps moments in UTC (its export without naming the zone): the day it was here. @param {unknown} value @returns {string} */
function spoolmanDay(value) {
  const text = String(value || '').trim(), written = text.slice(0, 10);
  if (!/^\d{4}-\d\d-\d\d[T ]\d/.test(text)) return written;
  const moment = /(Z|[+-]\d\d:?\d\d)$/i.test(text) ? text : `${text.replace(' ', 'T')}Z`;
  return Number.isNaN(Date.parse(moment)) ? written : localDay(moment);
}

/**
 * Spoolman spools (API /api/v1/spool) as rows like from a table.
 * @param {object[]} list response of /api/v1/spool
 * @returns {TableRows} header and rows
 */
export function spoolmanRows(list) {
  const header = [...STANDARD_HEADER];
  const rows = list.filter((s) => !s.archived).map((s) => {
    const filament = s.filament || {};
    const full = s.initial_weight ?? filament.weight ?? DEFAULT_SPOOL_G;
    // The Spoolman name often contains the material ("PLA Matte Blue") → only the rest is the colour
    const name = String(filament.name || '').trim(), material = String(filament.material || '').trim();
    const color = material && name.toLowerCase().startsWith(material.toLowerCase()) ? name.slice(material.length).trim() || name : name;
    const notes = [s.comment, s.lot_nr ? `Charge ${s.lot_nr}` : ''].filter(Boolean).join(' · ');
    const hex = spoolmanColors(filament);
    // vendor is optional in Spoolman; without one the whole spool would be skipped
    return [(filament.vendor && filament.vendor.name) || 'Unbekannt', filament.material || '', color, hex.first, full, s.remaining_weight ?? '',
      s.price ?? filament.price ?? '', spoolmanDay(s.registered), s.location || '', s.used_weight > 0 ? 'angebrochen' : 'neu', notes,
      filament.settings_extruder_temp || '', filament.settings_bed_temp || '', hex.more].map((x) => (typeof x === 'number' ? germanDecimal(x) : x));
  });
  return [header, ...rows];
}

// ---------- Bambuddy and JSON ----------
/** Header of a program's own export (Spoolman, Bambuddy): "filament.name", "remaining_weight" … nobody types these into a sheet */
const MACHINE_HEADER_RE = /^filament\.|_weight$/i;
/**
 * A program writes 812.345 with a decimal point, which would read as a thousands dot. In such an export every plain number gets a comma.
 * @param {TableRows} table header and rows
 * @returns {TableRows}
 */
const machineNumbers = (table) => (table.length && table[0].some((h) => MACHINE_HEADER_RE.test(h.trim()))
  ? [table[0], ...table.slice(1).map((r) => r.map((cell) => germanDecimal(cell)))] : table);

/** Columns of the Bambuddy export (spool table as CSV): this is how Layerholm recognises the file */
const BAMBUDDY_MARKERS = ['material', 'labelweight'];

/**
 * Is this an export from Bambuddy? (columns material and label_weight, plus brand, color_name or weight_used)
 * @param {string[]} header
 * @returns {boolean}
 */
export function isBambuddyHeader(header) {
  const keys = header.map(key);
  return BAMBUDDY_MARKERS.every((k) => keys.includes(k)) && ['brand', 'colorname', 'weightused', 'costperkg'].some((k) => keys.includes(k));
}

/**
 * Bambuddy export (spools as CSV) as rows like from a table. Subtype is added to the material, remaining = weight minus used,
 * price = price per kg times spool weight.
 * @param {TableRows} table header and rows
 * @returns {TableRows}
 */
export function bambuddyRows(table) {
  const [header, ...rows] = table;
  const at = Object.fromEntries(header.map((h, i) => [key(h), i]));
  /** Cell of a row by column name (numbers with a comma, see machineNumbers). @param {string[]} r @param {string} name @returns {string} */
  const get = (r, name) => (at[name] === undefined ? '' : germanDecimal(r[at[name]] ?? ''));
  const out = rows.map((r) => {
    const full = grams(get(r, 'labelweight'), true) || DEFAULT_SPOOL_G;
    const used = Math.max(0, Math.min(full, parseNumber(get(r, 'weightused')) || 0));
    const perKg = parseNumber(get(r, 'costperkg'));
    const material = [plainText(get(r, 'material')), plainText(get(r, 'subtype'))].filter(Boolean).join(' ');
    return [plainText(get(r, 'brand')) || 'Unbekannt', material, get(r, 'colorname'), get(r, 'rgba'), full, used > 0 ? full - used : '',
      perKg === null ? '' : Math.round(perKg * full / GRAMS_PER_KG * CENTS) / CENTS, '', get(r, 'storagelocation'), used > 0 ? 'angebrochen' : 'neu', get(r, 'note'),
      '', '', ''].map((x) => germanDecimal(x));
  });
  return [[...STANDARD_HEADER], ...rows.length ? out : []];
}

// ---------- The export file of Spoolman ----------
// Its columns (CSV) and keys (JSON) are flat and sorted by name ("filament.price" stands before "price"), numbers are written with a point,
// and it has no remaining weight, only the used one (source of Spoolman: spoolman/export.py, the database models).
/** Keys of the flat export that hold numbers */
const SPOOLMAN_NUMBERS = ['price', 'filament.price', 'initial_weight', 'filament.weight', 'used_weight', 'remaining_weight', 'filament.settings_extruder_temp',
  'filament.settings_bed_temp'];
/** Is it the flat form of the export? @param {string[]} keys @returns {boolean} */
const isSpoolmanFlat = (keys) => keys.some((k) => k.startsWith('filament.'));

/** Names that every object of JavaScript answers to: a column called like this would write into all of them. */
const BUILT_IN = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * One flat record as the nested spool of the Spoolman API; empty values stay away so that the spool falls back to its filament.
 * @param {Record<string, any>} flat
 * @returns {Record<string, any>}
 */
function spoolmanNested(flat) {
  const out = /** @type {Record<string, any>} */ ({});
  for (const [name, value] of Object.entries(flat)) {
    if (value === '' || value === null || value === undefined) continue;
    const path = name.split('.');
    if (path.some((part) => BUILT_IN.has(part))) continue;
    const last = path.pop();
    let at = out;
    for (const part of path) at = Object.hasOwn(at, part) && typeof at[part] === 'object' ? at[part] : (at[part] = {});
    at[/** @type {string} */ (last)] = SPOOLMAN_NUMBERS.includes(name) && Number.isFinite(Number(value)) ? Number(value) : value;
  }
  return out;
}

/** Remaining grams of an exported spool: the file only says how much is used. @param {Record<string, any>} s nested spool @returns {number|undefined} */
function spoolmanRemaining(s) {
  if (s.remaining_weight !== undefined || !(s.used_weight > 0)) return s.remaining_weight;
  const full = s.initial_weight ?? s.filament?.weight ?? DEFAULT_SPOOL_G;
  return Math.max(0, Math.round((full - s.used_weight) * GRAMS_PER_KG) / GRAMS_PER_KG);
}

/** Is an exported spool archived? CSV writes "True" and "False". @param {unknown} v @returns {boolean} */
const isArchived = (v) => /^(true|1)$/i.test(String(v ?? ''));

/**
 * The flat export as rows like from a table; an archived spool stays visible as a skipped row.
 * @param {Record<string, any>[]} flat
 * @returns {TableRows}
 */
function spoolmanFileRows(flat) {
  const spools = flat.map(spoolmanNested);
  const rows = spoolmanRows(spools.map((s) => ({ ...s, filament: s.filament || {}, remaining_weight: spoolmanRemaining(s), archived: false })));
  const status = STANDARD_HEADER.indexOf('Status');
  spools.forEach((s, i) => { if (isArchived(s.archived)) rows[i + 1][status] = 'true'; });
  return rows;
}

/** A CSV table of Spoolman as records by column name. @param {TableRows} table @returns {Record<string, any>[]} */
const tableRecords = ([header, ...rows]) => rows.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), plainCell(r[i])])));
/** A cell without the quote that Spoolman puts before a formula start. @param {unknown} v @returns {string} */
const plainCell = (v) => String(v ?? '').replace(/^'(?=[=+\-@\t\r])/, '');

/**
 * Read a JSON file: the spool list from Spoolman (export or /api/v1/spool), as a list or in { spools: [...] } or { items: [...] }.
 * @param {string} text
 * @returns {TableRows}
 * @throws {Error} if the file is not a spool list
 */
function parseJsonSpools(text) {
  let data;
  try { data = JSON.parse(text.replace(/^﻿/, '')); } catch { throw new Error('Die JSON-Datei ist nicht lesbar'); }
  const list = Array.isArray(data) ? data : data && (data.spools || data.items);
  if (!Array.isArray(list) || !list.every((x) => x && typeof x === 'object')) throw new Error('Keine Rollenliste gefunden. Erwartet wird der Spoolman-Export (JSON)');
  if (list.some((x) => isSpoolmanFlat(Object.keys(x)))) return spoolmanFileRows(list);
  if (list.length && !list.some((x) => x.filament)) throw new Error('Das ist keine Rollenliste aus Spoolman (Rollen mit „filament“ fehlen)');
  return spoolmanRows(list);
}

/** Byte order marks of UTF-16 */
const UTF16_LE = Buffer.from('fffe', 'hex'), UTF16_BE = Buffer.from('feff', 'hex');
/**
 * Text of an uploaded file: UTF-16 by its mark, else strict UTF-8, else Windows-1252 (Excel "CSV" without "UTF-8"). Marks are dropped.
 * @param {Buffer} buf
 * @returns {string}
 */
export function decodeText(buf) {
  const mark = buf.subarray(0, 2);
  const encoding = mark.equals(UTF16_LE) ? 'utf-16le' : mark.equals(UTF16_BE) ? 'utf-16be' : isUtf8(buf) ? 'utf-8' : 'windows-1252';
  return new TextDecoder(encoding).decode(buf);
}

/**
 * Read an uploaded table: Excel (.xlsx, also detected by the ZIP signature) or CSV.
 * @param {Buffer} buf
 * @param {string} fileName
 * @returns {TableRows}
 * @throws {Error} for an old Excel file (.xls) or Excel without a table
 */
export function readTable(buf, fileName) {
  if (/\.xlsx$/i.test(fileName) || (buf[0] === 0x50 && buf[1] === 0x4b)) return parseXlsx(buf); // "PK" = ZIP archive signature
  if (/\.xls$/i.test(fileName)) throw new Error('Alte Excel-Datei (.xls). Speichere sie in Excel als .xlsx oder „CSV UTF-8“');
  const text = decodeText(buf);
  if (/^﻿?\s*[[{]/.test(text.slice(0, JSON_SNIFF_CHARS))) return parseJsonSpools(text);
  const table = parseCsv(text);
  if (table.length && isBambuddyHeader(table[0])) return bambuddyRows(table);
  return table.length && isSpoolmanFlat(table[0]) ? spoolmanFileRows(tableRecords(table)) : machineNumbers(table);
}
