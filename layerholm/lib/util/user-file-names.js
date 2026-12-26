// Names of files and folders that people open and read themselves. The interface is German, so these names stay German.
// This is the only place that spells them; the program and the tests take them from here.

/** Folders in the receipt archive. */
export const RECEIPTS_FOLDER = 'Belege';
export const CUSTOMERS_FOLDER = 'Kundendaten';
/** The tables of the customer data snapshot. */
export const CUSTOMERS_FILE = 'kunden.csv';
export const ORDERS_FILE = 'auftraege.csv';
export const LEDGER_FILE = 'rechnungsausgangsbuch.csv';
/** Note that explains a folder or a download. */
export const README_FILE = 'LIESMICH.txt';
/** Download of the invoice ledger of one day. @param {string} day YYYY-MM-DD @returns {string} */
export const ledgerDownloadName = (day) => LEDGER_FILE.replace('.csv', `-${day}.csv`);
/** Download of the yearly list. @param {number|string} year @returns {string} */
export const yearListName = (year) => `layerholm-jahr-${year}.csv`;
/** Download with all data. @param {string} day @returns {string} */
export const dataExportName = (day) => `layerholm-daten-${day}.zip`;
/** Download of the log. @param {string} day @returns {string} */
export const logDownloadName = (day) => `layerholm-protokoll-${day}.txt`;
/** Suffix of a file in an inbox folder that could not be taken over (the user sees and reads it) */
export const REJECTED_SUFFIX = '.fehler';
/** Download name of a set of compartment labels. @param {string} mount mounting name @param {string[]} codes compartment codes @returns {string} */
export const labelsDownloadName = (mount, codes) => `${mount}-Etiketten-${codes[0]}${codes.length > 1 ? `-bis-${codes[codes.length - 1]}` : ''}.3mf`;
