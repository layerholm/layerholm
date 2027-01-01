// German words for the change log: what was changed (first API path part) and what happened. No paths and no internal names (p14c low 6).
import { multicolorNameNow } from '../core/terms.js';

/** Area per first part of the API path @type {Record<string, string>} */
const AREAS = {
  accessories: 'Zubehör', ai: 'KI', alerts: 'Warnungen', ams: 'AMS-Zuordnung', archive: 'Druckarchiv', 'backup-plan': 'Sicherung', backups: 'Sicherung',
  backup: 'Sicherung', calib: 'Kalibrierung', caps: 'Deckel', codes: 'Etiketten', comfort: 'Komfort', customers: 'Kunden', demo: 'Beispieldaten',
  diagnosis: 'Diagnose', drylog: 'Trocknen', emptyspools: 'Leerspulen', 'extra-fields': 'Zusatzfelder', gateway: 'Gast-Zugang', homeassistant: 'Home Assistant',
  hotends: 'Hotends', humidity: 'Feuchte', idle: 'Leerlauf', import: 'Import', incoming: 'Eingänge', interface: 'Darstellung', invoices: 'Rechnungen',
  'label-printers': 'Etikettendrucker', labels: 'Etiketten', library: 'Bibliothek', locations: 'Lagerorte', mail: 'E-Mail', maintenance: 'Wartung',
  nfc: 'NFC', oauth: 'Assistenten', 'connect-assistant': 'Assistenten',
  notify: 'Benachrichtigungen', offsite: 'Kopie auf NAS', overhead_contributions: 'Unkostenbeiträge', own_kinds: 'Eigene Arten', 'partial-spools': 'Anbrüche',
  parts: 'Kleinteile', planned: 'Warteschlange', plates: 'Druckplatten', power: 'Strom', printer: 'Drucker', printers: 'Drucker', printfiles: 'Druckdateien',
  printplus: 'Druck', prints: 'Druck', profiles: 'Steckbrief', projects: 'Projekte', 'purchase-receipts': 'Kaufbelege', purchases: 'Ware einbuchen',
  pv: 'Solarstrom', quotephoto: 'Angebotsfoto', 'receipt-archive': 'Belegarchiv', repairs: 'Reparaturen', safety: 'Sicherheit', sales: 'Verkauf',
  scale: 'Waage', settings: 'Einstellungen', shipping: 'Versand', shop_groups: 'Einkaufsordner', shopping: 'Einkauf', 'sort-card': 'Sortenkarte',
  sorts: 'Steckbrief', spool_tare: 'Leerspulen', spoolmanapi: 'Spoolman-Schnittstelle', spoolphoto: 'Rollenfoto', spools: 'Rolle', spooltag: 'Rollen-Chip',
  status: 'Status', statuslight: 'Statuslicht', waiting: 'Wartet auf dich', stockplus: 'Lager', stocktaking: 'Inventur', storage: 'Speicherplatz', trash: 'Papierkorb',
  analysis: 'Auswertung', badges: 'Abzeichen', board: 'Tafel', calculation: 'Kalkulation', calculator: 'Schnell rechnen', calendar: 'Kalender',
  calibration: 'Kalibrierung', costs: 'Ausgaben', dunnings: 'Mahnungen', 'empty-spools': 'Leerspulen', glance: 'Kurzansicht', 'goods-receipt': 'Ware einbuchen',
  mailjob: 'E-Mail-Auftrag', monthreview: 'Monatsrückblick', nozzles: 'Düsen', 'order-mail': 'Bestellmail', overhead: 'Unkostenbeiträge', print: 'Druck',
  purchase: 'Einkauf', queue: 'Warteschlange',
  companion: 'Schmales Fenster', 'license-hints': 'Lizenzhinweise', products: 'Fertige Teile', reprints: 'Nachdruck', slip: 'Auftragszettel',
  slips: 'Auftragszettel', mixer: 'Farbmischer', recipient: 'Rechnungsempfänger',
  pickup: 'Abholung', waste: 'Spülabfall',
  report: 'Problem melden', scaling: 'Skalierung', 'small-parts': 'Kleinteile', switchover: 'Umstellung', tablet: 'Tablet', wall: 'Wandanzeige',
  layers: 'Schichtvorschau', 'shop-orders': 'Shop-Bestellungen',
  'year-review': 'Jahresrückblick', ui: 'Darstellung', update: 'Update', users: 'Benutzer', 'what-costs': 'Was kostet das?', wishes: 'Druckwünsche', expenses: 'Ausgaben',
};
const ACTIONS = { POST: 'angelegt/ausgeführt', PUT: 'geändert', PATCH: 'geändert', DELETE: 'gelöscht', restore: 'zurückgeholt' };

/** Name of an area; the multicolor unit under its current name. @param {string} first first path part @returns {string} */
export const auditArea = (first) => (first === 'ams_units' ? multicolorNameNow() : Object.hasOwn(AREAS, first) ? AREAS[first] : 'Sonstiges');

/**
 * What happened, with the number of the record if the path carries one.
 * @param {string} method HTTP method
 * @param {string[]} parts path parts after /api/
 * @returns {string}
 */
export function auditText(method, parts) {
  const verb = /** @type {keyof typeof ACTIONS} */ (parts.at(-1) === 'restore' ? 'restore' : method), action = ACTIONS[verb] || ACTIONS.PUT;
  const id = parts.slice(1).find((p) => /^\d+$/.test(p));
  return id ? `${action} (Nr. ${id})` : action;
}
