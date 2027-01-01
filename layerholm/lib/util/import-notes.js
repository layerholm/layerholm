// What an import does not take over: named in the preview (lib/util/import-export.js), so that nothing disappears without a word.
import { isMapped, plainText } from './importer.js';
import { TEXT_SHORT_MAX, TEXT_LONG_MAX } from '../http/text-limits.js';
import { counted, formatEuro, round2 } from './util.js';

/** column names listed in one note, the rest is counted */
const COLUMNS_SHOWN = 8;
/** text columns per import kind: app column → longest text the app takes */
const TEXT_COLUMNS = {
  spools: ['manufacturer', 'material', 'color', 'shop', 'location', 'notes'],
  costs: ['category', 'description', 'shop', 'order_no', 'printer', 'notes'],
  printers: ['name', 'model', 'notes'],
  prints: ['name', 'printer', 'project', 'plate', 'notes'],
};
/** A cost line the app made from the rolls or hotends of the stock */
const FROM_STOCK_RE = /: \d+ (Rollen?|Hotends?)$/;
/** The line for rolls among them; the stock export carries their price, so the cost import leaves them out */
const SPOOL_LINE_RE = /: \d+ Rollen?$/;

/** Is this cost row the line the app made from rolls of the stock? @param {Record<string, any>} x @returns {boolean} */
export const isSpoolLine = (x) => x.category === 'Filament' && SPOOL_LINE_RE.test(x.description || '');

/** "2 Zeilen über 40,00 €". @param {Record<string, any>[]} lines cost rows @returns {string} */
const linesText = (lines) => `${counted(lines.length, 'Zeile', 'Zeilen')} über ${formatEuro(round2(lines.reduce((sum, x) => sum + x.price, 0)))}`;

/** Note on the roll lines that are not created. @param {Record<string, any>[]} lines @returns {string} */
function leftOutNote(lines) {
  if (!lines.length) return '';
  const what = lines.length === 1 ? 'steht für Rollen aus dem Lager und wird' : 'stehen für Rollen aus dem Lager und werden';
  return `${linesText(lines)} ${what} nicht angelegt. Den Preis bringt die Datei „Lager“ mit. Liest du sie nicht ein, nimm den Haken bei den Rollen-Zeilen weg.`;
}

/**
 * Note for the stock import: the costs already have lines for rolls (from an earlier cost import).
 * @param {Record<string, any>[]} items converted spools
 * @param {Record<string, any>[]} costs expense rows of the app
 * @returns {string}
 */
function paidNote(items, costs) {
  const lines = costs.filter(isSpoolLine);
  if (!lines.length || !items.some((x) => x.price > 0)) return '';
  return `Deine Ausgaben enthalten schon ${linesText(lines)} für Rollen. Gehören sie zu diesen Rollen, zählt ihr Preis doppelt. Lösche sie dann unter „Ausgaben“.`;
}

/** Note on rolls that arrive without their compartment. @param {Record<string, any>[]} items converted spools @returns {string} */
function binNote(items) {
  const lost = items.filter((x) => x.bin_lost).length;
  if (!lost) return '';
  return `${counted(lost, 'Rolle kommt', 'Rollen kommen')} ohne Fach: Das Fach ist belegt oder es gibt es an diesem Lagerort nicht.`;
}

/** Note on rolls with more left than they hold when full. @param {Record<string, any>[]} items converted spools @returns {string} */
function restNote(items) {
  const lines = [...new Set(items.filter((x) => x.rest_over).map((x) => x.line))];
  if (!lines.length) return '';
  const where = lines.slice(0, COLUMNS_SHOWN).join(', ') + (lines.length > COLUMNS_SHOWN ? ' und weitere' : '');
  return `${lines.length === 1 ? 'Zeile' : 'Zeilen'} ${where}: mehr Rest als das Rollengewicht. Die App kürzt den Rest auf das Rollengewicht. `
    + 'Ohne den Status „angebrochen“ gilt die Rolle als neu.';
}

/** Columns with content that no app column takes. @param {string[]} header @param {string[][]} rows @param {Record<string, any>} map @returns {string[]} */
function lostColumns(header, rows, map) {
  const used = new Set(Object.keys(map).filter((c) => isMapped(map, c)).map((c) => Number(map[c])));
  // the roll number of our own stock export is expected to be new after an import: nothing to report
  return header.map((h, i) => ({ name: String(h).trim(), i }))
    .filter(({ name, i }) => name && name !== 'Rollennummer' && !used.has(i) && rows.some((r) => String(r[i] ?? '').trim()))
    .map(({ name }) => `„${name}“`);
}

