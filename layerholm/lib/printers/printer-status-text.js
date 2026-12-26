// Shown wording of the connection status of a printer (in memory only: off, connecting, connected, error, rejected).
// The words are user text (bot answer, diagnosis message); the status values themselves are English.

/** @type {Record<string, string>} */
const TEXT = { off: 'aus', connecting: 'verbinde', connected: 'verbunden', error: 'fehler', rejected: 'abgelehnt' };

/** Shown instead of „verbunden“ while a connected printer sends nothing (lib/printers/bambu.js) */
export const NO_DATA_TEXT = 'verbunden, aber keine Daten. Prüf die Seriennummer';

/**
 * Shown word for a connection status; an unknown status is shown as it is.
 * @param {string} status connection status of the printer
 * @returns {string} word for the user
 */
export function printerStatusText(status) {
  return Object.hasOwn(TEXT, status) ? TEXT[status] : status;
}
