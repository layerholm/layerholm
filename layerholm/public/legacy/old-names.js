'use strict';
/* Layerholm browser: old names that the interface still reads (data, the only place with German names in public/): page names and
   parameters in addresses (printed QR codes, bookmarks, mail links) and choices this browser saved in an earlier spelling that no load
   rewrites. Values: legacyValue() maps an old value to the new one; unknown values stay unchanged.
   Prefix: legacy */

/**
 * Old page name in the address (#name?query) -> new name. PERMANENT: printed QR codes ("#deckel", "#rolle", "#fach", "#sorte", "#drucke", "#kleinteile") and
 * links in mails and notifications carry the old names for good, and bookmarks may too. Never remove an entry (tests/unit/api-aliases.test.mjs).
 */
const LEGACY_ROUTES = {
  lager: 'stock', archiv: 'archive', auftraege: 'board', auswertung: 'analysis', bestellmail: 'order-mail', bibliothek: 'library', blick: 'glance',
  deckel: 'lid', druck: 'print', drucke: 'prints', drucker: 'printer', druckstatistik: 'print-statistics', druckwerkzeuge: 'print-tools',
  duesen: 'nozzles', eingang: 'goods-receipt', einkauf: 'purchase', einstellungen: 'settings', einstellungsliste: 'settings-list', etiketten: 'labels',
  fach: 'compartment', farben: 'colors', feuchte: 'humidity', gaeste: 'guests', hilfe: 'help', inventur: 'stocktaking', kalender: 'calendar',
  kalibrierung: 'calibration', kalkulation: 'calculation', kleinteile: 'small-parts', kosten: 'costs', kunden: 'customers',
  lagerwerkzeuge: 'stock-tools', leerspulen: 'empty-spools', mahnungen: 'dunnings', mehr: 'more', papierkorb: 'trash', platten: 'plates',
  projekte: 'projects', protokoll: 'log', rechner: 'calculator', rechnungen: 'invoices', reparaturen: 'repairs', rolle: 'spool',
  rueckblick: 'year-review', sorte: 'variety', strom: 'power', umstieg: 'switchover', unkosten: 'overhead', waagebau: 'scale-kit',
  warteschlange: 'queue', wartung: 'maintenance', wuensche: 'wishes', zubehoer: 'accessories', zulauf: 'inflow',
};

/** Old stored value -> new value, per kind of value. */
const LEGACY_VALUES = {
  nozzleFilter: { alt: 'old' },
  jumpField: { 'bk-check': 'backup-check', 'bk-list': 'backup-list', 'bk-now': 'backup-now' },
  invoiceState: { offen: 'open', teilbezahlt: 'partly_paid', ueberfaellig: 'overdue', bezahlt: 'paid', storniert: 'cancelled',
    erstattung: 'refund_due', erledigt: 'done', korrektur: 'correction' },
  strutSide: { rechts: 'right', links: 'left' },
  strutPlacement: { buendig: 'flush', mittig: 'centered' },
  labelKind: { rolle: 'spool', teil: 'part', fach: 'compartment', deckel: 'lid' },
  period: { alles: 'all', monat: 'month', vormonat: 'last_month' },
  importKind: { rollen: 'spools', kosten: 'costs', drucker: 'printers', drucke: 'prints' },
  labelFix: { klebe: 'adhesive', schraube: 'screw' },
  pageTab: { gaeste: 'guests', fristen: 'deadlines' },
  path: { '/teilen': '/share' },
  librarySort: { neu: 'newest', groesse: 'size', alt: 'oldest' },
  libraryFolder: { __neu: '__new', __ohne: '__none' },
  stockStatus: { proben: 'samples', da: 'present', alle: 'all' },
  stockTrait: { seide: 'silk', klar: 'clear' },
  printsFilter: { alle: 'all' },
  printsView: { liste: 'list', projekt: 'project' },
  switchSource: { papier: 'paper', andere: 'other' },
  helpTopic: { konto: 'account', lager: 'stock', rolle: 'spool', drucker: 'printer', drucke: 'prints', einkauf: 'purchase', eingang: 'goods-receipt',
    wartung: 'maintenance', warteschlange: 'queue', auswertung: 'analysis', einstellungen: 'settings', bibliothek: 'library', leerspulen: 'empty-spools',
    meldungen: 'notifications', strom: 'power', sicherung: 'backup' },
  settingsGroup: { lager: 'stock', einkauf: 'purchase', drucker: 'printer', strom: 'power', waage: 'scale', rechnung: 'invoice', kosten: 'costs', funk: 'features',
    darst: 'display', konto: 'account', zeit: 'time', waagebau: 'scale-kit' },
  printStatisticsTab: { uebersicht: 'overview', galerie: 'gallery', modelle: 'models', statistik: 'statistics', personen: 'persons' },
  stockToolsTab: { reste: 'leftovers', farbe: 'color', vergleich: 'compare', aufraeumen: 'tidy', preise: 'prices', verliehen: 'lent', ratgeber: 'guide' },
  purchaseTab: { zettel: 'list', wunsch: 'wish' },
  calendarView: { tag: 'day', woche: 'week', monat: 'month' },
  boardView: { tafel: 'board', liste: 'list' },
  settingsList: { waage: 'scale', sicherung: 'backup', loeschprotokoll: 'deletion-log' },
  printerTab: { neu: 'record', erfassen: 'record', verlauf: 'history', warteschlange: 'queue' },
  route: LEGACY_ROUTES,
};

