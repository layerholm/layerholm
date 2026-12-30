// Files the app writes itself that are no import files: the raw tables of "All as ZIP" and some lists. Read as a table they would give
// nonsense (seconds as hours, record numbers as names, income as costs), so the import refuses them and names the right way.

/** Where the three importable exports are */
const EXPORT_AT = 'unter Einstellungen › Datensicherung & Export bei „Export (Excel / CSV)“ den Knopf';
/** Raw table → button of the export that the import reads */
const BUTTON_FOR = { spools: 'Lager', expenses: 'Ausgaben', prints: 'Drucke', print_items: 'Drucke' };
/** Lists of the app, known by their headings: all of these must be there */
const LISTS = [
  { name: 'die Liste „Einnahmen & Ausgaben“', has: ['Art', 'Kategorie', 'darin USt €'], button: 'Ausgaben' },
  { name: 'das Rechnungsausgangsbuch', has: ['Nummer', 'Kundennr.', 'offen €', 'fällig'] },
  { name: 'die Kundenliste aus dem Belegarchiv', has: ['Kundennr.', 'Ansprechpartner', 'Käuferreferenz'] },
  { name: 'die Projektliste aus dem Belegarchiv', has: ['Projekt-Nr.', 'vereinbarter Preis €'] },
  { name: 'die Farbpalette', has: ['Hersteller', 'Sorte', 'Farbe', 'Hex'], button: 'Lager' },
];
/** A raw table has at least its record number and two more columns, unless all its columns are there */
const RAW_MIN_COLUMNS = 3;

/**
 * Do these headings come from this raw table? All are its columns, and they carry the marks of a database: a record number, seconds or links.
 * @param {string[]} names headings in lower case
 * @param {{ columns: string[], old: string[] }} table
 * @returns {boolean}
 */
function isRawHead(names, { columns, old }) {
  if (names.length < 2 || !names.every((n) => columns.includes(n) || old.includes(n))) return false;
  if (names.length === columns.length) return true;
  return (names.includes('id') && names.length >= RAW_MIN_COLUMNS) || names.some((n) => /_(s|id)$/.test(n));
}

/** Sentence for a raw table of the ZIP. @param {string} table @returns {string} */
function rawText(table) {
  const button = /** @type {Record<string, string>} */ (BUTTON_FOR)[table];
  const instead = button ? `Nimm ${EXPORT_AT} „${button}“` : 'Für diese Daten gibt es keinen Import. Zum Übertragen nimm die Datensicherung oder das Umzugspaket';
  return `Diese Datei stammt aus „Alles als ZIP“. Layerholm liest sie nicht ein. ${instead}`;
}

/**
 * Why a file of the app cannot be imported, or null for any other file.
 * @param {string[]} header header row
 * @param {{ table: string, columns: string[], old: string[] }[]} rawTables the tables of "All as ZIP"
 * @returns {string|null}
 */
export function foreignOwnFile(header, rawTables) {
  const headings = header.map((h) => String(h).trim()).filter(Boolean);
  const list = LISTS.find((l) => l.has.every((h) => headings.includes(h)));
  if (list) return `Das ist ${list.name}. Layerholm liest sie nicht ein.${list.button ? ` Nimm ${EXPORT_AT} „${list.button}“` : ''}`;
  const names = headings.map((h) => h.toLowerCase());
  // the table with the most of these columns first: several small tables share names
  const found = rawTables.filter((t) => isRawHead(names, t)).sort((a, b) => a.columns.length - b.columns.length)[0];
  return found ? rawText(found.table) : null;
}
