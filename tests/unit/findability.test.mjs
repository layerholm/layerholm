// Finding things: the help search knows the words people type, and the "More" page shows only what fits the use of the app.
// Run: node --test tests/unit/findability.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import '../helpers.mjs';
import { FEATURES } from '../../layerholm/lib/core/features.js';
import { cut, loadScripts, source } from './browser-source.mjs';

/** The help page with all its questions, without a page around it. @param {unknown[]} groups tiles of the "More" page @returns {any} */
const helpPage = (groups) => loadScripts(['search-words.js', 'terms.js', 'help-data.js', 'help-faq-1.js', 'help-faq-2.js', 'help.js'], {
  MORE_GROUPS: groups, ROUTES: {}, state: { units: [], printers: [] }, document: { getElementById: () => null }, feat: () => true, routeOff: () => false,
  esc: (t) => t, iconHtml: (name) => name, termsTab: () => 'AMS', termsName: () => 'AMS', terms: (t) => t,
});
const help = helpPage([]);
/** Titles of the question hits. @param {string} query @returns {string[]} */
const questions = (query) => help.helpSearch(query)?.faq.map((f) => f.q) ?? [];

test('a hyphen word is found written together', () => {
  assert.ok(questions('Notfallknopf').includes('Gibt es einen Notfall-Knopf?'));
  assert.ok(help.searchMatches('Der Notfall-Knopf für alle', 'notfallknopf alle'));
  assert.ok(!help.searchMatches('Der Notfall-Knopf für alle', 'notfallknopf morgen'));
});

test('the answer about updates names the button that asks right away', () => {
  const answer = help.helpSearch('Wie spiele ich ein Update ein?')?.faq.find((f) => f.q === 'Wie spiele ich ein Update ein?')?.a ?? '';
  assert.match(answer, /Mehr › Status &amp; Updates<\/i> im Bereich <i>Updates.*Jetzt prüfen/);
});

/**
 * The text a tile of the "More" page gets.
 * @param {{ usage: string, on: string[], receipts?: boolean, guestData?: boolean }} world
 * @returns {(href: string) => any[]}
 */
function tiles({ usage, on, receipts = false, guestData = false }) {
  const more = source('more.js');
  const ctx = vm.createContext({
    feat: (k) => on.includes(k), routeOff: () => false, featUsageKind: () => usage, usageHasReceipts: () => receipts, terms: (t) => t,
    routerGuestsTab: () => on.includes('guest_gateway') || guestData, MORE_PARTS: {}, labelsPagesTitle: () => 'Etiketten',
  });
  const parts = more.slice(more.indexOf('const MORE_PARTS'), more.indexOf('/**\n * The settings tile'));
  vm.runInContext(`${parts.replace(/^const /gm, 'var ')}\n${cut(more, 'function moreTileText')}`, ctx);
  return (href) => ctx.moreTileText([href, '', 'Titel', 'Text', ['x']]);
}

