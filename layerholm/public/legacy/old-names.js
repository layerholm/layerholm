'use strict';
/* Layerholm browser: old names that the interface still reads (data, the only place with German names in public/).
   The server packages rename answer fields and stored values to English. Until every server speaks the new names, and for
   old data (a settings value, a cached answer), the interface reads BOTH spellings and works with the new one only.
   Fields: an answer of a listed route gets its old field names renamed (the new name wins if both are present).
   Values: legacyValue() maps an old stored value to the new one; unknown values stay unchanged.
   Requests: the interface keeps sending what the server accepts today; a later step switches them after the server renames.
   Prefix: legacy */

/** Old answer field -> new field, per route (regular expression on the path behind /api/). The new field wins when both exist. */
const LEGACY_ANSWER_FIELDS = [
  { route: /^invoices\/open/, fields: { anzahl: 'count' } },
  { route: /^sales\/customers/, fields: { umsatz: 'revenue', offen: 'open' } },
  { route: /^sales\/names/, fields: { anzahl: 'count', titel: 'title', geaendert: 'changed' } },
  { route: /^wishes/, fields: { nachrichten: 'messages', neu: 'unread', art: 'kind', stand: 'state', von: 'sender', zwecke: 'purposes',
    bilder: 'images', materialien: 'materials', passend: 'fitting', andere: 'others', empfohlen: 'recommended', hilfe: 'help', kosten: 'costs', drucke: 'prints' } },
  { route: /^printer\/jobs/, fields: { knopf: 'button' } },
  { route: /^invoices/, fields: { vorschlag: 'suggestion', grund: 'reason', kundenart: 'customer_kind', kunden: 'customers', pauschale: 'flat_fee' } },
  { route: /^purchase-receipts/, fields: { typ: 'type' } },
  { route: /^mail/, fields: { gueltig_bis: 'valid_until', fehler: 'error' } },
  { route: /^scale\/rest/, fields: { an: 'enabled' } },
  { route: /^labels\/printed/, fields: { strebe: 'strut', griff: 'handle', flach: 'flat', klemm: 'clip', eigen: 'own' } },
];

/** Old value of one answer field -> new value, per route (kind = key in LEGACY_VALUES). Applied at any depth, like the field names. */
/** @type {{ route: RegExp, field: string, kind: keyof typeof LEGACY_VALUES }[]} */
const LEGACY_ANSWER_VALUES = [
  { route: /^diagnosis/, field: 'state', kind: 'diagnosisState' },
  { route: /^filamentdb/, field: 'src', kind: 'filamentSource' },
];

