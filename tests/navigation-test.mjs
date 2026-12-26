// Menu order and navigation without a server: tiles under "Mehr" (MORE_MENU, also the side menu on PC), tabs at the top (SUBNAV),
// groups under Settings › Features, preset of the bar per role (workshop), own bar under "Mein Konto"
// for accounts without admin right, the printer filter in the history (link, remembering, query to the server) and the "Erfassen" tab
// in the printer area ("Vom Drucker · Selbst erfassen", old link "t=neu", refresh without losing the form).
// For this the browser files run in a vm environment with small fakes.
import fs from 'node:fs';
import vm from 'node:vm';
import { APP, ok } from './helpers.mjs';
import { cut, lockSource } from './unit/browser-source.mjs';
import { FEATURES } from '../layerholm/lib/core/features.js';
import { STRIP_AREAS } from '../layerholm/lib/core/toolbar.js';
import { routeNew } from '../layerholm/lib/core/route-names.js';

const read = (f) => fs.readFileSync(`${APP}/public/${f}`, 'utf8');
/** Evaluate the literal between "const NAME =" and the end text. */
const literal = (src, name, end) => {
  const a = src.indexOf(`const ${name} =`);
  const b = src.indexOf(end, a);
  return new Function('byRole', `return ${src.slice(a + `const ${name} =`.length, b + end.indexOf(']') + 1)}`)((admin) => admin); // the tiles as the admin reads them
};