test('a page is found by the name it had before', () => {
  const more = source('more.js');
  const list = more.slice(more.indexOf('const MORE_GROUPS'));
  const groups = vm.runInNewContext(`${list.slice(0, list.indexOf('\n];') + 3).replace('const ', 'var ')}; MORE_GROUPS`, { moreSettingsTile: () => ['#settings', '', '', '', ''] });
  const app = helpPage(groups);
  /** Addresses of the page hits. @param {string} query @returns {string[]} */
  const found = (query) => app.helpSearch(query)?.pages.map((p) => p.go) ?? [];
  const wanted = [['Wareneingang', '#goods-receipt'], ['Zulauf', '#inflow'], ['Auf einen Blick', '#glance'], ['Auswertung', '#analysis'], ['Umsteigen', '#switchover'],
    ['Gast-Pforte', '#guests']];
  for (const [before, go] of wanted) assert.ok(found(before).includes(go), `${before} finds ${go}`);
  // source guard: the function list searches these words; its page needs the whole app state
  assert.match(source('search-words.js'), /guest_gateway: 'gast-pforte/);
});

test('the new page names and one sentence at the hard words', () => {
  assert.equal(FEATURES.find((f) => f.key === 'hotends')?.title, 'Düsen & Hotends');
  assert.equal(FEATURES.find((f) => f.key === 'evaluation')?.title, 'Ausgaben & Verbrauch');
  // source guard: the page sets its title while loading the whole stock
  assert.match(source('nozzles.js'), /routerSetTitle\('Düsen & Hotends'\)/);
  // source guard: form texts built from the whole app state
  assert.match(source('stock-basics.js'), /Nummer der Herstellungsreihe.*[^]*High Flow lässt mehr Material durch/);
  // source guard: the same for the data sheet of a variety
  assert.match(source('sort-edit.js'), /Der K-Wert gleicht den Druck[^]*Eine Sorte ist Hersteller, Material und Farbe\./);
});

test('without invoices there is no dunning tile', () => {
  assert.deepEqual([...tiles({ usage: 'personal', on: ['dunning'] })('#invoices')[4]], []);
  assert.equal(tiles({ usage: 'personal', on: ['dunning'], receipts: true })('#invoices')[2], 'Mahnungen');
  assert.equal(tiles({ usage: 'selling', on: ['dunning', 'invoicing'] })('#invoices')[2], 'Titel'); // both parts on: the tile stays as it is
});

test('"Only for me" hides the guests tile until guests can exist', () => {
  /** Routes of the guests tile. */
  const routes = (world) => [...tiles(world)('#guests')[4]];
  assert.deepEqual(routes({ usage: 'personal', on: [] }), []);
  assert.deepEqual(routes({ usage: 'friends', on: [] }), ['x']);
  assert.deepEqual(routes({ usage: 'personal', on: ['wishes'] }), ['x']);
  assert.deepEqual(routes({ usage: 'personal', on: ['guest_gateway'] }), ['x']);
  assert.deepEqual(routes({ usage: 'personal', on: [], guestData: true }), ['x']);
});

test('the printer page tells an admin where the off switch is set up', () => {
  /** The area below the printer card. */
  const box = (on, admin, live) => loadScripts(['printer-power.js'], { feat: () => on, isAdmin: () => admin, esc: (t) => t,
    jumpLinkHtml: (text, g, f) => `<a href="#settings?g=${g}&f=${f}">${text}</a>` }).ppowBoxHtml({ id: 1, name: 'X' }, live);
  assert.match(box(false, true, null), /g=power&f=f_power_button">Vom Handy ausschalten\? Einrichten ›/);
  assert.equal(box(false, false, null), '');
  assert.equal(box(true, true, null), '');
  assert.match(box(true, true, { power: null }), /ppow-box/);
});

test('the printer page shows only the nozzle entered for this printer', () => {
  const state = { hotends: [{ id: 1, status: 'installed', printer_id: 2, size: 0.6 }, { id: 2, status: 'stock', printer_id: 1, size: 0.2 }] };
  const ctx = vm.createContext({ state, esc: (t) => t, nozzlesSpec: (h) => `${h.size} mm`, nozzlesHotendSlot: () => '', nozzlesSwapButtonHtml: () => '[Wechseln]' });
  vm.runInContext(cut(source('nozzles.js'), 'function nozzlesTileHtml'), ctx);
  assert.equal(ctx.nozzlesTileHtml({ id: 1 }, 2), '');
  assert.match(ctx.nozzlesTileHtml({ id: 2 }, 2), /von dir eingetragen.*0\.6 mm.*\[Wechseln\]/);
});

test('the search offers only the buttons and switches this account may use', () => {
  /** Addresses the search knows for a role. */
  const addresses = (userRole) => loadScripts(['search-words.js', 'settings-jump.js', 'help-targets.js'], { feat: () => true, routeOff: () => false,
    isAdmin: () => userRole === 'admin', viewerOnly: () => userRole === 'view', featTitle: (k) => k,
    FEAT_INFOS: [{ key: 'emergency_stop', title: 'Notfall-Knopf' }] }).helpTargetList().map((x) => x.go);
  assert.ok(addresses('admin').includes('#settings?g=power&f=f_emergency_stop'));
  assert.ok(addresses('admin').includes('#status?t=updates&f=st-update-check'));
  // the tools of the roll list that only read are for "Nur ansehen" too; "Werkstatt" has all of them
  // the view of this device and the own account are for every role
  const own = ['#settings?g=display&f=theme', '#settings?g=account'];
  assert.equal(addresses('view').filter((g) => !g.startsWith('#printer')).join(), ['#stock?do=space', '#stock?do=mix', ...own].join());
  assert.ok(addresses('workshop').every((g) => g.startsWith('#printer?t=live&f=') || g.startsWith('#stock?') || own.includes(g)));
});

/** The search as an admin sees it: the addresses of the targets shown above the hits. @returns {(query: string) => string[]} */
function everydayTargets() {
  const search = loadScripts(['search-words.js', 'terms.js', 'help-data.js', 'help-faq-1.js', 'help-faq-2.js', 'help.js', 'settings-jump.js', 'help-targets.js'], {
    MORE_GROUPS: [], ROUTES: {}, state: { units: [], printers: [] }, document: { getElementById: () => null }, feat: () => true, routeOff: () => false,
    isAdmin: () => true, viewerOnly: () => false, featTitle: (k) => k, FEAT_INFOS: FEATURES, iconHtml: (name) => name,
    esc: (t) => t, termsTab: () => 'AMS', termsName: () => 'AMS', terms: (t) => t });
  return (query) => [...search.helpResultsHtml(search.helpSearch(query), query).split('Fragen &amp; Antworten')[0].matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
}

test('everyday words lead straight to their place, also when the rest of the search only finds parts', () => {
  const targets = everydayTargets();
  const wanted = { '#settings?g=display&f=theme': ['Dunkelmodus', 'Dark Mode', 'Nachtmodus', 'dunkles Design'],
    '#settings?g=backup': ['Sicherung', 'Backup', 'Daten sichern', 'Excel'],
    '#settings?g=account': ['Passwort', 'Kennwort', 'Abmelden', 'Benutzer'], '#settings?g=stock&f=loc-add': ['Lagerort', 'Regal'],
    '#settings?g=printer': ['Drucker hinzufügen', 'Drucker anlegen', 'Drucker löschen'], '#settings?g=invoice': ['Steuernummer', 'Mehrwertsteuer', 'IBAN', 'Absender'],
    '#settings?g=power&f=power_price': ['Stromkosten', 'Strompreis'], '#settings?g=time': ['Uhrzeit'], '#stock?f=add-single': ['Neue Spule', 'Rolle hinzufügen', 'Restgewicht'] };
  for (const [go, words] of Object.entries(wanted)) for (const word of words) assert.ok(targets(word).includes(go), `${word} -> ${go}`);
});

test('an everyday sentence with a verb at the end or an inflected adjective finds its button', () => {
  const targets = everydayTargets();
  const wanted = {
    '#settings?g=display&f=theme': ['dunkle Ansicht', 'dunklen Modus einschalten', 'helle Ansicht', 'Dunkelmodus aktivieren', 'dunkles Design einstellen'],
    '#settings?g=backup': ['Sicherung machen', 'eine Sicherung erstellen', 'ich will ein Backup machen'],
    '#settings?g=account': ['Passwort ändern', 'neues Passwort setzen', 'mein Kennwort wechseln'],
    '#settings?g=printer': ['einen neuen Drucker anlegen', 'Drucker verbinden', 'neuen Drucker einrichten'],
    '#settings?g=power&f=power_price': ['Strompreis ändern', 'Stromkosten eintragen'],
    '#stock?f=add-single': ['neue Rolle anlegen', 'eine Rolle erfassen'],
    '#settings?g=stock&f=loc-add': ['neues Regal anlegen'],
    '#settings?g=time': ['Zeitzone umstellen', 'Uhrzeit ändern'],
    '#settings?g=invoice': ['Steuernummer eintragen'],
    '#stock?do=mix': ['Farbe mischen'],
  };
  const missed = Object.entries(wanted).flatMap(([go, sentences]) => sentences.filter((s) => !targets(s).includes(go)).map((s) => `${s} -> ${go}`));
  assert.deepEqual(missed, []);
});

/** Switches with nothing to set up and no button of their own elsewhere: they work where their data already is. */
const NOTHING_ELSEWHERE = new Set([
  'offer_accept work_steps',
  'invoice_stock market_sales',
  'color_mixer spool_photo stocktake qr usb_scanner barcode_rotate label_number sealed airtight drying_log empty_spools empty_forecast color_charts',
  'calibration small_parts accessories product_stock labels humidity hotends plates length_meters lot lent leftovers color_search storage_rules spool_moves profile_gaps',
  'profile_mapping sort_compare tidy_hints undo learn_empty_weight material_guide material_traits merge_partial ams ams_auto ams_manual ams_import printing ams_overview',
  'archive layer_preview queue queue_order printer_pick hotend_detect queue_schedule next_print reprint_missing printer_timeline spool_enough material_check',
  'plate_question part_traceback maintenance maintenance_hint repairs purchase_receipts license_hint gallery history_photo printer_relocate tab_progress',
  'print_hints print_rating model_history print_profile maintenance_links spare_parts spool_swap solar_printing error_help hide_hms illustrations',
  'part_label cfs_debit wishlist goods_receipt order_mail mail_share unpack_scan shipments price_history projects calculator overview waiting_list',
  'what_costs expense_share progress parts_list delivery_date job_slip pickup_reminder board board_selection wish_dates wish_progress calendar',
  'guest_link customers quotation quote_photos dunning yearly_list costs evaluation year_review month_review badges print_stats per_person',
  'printer_compare waste failure_stats tg_file hueforge report_issue scaling_tool companion offline wish_multicolor network_search quick_search',
  'skip_objects piece_texts fume_hint',
].join(' ').split(' '));

test('every switch with its setup elsewhere links to it: a new switch must be decided', () => {
  const missing = FEATURES.filter((f) => !f.settingsJump && !f.pageJump && !NOTHING_ELSEWHERE.has(f.key)).map((f) => f.key);
  assert.equal(missing.join(' '), '', 'add a link in lib/core/features.js (SETTINGS_PLACES, PAGE_PLACES) or list the switch in NOTHING_ELSEWHERE');
  assert.equal([...NOTHING_ELSEWHERE].filter((k) => !FEATURES.some((f) => f.key === k)).join(' '), '');
});

test('a window never has two buttons that only close it', () => {
  const forms = source('forms.js');
  const ctx = vm.createContext({ esc: (t) => t, ICON: {} });
  const words = forms.slice(forms.indexOf('const FORM_CLOSING_WORDS'), forms.indexOf('const FORM_RECORD_TITLES'));
  vm.runInContext(`${cut(forms, 'function formAppModalHtml')}\n${words.replace(/^const /gm, 'var ')}`, ctx);
  /** The labels of the buttons in the foot of a window. */
  const buttons = (submit, cancel) => [...ctx.formAppModalHtml('T', '', false, submit, cancel).split('m-foot')[1].matchAll(/<button[^>]*>([^<]*)</g)].map((m) => m[1]);
  assert.deepEqual(buttons('Schließen', 'Zurück'), ['Schließen']); // sticker of a printer, workshop tablet
  assert.deepEqual(buttons('Zurück', 'Schließen'), ['Schließen', 'Zurück']); // here "Zurück" does something else
});

test('the search leads to the purchase receipt of the printer: Combo, Kaufbeleg, AMS Preis', () => {
  const app = loadScripts(['search-words.js', 'terms.js', 'help.js', 'help-targets.js'], {
    FEAT_INFOS: [], isAdmin: () => true, feat: () => true, viewerOnly: () => false, routeOff: () => false, esc: (t) => t, state: { units: [], printers: [] },
    document: { getElementById: () => null }, terms: (t) => t, MORE_GROUPS: [], ROUTES: {},
  });
  for (const query of ['combo', 'kaufbeleg', 'ams preis']) {
    const words = app.helpQueryWords(query);
    const hits = app.helpRank(app.helpTargetList(), words, words.length).map((h) => h.go);
    assert.ok(hits.includes('#settings?g=printer&f=purchase-receipt'), `${query}: ${hits.join(' ')}`);
  }
});