/** Old field -> new field in the body of an error answer (top level and the certificate of a failed mail test). */
const LEGACY_ERROR_FIELDS = { hinweis: 'hint' };
const LEGACY_CERTIFICATE_FIELDS = { gueltig_bis: 'valid_until', fehler: 'error' };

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
  usage: { ich: 'personal', freunde: 'friends', verkauf: 'selling' },
  featureGroup: { lager: 'stock', drucken: 'printing', einkauf: 'purchasing', projekte: 'projects', buchhaltung: 'accounting',
    auswertung: 'evaluation', anbindung: 'integrations', komfort: 'comfort', experte: 'expert', weitere: 'more' },
  storageLevel: { knapp: 'low', voll: 'full' },
  invoiceState: { offen: 'open', teilbezahlt: 'partly_paid', ueberfaellig: 'overdue', bezahlt: 'paid', storniert: 'cancelled',
    erstattung: 'refund_due', erledigt: 'done', korrektur: 'correction' },
  protection: { aus: 'off', zwei_faktor: 'two_factor', starkes_kennwort: 'strong_password', keine: 'none' },
  wishFileState: { pruefung: 'checking', sauber: 'clean', gefunden: 'found', fehler: 'error', ungeprueft: 'unchecked' },
  textSource: { eigen: 'own', ergaenzung: 'supplement' },
  vatSource: { auftrag: 'project', kunde: 'customer', einstellung: 'setting' },
  confidence: { hoch: 'high', mittel: 'medium' },
  receiptSource: { ki: 'ai' },
  archiveMode: { beleg: 'per_receipt', taeglich: 'daily', woechentlich: 'weekly', hand: 'manual' },
  archivePhase: { belege: 'receipts', kunden: 'customers' },
  archiveTarget: { eigen: 'own' },
  hotendMissing: { offen: 'open', spaeter: 'later' },
  printerStatus: { aus: 'off', verbinde: 'connecting', verbunden: 'connected', fehler: 'error', abgelehnt: 'rejected' },
  stocktakeKind: { inventur: 'stocktaking' },
  strutSide: { rechts: 'right', links: 'left' },
  strutPlacement: { buendig: 'flush', mittig: 'centered' },
  labelMount: { strebe: 'strut', stange: 'rod', griff: 'handle', flach: 'flat', klemm: 'clip', eigen: 'own' },
  labelKind: { rolle: 'spool', teil: 'part', fach: 'compartment', deckel: 'lid' },
  amsAdoptKind: { raus: 'out' },
  matchLevel: { sicher: 'sure', passt: 'fits', pruefen: 'check', anders: 'other' },
  scaleOrderState: { wartet: 'waiting', bereit: 'ready', abgelaufen: 'expired' },
  calibKind: { sorte: 'variety', rolle: 'spool' },
  bookReason: { aus: 'off', ende: 'ended', datei: 'file', kein_filament: 'no_filament', keine_rolle: 'no_spool', unsicher: 'uncertain', menge: 'quantity',
    behoben: 'resolved', unbekannt: 'unknown' },
  printResult: { gut: 'good', maengel: 'flawed', teil: 'partial', fehl: 'failed' },
  consumablesSource: { echt: 'real', pauschal: 'flat' },
  trackSwitch: { ja: 'yes', nein: 'no' },
  weighedVia: { waage: 'scale' },
  statusAction: { virenscan: 'virus_scan' },
  diagnosisState: { keine: 'none', laeuft: 'running', fertig: 'done' },
  period: { alles: 'all', monat: 'month', vormonat: 'last_month' },
  periodUnit: { tag: 'day', monat: 'month', jahr: 'year' },
  backupKind: { nacht: 'night', medien: 'media', komplett: 'complete' },
  backupPhase: { laden: 'loading', einspielen: 'restoring', fertig: 'done', fehler: 'error' },
  archivePart: { belege: 'receipts', kunden: 'customers', beide: 'both' },
  backupMode: { taeglich: 'daily', woechentlich: 'weekly', monatlich: 'monthly', beleg: 'per_receipt', hand: 'manual' },
  importKind: { rollen: 'spools', kosten: 'costs', drucker: 'printers', drucke: 'prints' },
  hotendHandling: { lager: 'stock', defekt: 'defective', entsorgt: 'discarded', spaeter: 'later' },
  labelFix: { klebe: 'adhesive', schraube: 'screw' },
  filamentSource: { vorlage: 'template' },
  amsOpenAction: { bleibt: 'stays', zuordnen: 'assign' },
  pageTab: { gaeste: 'guests', fristen: 'deadlines' },
  path: { '/teilen': '/share' },
  carrier: { andere: 'other' },
  rebuildCounter: { verwaist: 'orphaned' },
  thumbPrefix: { vorschau: 'preview' },
  librarySort: { neu: 'newest', groesse: 'size', alt: 'oldest' },
  libraryFolder: { __neu: '__new', __ohne: '__none' },
  stockStatus: { proben: 'samples', da: 'present', alle: 'all' },
  stockTrait: { seide: 'silk', klar: 'clear' },
  printsFilter: { alle: 'all' },
  printsView: { liste: 'list', projekt: 'project' },
  profileMode: { liste: 'list', vergleich: 'compare' },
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
  mailType: { bestellbestaetigung: 'order_confirmation', versandbestaetigung: 'shipping_confirmation', zahlungsbeleg: 'payment_receipt', sonstiges: 'other' },
  aiProvider: { aus: 'off' },
  compareKind: { profil: 'profile' },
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

/** Kinds of the deletion log as versions before the English kinds stored them (the list finds and shows them too): [old, display] */
const LEGACY_DELETION_KINDS = [['admin_konto', 'Admin (Konto)'], ['selbst', 'Gast selbst'], ['abgelaufen', 'Frist abgelaufen'], ['ablauf', 'Frist abgelaufen'],
  ['gast', 'Gast'], ['liste', 'Löschliste'], ['verwaist', 'Verwaist (Neuaufbau)'], ['app_gaeste', 'Alte App-Gäste (Update)'], ['alte_wuensche', 'Alte Wünsche (Update)'],
  ['zurueckgespielt', 'Nach dem Zurückspielen erneut gelöscht']];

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

/** Marker headers of the service worker of earlier versions (current name part -> old header), see apiSwHeader in basics.js. */
const LEGACY_SW_HEADERS = { offline: 'x-ds-offline', 'cached-at': 'x-ds-cached-at' };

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
 * Action of a status line in the new spelling (old: "kamera:<id>", new: "camera:<id>").
 * @param {string} action action text of a status line
 * @returns {string} action with the new prefix
 */
function legacyStatusAction(action) {
  return String(action).replace(/^kamera:/, 'camera:');
}

/**
 * Rename old field names of one object in place (the new field wins when both exist).
 * @param {any} node object
 * @param {Record<string, string>} fields old -> new
 * @returns {void}
 */
function legacyRenameFields(node, fields) {
  for (const [old, name] of Object.entries(fields)) {
    if (!Object.hasOwn(node, old)) continue;
    if (!Object.hasOwn(node, name)) node[name] = node[old];
    delete node[old];
  }
}

/**
 * Rename old field names in a whole answer (any depth, lists included).
 * @param {any} node answer or part of it
 * @param {Record<string, string>} fields old -> new
 * @returns {void}
 */
function legacyWalk(node, fields) {
  if (Array.isArray(node)) { node.forEach((item) => legacyWalk(item, fields)); return; }
  if (!node || typeof node !== 'object') return;
  legacyRenameFields(node, fields);
  Object.values(node).forEach((child) => legacyWalk(child, fields));
}