/** Old name of a field of an object kept on the device (local storage), per kind of object: read the new name first, then the old one. */
const LEGACY_STORED_FIELDS = { qrUi: { struts: 'streben', side: 'seite', placement: 'lage', fitClass: 'passung' }, accUi: { place: 'ort', all: 'alle' }, printerPick: { manual: 'von_hand' } };

/** Old query parameter of an address in the page -> new name (bookmarks, links in the history). */
const LEGACY_PARAMS = { from: 'von', shared: 'geteilt', year: 'jahr', read: 'lesen', case: 'fall' };

/**
 * Read a query parameter of the address: the new name, otherwise the old one.
 * @param {URLSearchParams} query parameters behind the page name
 * @param {keyof typeof LEGACY_PARAMS} name new parameter name
 * @returns {string|null}
 */
function legacyParam(query, name) {
  return query.get(name) ?? query.get(LEGACY_PARAMS[name]);
}

/** Kinds of the deletion log that stored rows of earlier versions may still carry (the list finds and shows them too): [old, display] */
const LEGACY_DELETION_KINDS = [['ablauf', 'Frist abgelaufen'], ['gast', 'Gast']];

/**
 * Read a field of a stored object: the new name, otherwise the old one.
 * @param {keyof typeof LEGACY_STORED_FIELDS} kind kind of object
 * @param {Record<string, any>} object stored object
 * @param {string} name new field name
 * @returns {any} value or undefined
 */
function legacyStored(kind, object, name) {
  const table = /** @type {Record<string, string>} */ (LEGACY_STORED_FIELDS[kind]);
  return object[name] ?? (Object.hasOwn(table, name) ? object[table[name]] : undefined);
}

/** Keys under which the browser saved a choice before (new key -> old key); a choice saved there is taken over once. */
const LEGACY_STORE_KEYS = { period: 'zeitraum' };

/**
 * Map an old stored value to the new one (a new or unknown value stays as it is).
 * @param {keyof typeof LEGACY_VALUES} kind kind of value
 * @param {unknown} value stored value
 * @returns {any} new value
 */
function legacyValue(kind, value) {
  const table = LEGACY_VALUES[kind];
  return typeof value === 'string' && Object.hasOwn(table, value) ? table[value] : value;
}

/**
 * Device setting of the display page: the folded part "leiste" is now called "tab-bar" (the new key wins when both exist).
 * @param {Record<string, boolean>} folds stored folds
 * @returns {Record<string, boolean>} the same object, renamed in place
 */
function legacyDisplayFold(folds) {
  if (folds && Object.hasOwn(folds, 'leiste')) {
    if (!Object.hasOwn(folds, 'tab-bar')) folds['tab-bar'] = folds.leiste;
    delete folds.leiste;
  }
  return folds;
}

/**
 * Address with the new page name: "#lager?x=1" -> "#stock?x=1" (a new or unknown name stays as it is).
 * @param {string} hash address part with the leading "#"
 * @returns {string} address with the new page name
 */
function legacyHash(hash) {
  const match = /^#([a-z-]+)(.*)$/.exec(hash);
  return match ? `#${legacyValue('route', match[1])}${match[2]}` : hash;
}

/** Bookmarks, printed QR codes and mail links carry old page names: bring the address to the new name now and after every change. */
if (typeof window !== 'undefined' && window.location && window.history && typeof window.history.replaceState === 'function' && typeof window.addEventListener === 'function') {
  const legacyHashFix = () => {
    const fixed = legacyHash(window.location.hash);
    if (fixed !== window.location.hash) window.history.replaceState(null, '', fixed);
  };
  legacyHashFix();
  window.addEventListener('hashchange', legacyHashFix);
}

/**
 * Remembered open/closed state of the settings groups ("group" or "group:number" -> open): keys with an old group name move to the new name.
 * @param {Record<string, boolean>} open stored state
 * @returns {Record<string, boolean>} the same object, renamed in place
 */
function legacyOpenKeys(open) {
  for (const key of Object.keys(open)) {
    const [group, ...rest] = key.split(':');
    const name = legacyValue('settingsGroup', group);
    if (name === group) continue;
    const next = [name, ...rest].join(':');
    if (!Object.hasOwn(open, next)) open[next] = open[key];
    delete open[key];
  }
  return open;
}

/**
 * Printer parameter of an address: "printer=2", old links (mails, notifications, bookmarks) say "drucker=2".
 * @param {URLSearchParams|null|undefined} params query of the address
 * @returns {string|null} value, null = neither is there
 */
function legacyPrinterParam(params) {
  if (!params || typeof params.get !== 'function') return null;
  const value = params.get('printer');
  return value !== null ? value : params.get('drucker');
}

/**
 * Is this the name of a state copy ("Stand vorher")? The copies are called before-… since names-p4c; before that "vorher-…", and those still lie in the folder.
 * @param {string} name file name from the backup list
 * @returns {boolean}
 */
function legacyIsBeforeName(name) {
  return /^(before|vorher)-/.test(name);
}