// ---------- Tiles under "Mehr" ----------
const more = read('more.js'), router = read('router.js');
const MENU = literal(more, 'MORE_MENU', '\n];');
const SUBNAV = literal(router, 'SUBNAV', '\n];');
const group = (name) => (MENU.find(([g]) => g === name) || [name, []])[1];
const routesFrom = (tiles) => tiles.flatMap((t) => t[4]);
ok(MENU.map(([g]) => g).join() === 'Lager & Sorten,Drucken,Buchhaltung,Auswertung,App', `Gruppen unter „Mehr“: ${MENU.map(([g]) => g).join(' · ')}`);
const printing = routesFrom(group('Drucken')), book = routesFrom(group('Buchhaltung'));
ok(['projects', 'calculator', 'board', 'calendar', 'maintenance', 'repairs'].every((r) => printing.includes(r)), `Printing: ${printing.join(', ')}`);
ok(!['customers', 'invoices', 'dunnings', 'calculation'].some((r) => printing.includes(r)), 'customers, invoices, dunnings, calculation are not under printing');
ok(['invoices', 'dunnings', 'customers', 'calculation'].every((r) => book.includes(r)), `Accounting: ${book.join(', ')}`);
ok(group('Buchhaltung').some((t) => t[0] === '#calculation' && t[4].join() === 'calculation'), 'own tile for calculation under accounting');
// every route of a tile has a page (ROUTES in any browser file)
const all = fs.readdirSync(`${APP}/public`).filter((f) => f.endsWith('.js')).map(read).join('\n');
const pages = new Set([...all.matchAll(/ROUTES(?:\.([\w-]+)|\['([\w-]+)'\])\s*=/g)].map((m) => m[1] || m[2]));
const blocks = all.matchAll(/(?:Object\.assign\(ROUTES, \{|const ROUTES = \{)([\s\S]*?)\}\);?\n/g);
for (const m of blocks) for (const k of m[1].matchAll(/'?([\w-]+)'?:\s*(?:render|\()/g)) pages.add(k[1]);
const without = [...new Set(MENU.flatMap(([, t]) => routesFrom(t)))].filter((r) => !pages.has(r));
ok(!without.length, `jede Kachel-Route hat eine Seite${without.length ? `: fehlt ${without.join(', ')}` : ` (${pages.size} Seiten)`}`);
// PC side menu is built from the same tiles: run the real sidebar builder on a stand-in page
const side = { innerHTML: '' };
const sidebarNames = ['function moreMenuGroups', 'function deviceBuildSidebar', 'function deviceSidebarVisibleLinks', 'function deviceSidebarGroupHtml'];
const deviceSource = read('device.js');
const sctx = vm.createContext({
  MORE_MENU: MENU, featSlim: () => false, moreTileText: (t) => t, moreReplacementTiles: () => [], toolbarMoreTiles: () => [], routeOff: () => false,
  /** Stand-in of the page: toolbarApply. */
  esc: String, DEVICE_SIDE_BADGE: {}, mode: 'pc', toolbarApply() {}, routerMarkActiveTab() {}, deviceSidebarEnsureParts: () => side, deviceSidebarLogoutHtml: () => '',
  /** Stand-in of the page: wishBadgesShow. */
  wishBadgesShow() {}, deviceMarkSidebar() {}, $: () => ({ addEventListener() {} }),
});
vm.runInContext(`${lockSource()}const deviceMode = () => mode;`, sctx);
vm.runInContext(sidebarNames.map((n) => cut(n === 'function moreMenuGroups' ? more : deviceSource, n)).join('\n'), sctx);
sctx.deviceBuildSidebar();
const missing = MENU.flatMap(([name, tiles]) => [`>${name}<`, ...tiles.map((t) => `href="${t[0]}"`)]).filter((x) => !side.innerHTML.includes(x));
ok(!missing.length, `PC-Seitenmenü nutzt dieselbe Ordnung (alle Gruppen und Kacheln von MORE_MENU)${missing.length ? `: fehlt ${missing.join(', ')}` : ''}`);
sctx.mode = 'phone';
sctx.deviceBuildSidebar();
ok(side.innerHTML === '', 'auf dem Handy bleibt das Seitenmenü leer');

// Models switched off (D6-2): replacement tile only "Druckarchiv" - print wishes have their own tile, no second name for '#wuensche'
const replacementSrc = more.slice(more.indexOf('function moreReplacementTiles'), more.indexOf('\n}\n', more.indexOf('function moreReplacementTiles')) + 2);
const replacement = new Function('SUBNAV', 'routeOff', `${replacementSrc}\nreturn moreReplacementTiles;`)(SUBNAV, (r) => r === 'library' || r === 'purchase')(MENU);
const archiveTile = replacement.find((k) => k[4].includes('archive'));
ok(archiveTile && archiveTile[2] === 'Druckarchiv' && archiveTile[4].join() === 'archive' && !/Wünsche/.test(archiveTile.join(' ')),
  `Ersatzkachel bei Modelle aus: ${archiveTile ? `${archiveTile[2]} (${archiveTile[4].join(', ')})` : 'missing'}`);
const wishLinks = [...MENU.flatMap(([, t]) => t), ...replacement].filter((k) => k[0] === '#wishes' || k[4].includes('wishes'));
ok(wishLinks.length === 1 && wishLinks[0][2] === 'Druckwünsche', `genau eine Kachel für Druckwünsche (${wishLinks.map((k) => k[2]).join(', ')})`);
ok(replacement.some((k) => k[4].join() === 'inflow,goods-receipt,order-mail'), 'Einkauf aus: Ersatzkachel für Zulauf, Eingang, Bestellmail bleibt');

// ---------- Tabs at the top ----------
const tab = (r) => (SUBNAV.find((g) => g.items.some(([x]) => x === r)) || { items: [] }).items.map(([x]) => x);
ok(tab('invoices').join() === 'invoices,dunnings,customers', `Accounting tabs: ${tab('invoices').join(' · ')}`);
ok(tab('board').join() === 'board,calendar', `Board tabs without customers: ${tab('board').join(' · ')}`);
ok(tab('calculation').includes('projects'), 'calculation is also a tab at projects');
const duplicate = SUBNAV.flatMap((g) => g.items.map(([x]) => x)).filter((x, i, a) => a.indexOf(x) !== i);
ok(!duplicate.length, `keine Seite in zwei Reitergruppen${duplicate.length ? `: ${duplicate.join(', ')}` : ''}`);

// ---------- Settings › Features ----------
const HEAD = literal(read('feature-switches.js'), 'FEAT_GROUPS_HEAD', '\n];').map(([k]) => k);
const lctx = vm.createContext({});
vm.runInContext(read('legacy/old-names.js'), lctx);
/** Feature group in the current spelling. @param {string} g old or new name @returns {string} */
const featureGroup = (g) => lctx.legacyValue('featureGroup', g);
// Producer and reader together: the groups the server delivers are headings of the page as they are (no translation of old words needed) …
const unknown = FEATURES.filter((f) => !HEAD.includes(f.group));
ok(!unknown.length, `jede Funktion hat eine Überschrift${unknown.length ? `: ${unknown.map((f) => `${f.key}/${f.group}`).join(', ')}` : ''}`);
// … and every old group word of an older server still leads to a heading
const oldWords = vm.runInContext('Object.keys(LEGACY_VALUES.featureGroup)', lctx);
ok(oldWords.every((w) => HEAD.includes(featureGroup(w))), 'alte Bereichswörter einer älteren Fassung führen zu einer Überschrift');
ok(!HEAD.includes('money') && ['projects', 'accounting', 'evaluation'].every((k) => HEAD.includes(k)), `Überschriften: ${HEAD.join(', ')}`);
const gr = (key) => featureGroup(FEATURES.find((f) => f.key === key)?.group);
ok(['customers', 'invoicing', 'dunning', 'quotation', 'yearly_list'].every((k) => gr(k) === 'accounting'), 'customers, invoice, dunning, quotation, yearly list under accounting');
ok(['projects', 'calculator', 'board', 'calendar'].every((k) => gr(k) === 'projects') && ['costs', 'evaluation', 'year_review'].every((k) => gr(k) === 'evaluation'),
  'Projekte & Aufträge und Auswertung getrennt');
ok((FEATURES.find((f) => f.key === 'quotation').routes || []).includes('calculation'), 'Seite #calculation verschwindet mit der Funktion „quotation“');
// Search box of the feature list: the rows are rendered by the page, then searched with what the user types
const featureInfo = { key: 'customers', group: 'accounting', title: 'Kundenkartei', titleSlim: 'Leute', description: 'Adressen merken', descriptionSlim: 'Wer was bekam' };
/** Stand-in list with one row of the real HTML; returns the row, the group, the "nothing found" line and the search field. */
function searchList(slim) {
  /** Stand-in of the page: addEventListener. */
  const listeners = {}, search = { value: '', addEventListener: (type, fn) => { listeners[type] = fn; } }, none = { hidden: true };
  const fctx = vm.createContext({
    /** Stand-in of the page: set. */
    FEATURE_LIST: [featureInfo], legacyValue: lctx.legacyValue, state: { settings: {} }, store: { get: (_k, d) => d, set() {} }, terms: String, esc: String, feat: () => false,
    grpSwitchHtml: () => '', jumpLinkHtml: () => '', inputEl: () => search, usageKindOf: () => (slim ? 'personal' : 'selling'),
    $: (sel) => (sel === '#feat-none' ? none : null), $$: (sel) => (sel === '.feat-grp' ? [fgroup] : sel === '[data-frow]' ? [row] : []),
  });
  vm.runInContext(read('feature-switches.js'), fctx);
  const html = vm.runInContext('featRowHtml', fctx)(featureInfo, 'Buchhaltung');
  /** Stand-in of the page: addEventListener. */
  const row = { dataset: { fq: /data-fq="([^"]*)"/.exec(html)[1] }, hidden: false }, fgroup = { dataset: {}, hidden: false, open: false, addEventListener() {} };
  fctx.featWireSettings({});
  /** Stand-in of the page: type. */
  const type = (text) => { search.value = text; listeners.input(); return { found: !row.hidden, group: !fgroup.hidden, none: !none.hidden }; };
  return { type, hasSearchField: /id="feat-q"/.test(vm.runInContext('featSettingsHtml', fctx)()) };
}
const slimList = searchList(true), fullList = searchList(false);
ok(slimList.hasSearchField, 'Funktionsliste hat das Suchfeld, das verdrahtet wird');
/** Stand-in of the page: found. */
const found = (list, texts) => texts.filter((t) => !list.type(t).found);
ok(!found(slimList, ['Kundenkartei', 'LEUTE', 'wer was bekam', 'Buchhaltung']).length,
  'Suchfeld findet Titel (auch den schlanken Namen), Beschreibung (je Nutzungsart) und Bereich');
ok(!found(fullList, ['kundenkartei', 'adressen merken']).length, 'bei voller Nutzung: Titel und volle Beschreibung');
const nothing = fullList.type('gibt es nicht');
ok(!nothing.found && !nothing.group && nothing.none, 'kein Treffer: Zeile und Gruppe weg, Hinweis „Keine Funktion gefunden“');
const back = fullList.type('');
ok(back.found && back.group && !back.none, 'leeres Suchfeld zeigt wieder alles');

// ---------- Bar: preset per role ----------
const MAIN_TABS = literal(router, 'MAIN_TABS', '];');
const ctx = vm.createContext({ MAIN_TABS, feat: () => true, routeOff: () => false, me: { role: 'workshop', role_label: 'Werkstatt' }, matchMedia: undefined });
vm.runInContext(read('tabbar.js'), ctx);
const run = (code) => vm.runInContext(code, ctx);
const perSpool = run('TOOLBAR_PER_SPOOL');
ok(Object.values(perSpool).flat().map(routeNew).every((k) => k in STRIP_AREAS), 'Vorbelegung nur mit wählbaren Bereichen');
ok(run('toolbarDefault("workshop", () => true).join()') === 'tablet,board,calendar,printer,ams', `Werkstatt: ${run('toolbarDefault("workshop", () => true).join()')}`);
const withoutBoard = run('toolbarDefault("workshop", (k) => k !== "tablet" && k !== "board").join()');
ok(withoutBoard === 'calendar,printer,ams,stock,purchase', `Werkstatt ohne Tablet/Tafel – aufgefüllt mit Standard: ${withoutBoard}`);
ok(run('toolbarDefault("admin", () => true).join()') === MAIN_TABS.join(), 'Admin ohne Wahl: Standard-Leiste');
ok(run('toolbarCurrent().join()') === 'tablet,board,calendar,printer,ams', 'Werkstatt-Konto ohne eigene Wahl startet mit der Vorbelegung');
ok(run('toolbarOwn = ["stock", "customers"]; toolbarCurrent().join()') === 'stock,customers', 'eigene Wahl hat Vorrang vor der Vorbelegung');
ok(run('toolbarOwn = null; toolbarCurrent().join()') === 'tablet,board,calendar,printer,ams', '„Standard wiederherstellen“ (null) → wieder Werkstatt-Vorbelegung');
// Accounts without admin right only see "Mein Konto" - the bar must be there
/** Render and wire "Mein Konto" for a role; returns whether the bar section was filled. */
function accountBar(admin) {
  const filled = [], actx = vm.createContext({
    /** Stand-in of the page: authLogout. */
    me: { name: 'w', role_label: 'Werkstatt' }, isAdmin: () => admin, esc: String, authLogout() {}, authTwoFaSection() {}, startPageSection() {},
    /** Stand-in of the page: authBindSection. */
    authBindSection() {}, authExtAccessSection() {}, toolbarAccountSection: (el) => filled.push(el.id),
    /** Stand-in of the page: addEventListener. */
    $: (sel) => (html.includes(`id="${sel.slice(1)}"`) ? { id: sel.slice(1), addEventListener() {} } : null),
  });
  vm.runInContext(lockSource() + read('auth-ui.js'), actx);
  const html = actx.authAccountSettingsHtml();
  /** Stand-in of the page: authAccountDrawUsers. */
  actx.authAccountDrawUsers = () => {};
  actx.authWireAccountSettings();
  return { section: html.includes('id="acc-bar"'), filled };
}
const own = accountBar(false), adm = accountBar(true);
ok(own.section && own.filled.join() === 'acc-bar', 'Mein Konto (ohne Admin) zeigt „Leiste unten“ und füllt sie');
ok(!adm.section && !adm.filled.length, 'Admin stellt die Leiste unter Darstellung ein, nicht unter „Mein Konto“');
ok(typeof ctx.toolbarAccountSection === 'function', 'toolbarAccountSection vorhanden');

// ---------- History: printer filter ----------
const saved = {};
const dctx = vm.createContext({
  store: { get: (k, d) => (k in saved ? JSON.parse(saved[k]) : d), set: (k, v) => { saved[k] = JSON.stringify(v); } },
  state: { printers: [{ id: 1 }, { id: 2 }] }, URLSearchParams, esc: (s) => String(s ?? ''), feat: () => true,
  fmtDate: (d) => d, fmtNum: (n) => String(n), fmtEur: (n) => `${n} €`, pagesFmtDur: () => '1 h', cssCol: (c) => c, pagesSolidColor: () => '#000',
});
vm.runInContext(read('legacy/old-names.js'), dctx);
vm.runInContext(read('prints.js'), dctx);
const d = (code) => vm.runInContext(code, dctx);
d('printsPrinterFromLink(new URLSearchParams("t=history&printer=2"))');
ok(d('printsUi.dr') === '2' && JSON.parse(saved.printsUi).dr === '2', 'Link ?printer=2 setzt den Filter und merkt ihn');
ok(new URLSearchParams(d('printsQuery({ limit: 100, offset: 100 })')).get('dr') === '2', 'Filter geht beim Weiterblättern an den Server (dr=2)');
d('printsPrinterFromLink(new URLSearchParams("printer=1;DROP"))');
ok(d('printsUi.dr') === '', 'ungültiger Wert im Link → alle Drucker');
const stats = { printers: [{ id: 1, name: 'X1C', n: 5 }, { id: 2, name: 'A1 mini', n: 3 }, { id: null, name: null, n: 1 }] };
dctx.stats = stats;
d('printsUi.dr = "2"');
ok(d('printsCheckPrinter(stats)') === false && d('printsShowPrinter') === true, 'zwei Drucker: Filter bleibt, Drucker werden gezeigt');
const chips = d('printsPrinterChipsHtml(stats)');
ok(/data-ddr=""/.test(chips) && /data-ddr="1"/.test(chips) && /data-ddr="2"[^>]*>|class="chip on" data-ddr="2"/.test(chips) && /data-ddr="none"/.test(chips),
  'Chips: Alle Drucker, je Drucker, ohne Drucker – gewählter markiert');
const line = d('printsRowHtml({ id: 7, name: "Teil", date: "2026-11-01", duration_s: 60, grams: 3, cost_total: 1, success: 1, items: [], printer_name: "A1 mini" })');
ok(line.includes('🖨 A1 mini'), 'Zeile im Verlauf nennt den Drucker');
d('printsUi.dr = "99"');
ok(d('printsCheckPrinter(stats)') === true && d('printsUi.dr') === '', 'unbekannter Drucker im Filter → zurück auf alle');
dctx.state.printers = [{ id: 1 }];
dctx.onePrinter = { printers: [{ id: 1, name: 'X1C', n: 5 }] };
d('printsUi.dr = "1"');
ok(d('printsCheckPrinter(onePrinter)') === true && d('printsShowPrinter') === false && d('printsPrinterChipsHtml(onePrinter)') === '',
  'nur ein Drucker: keine Auswahl, Filter zurückgesetzt');
ok(!d('printsRowHtml({ id: 7, name: "Teil", date: "2026-11-01", duration_s: 60, grams: 3, cost_total: 1, success: 1, items: [], printer_name: "X1C" })').includes('🖨'),
  'nur ein Drucker: kein Druckername in der Zeile');

// ---------- Printer area: one tab "Erfassen" ("Vom Drucker · Selbst erfassen") ----------
const replaced = [];
const view = { innerHTML: 'FORMULAR', insertAdjacentHTML() {} };
const button = () => ({ addEventListener() {}, dataset: {} });
const pctx = vm.createContext({
  document: { addEventListener() {} }, URLSearchParams, location: { hash: '#printer?t=record', hostname: 'layerholm' },
  history: { replaceState: (_a, _b, h) => { replaced.push(h); pctx.location.hash = h; } }, feat: () => true, viewerOnly: () => false, view: view, formModal: { open: false },
  esc: (s) => String(s ?? ''), cssCol: (c) => c, fmtDate: (d) => d, fmtNum: (n) => String(n), localIsoDate: () => '2026-11-28', pagesFmtDur: () => '1 h',
  pointerFree: () => Promise.resolve(),
  pagesTimeHhmm: () => '08:00', ICON: { trash: '🗑' }, routerSetTitle() {}, routerSetTopinfo() {}, routerPrintCounts: { record: 2, history: 1, queue: 0 },
  $: () => null, $$: () => [], api: async (_m, p) => (p === 'printfiles' ? [] : p === 'printer/jobs' ? [{ id: 1, running: true, name: 'X', plates: [] }] : null),
  setTimeout: () => 0, clearTimeout() {}, deviceMode: () => 'pc', termsShareAddress: () => '',
});
vm.runInContext(read('legacy/old-names.js'), pctx);
vm.runInContext(read('printer.js'), pctx);
const p = (code) => vm.runInContext(code, pctx);
ok(p('PRINTER_TABS.map(([, l]) => l.replace("\u00ad", "")).join()') === 'Drucker,Druck erfassen,Verlauf,Warteschlange', `Reiter: ${p('PRINTER_TABS.map(([k]) => k).join()')}`);
ok(p('printerTabFromLink(new URLSearchParams("t=neu"))') === 'record' && replaced.join() === '#printer?t=record', 'alter Link t=neu → still auf t=record');
ok(p('printerTabFromLink(new URLSearchParams("t=history"))') === 'history' && replaced.length === 1, 'andere Reiter bleiben, Adresse unverändert');
ok(p("printerTabFromLink(new URLSearchParams(\"t=record\"))") === "record", "the record tab is read from the link");
const empty = p('printerPrintStartJobsHtml(null, [])');
ok(/<span>Vom Drucker<\/span>/.test(empty) && /class="muted small capture-empty">Nichts zu erfassen/.test(empty) && !/class="empty"/.test(empty),
  'Vom Drucker leer: nur eine kurze Zeile statt großem Leer-Hinweis');
const selfEntry = p('printerPrintStartFilesHtml([], false)');
ok(/<span>Selbst erfassen<\/span>/.test(selfEntry) && selfEntry.indexOf('id="pf-upload"') < selfEntry.indexOf('Dateien im Druckordner')
  && selfEntry.indexOf('Dateien im Druckordner') < selfEntry.indexOf('id="pf-manual"'), 'Selbst erfassen: hochladen, Dateien im Druckordner, von Hand eintragen');
ok(!/Selbst erfassen/.test(p('printerPrintStartFilesHtml([], true)')), 'Kostenrechner ohne „Selbst erfassen“');
// Refresh in the background (running job): if the print form is open by now, it is left untouched
await p('printerPrintStart("save", { auto: true })');
ok(view.innerHTML === 'FORMULAR', 'Auffrischen überschreibt ein offenes Druckformular nicht');
await p('printerPrintStart("save")');
ok(/Vom Drucker[\s\S]*Selbst erfassen/.test(view.innerHTML), 'Reiter Erfassen zeigt oben „Vom Drucker“, darunter „Selbst erfassen“');