/**
 * Bring an answer of the server to the new field names (success answers).
 * @param {string} url path behind /api/ (may carry a query)
 * @param {any} data parsed answer
 * @returns {any} the same answer, renamed in place
 */
function legacyAnswer(url, data) {
  if (!data || typeof data !== 'object') return data;
  for (const rule of LEGACY_ANSWER_FIELDS) if (rule.route.test(url)) legacyWalk(data, rule.fields);
  for (const rule of LEGACY_ANSWER_VALUES) if (rule.route.test(url)) legacyWalkValues(data, rule.field, rule.kind);
  return data;
}

/**
 * Bring the values of one field to the new spelling in a whole answer (any depth, lists included).
 * @param {any} node answer or part of it
 * @param {string} field name of the field
 * @param {keyof typeof LEGACY_VALUES} kind kind of value
 * @returns {void}
 */
function legacyWalkValues(node, field, kind) {
  if (Array.isArray(node)) { node.forEach((item) => legacyWalkValues(item, field, kind)); return; }
  if (!node || typeof node !== 'object') return;
  if (Object.hasOwn(node, field)) node[field] = legacyValue(kind, node[field]);
  Object.values(node).forEach((child) => legacyWalkValues(child, field, kind));
}

/**
 * Bring the body of an error answer to the new field names.
 * @param {any} data parsed error body
 * @returns {any} the same body, renamed in place
 */
function legacyErrorAnswer(data) {
  if (!data || typeof data !== 'object') return data;
  legacyRenameFields(data, LEGACY_ERROR_FIELDS);
  if (data.certificate && typeof data.certificate === 'object') legacyRenameFields(data.certificate, LEGACY_CERTIFICATE_FIELDS);
  return data;
}

/** New request field -> old field, per route: what the server accepts until it renames its request fields (then this table goes). */
const LEGACY_REQUEST_FIELDS = [
];

/**
 * Give a request body the field names the server accepts today (new -> old). Returns a copy, the caller's object stays as it is.
 * @param {string} url path behind /api/
 * @param {any} body request body
 * @returns {any} body for the wire
 */
function legacyRequest(url, body) {
  const rules = LEGACY_REQUEST_FIELDS.filter((rule) => rule.route.test(url));
  if (!rules.length || !body || typeof body !== 'object') return body;
  const copy = JSON.parse(JSON.stringify(body));
  for (const rule of rules) legacyWalk(copy, rule.fields);
  return copy;
}

/**
 * Kinds of values the server still accepts only in the old spelling (in a request or a URL query). A server package that renames the
 * values of a kind and accepts the new spelling deletes that kind here; from then on the interface sends the new spelling.
 */
const LEGACY_SEND_OLD = new Set([]);

/**
 * Value for the wire: the old spelling while the server accepts only that, otherwise the value as it is.
 * @param {keyof typeof LEGACY_VALUES} kind kind of value
 * @param {unknown} value value in the new spelling
 * @returns {any} value for a request or a URL
 */
function legacyWireValue(kind, value) {
  if (!LEGACY_SEND_OLD.has(kind) || typeof value !== 'string') return value;
  const table = LEGACY_VALUES[kind];
  const old = Object.keys(table).find((key) => table[/** @type {keyof typeof table} */ (key)] === value);
  return old === undefined ? value : old;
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
 * Keys of the local storage of this device that the old version used: the stored value moves to the new key once (the new key wins).
 * Old key -> new key. A running stocktaking, the tab and filter of the purchase page, the filter of the print history.
 */
const LEGACY_STORAGE_KEYS = {
  inventur: 'stocktaking', einkaufUi: 'purchaseUi', druckeUi: 'printsUi', duesenUi: 'nozzlesUi', frischEingerichtet: 'freshSetup', kalView: 'calendarView',
  kostenUi: 'costsUi', kuQ: 'customersQuery', lagerUi: 'stockUi', tafelView: 'boardView', umstiegDone: 'switchoverDone', zubUi: 'accessoriesUi',
  wishOffen: 'wishOpen', profVergleich: 'profileCompare', unkHinweisWeg: 'overheadHintGone',
  reStatus: 'invoiceStatus', reYear: 'invoiceYear', etFormat: 'labelFormat', etLayout: 'labelLayout', dpPrinter: 'printStatsPrinter', dpGal: 'printStatsGal',
  dpPersYear: 'printStatsPersYear',
};

/** Move the values of old keys to the new keys. @returns {void} */
function legacyMoveStorage() {
  try {
    if (typeof localStorage === 'undefined') return;
    for (const [old, name] of Object.entries(LEGACY_STORAGE_KEYS)) {
      const value = localStorage.getItem(old);
      if (value === null) continue;
      if (localStorage.getItem(name) === null) localStorage.setItem(name, value);
      localStorage.removeItem(old);
    }
  } catch { /* storage blocked: these are only remembered choices */ }
}
legacyMoveStorage();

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