/** Note on the columns that are left out. @param {string[]} names @returns {string} */
function columnsNote(names) {
  if (!names.length) return '';
  const rest = names.length - COLUMNS_SHOWN;
  return `Diese Spalten liest die App nicht ein: ${names.slice(0, COLUMNS_SHOWN).join(', ')}${rest > 0 ? ` und ${rest} weitere` : ''}.`;
}

/**
 * Trimmed cells of the text columns with the longest text of each.
 * @param {string} kind
 * @param {string[][]} rows
 * @param {Record<string, any>} map
 * @returns {{ raw: string, max: number }[]}
 */
const textCells = (kind, rows, map) => (TEXT_COLUMNS[kind] || []).filter((c) => isMapped(map, c)).flatMap((column) => {
  const max = column === 'notes' || column === 'description' ? TEXT_LONG_MAX : TEXT_SHORT_MAX;
  return rows.map((row) => ({ raw: String(row[Number(map[column])] ?? '').trim(), max }));
});

/**
 * Text cells that do not arrive as written: cut off.
 * @param {string} kind
 * @param {string[][]} rows
 * @param {Record<string, any>} map
 * @returns {string[]}
 */
function textNotes(kind, rows, map) {
  const cells = textCells(kind, rows, map);
  const cut = cells.filter(({ raw, max }) => plainText(raw).length > max).length;
  return [cut ? `${counted(cut, 'Text ist', 'Texte sind')} zu lang und ${cut === 1 ? 'wird' : 'werden'} gekürzt.` : ''];
}

/** Notes on the cost lines: credit notes, and rows that also come with the stock. @param {Record<string, any>[]} items @returns {string[]} */
function costNotes(items) {
  const credits = items.filter((x) => x.price < 0).length, fromStock = items.filter((x) => FROM_STOCK_RE.test(x.description || ''));
  const stock = fromStock.length;
  return [credits ? `${counted(credits, 'Betrag ist negativ und zählt', 'Beträge sind negativ und zählen')} als Gutschrift.` : '',
    stock ? `${linesText(fromStock)} ${stock === 1 ? 'stammt aus einem Lager und wird als Ausgabe' : 'stammen aus einem Lager und werden als Ausgaben'} angelegt. `
      + 'Stehen diese Rollen oder Hotends schon in deinem Lager oder liest du sie noch ein, zählt ihr Preis doppelt.' : ''];
}

/**
 * Note on the print export of the app, which names no printer.
 * @param {Record<string, any>} map
 * @returns {string}
 */
const printerNote = (map) => (isMapped(map, 'cost_total') && !isMapped(map, 'printer') ? 'Die Datei nennt keinen Drucker. Die Drucke bekommen keinen.' : '');

/**
 * Note on printers the app does not have: their rows arrive without a printer.
 * @param {Record<string, any>[]} items converted rows
 * @param {(name: string) => number|null} idOf printer of this name
 * @returns {string}
 */
function unknownPrinterNote(items, idOf) {
  const names = [...new Set(items.map((x) => x.printer).filter(Boolean))].filter((name) => idOf(name) === null);
  if (!names.length) return '';
  const rest = names.length - COLUMNS_SHOWN, list = names.slice(0, COLUMNS_SHOWN).map((name) => `„${name}“`).join(', ');
  return `${names.length === 1 ? 'Diesen Drucker' : 'Diese Drucker'} gibt es in der App nicht: ${list}${rest > 0 ? ` und ${rest} weitere` : ''}. `
    + 'Die Zeilen kommen ohne Drucker an. Lege ihn vorher unter demselben Namen an, dann ordnet die App sie zu.';
}

/**
 * All notes of a preview.
 * @param {{ kind: string, header: string[], rows: string[][], map: Record<string, any>, items: Record<string, any>[], leftOut: Record<string, any>[],
 *   costs: () => Record<string, any>[], printerIdOf: (name: string) => number|null }} of leftOut: roll lines a cost import does not create;
 *   costs: the expense rows of the app; printerIdOf: printer of this name
 * @returns {string[]}
 */
export function importNotes({ kind, header, rows, map, items, leftOut, costs, printerIdOf }) {
  return [columnsNote(lostColumns(header, rows, map)), ...textNotes(kind, rows, map), ...(kind === 'costs' ? [leftOutNote(leftOut), ...costNotes(items)] : []),
    kind === 'spools' ? paidNote(items, costs()) : '', restNote(items), binNote(items), kind === 'prints' ? printerNote(map) : '',
    ['prints', 'costs'].includes(kind) ? unknownPrinterNote(items, printerIdOf) : ''].filter(Boolean);
}
