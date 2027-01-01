// Every page and settings area can be reached

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { FEATURES } from '../../layerholm/lib/core/features.js';
import { iconHtml } from './browser-source.mjs';

// ---------- settings jump ----------
// Unit tests: jump targets into the settings (public/settings-jump.js) and all links to them in the app and server.
// Usage: node --test tests/unit/
// The browser script is a classic script – here it runs in its own vm environment with the few names it needs when
// calling jumpTarget/jumpRead (esc). Afterwards the test checks every settings jump link in the source: group
// present (grpOpen), field present (id, name, data-jump or feature switch f_<key>).

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
const PUBLIC_SETTINGS_JUMP = path.join(APP, 'public');
/** Escape HTML special characters (like esc() of the interface). @type {(s: string) => string} */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ctx = vm.createContext({ iconHtml, esc, URLSearchParams });
vm.runInContext(fs.readFileSync(path.join(PUBLIC_SETTINGS_JUMP, 'legacy/old-names.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(PUBLIC_SETTINGS_JUMP, 'settings-jump.js'), 'utf8'), ctx);
// function declarations of a classic script end up in the global object, const/let do not – we fetch the arrow function separately
const { jumpTarget: jumpTarget, jumpRead: jumpRead } = ctx;
const jumpLinkHtml = vm.runInContext('jumpLinkHtml', ctx);

/** Read a jump target from an address (like the router: the part behind "?") @param {string} hash */
const read = (hash) => jumpRead(new URLSearchParams(hash.split('?')[1] || ''));

test('jumpTarget: Gruppe, Feld und Drucker', () => {
  assert.equal(jumpTarget('printer'), '#settings?g=printer');
  assert.equal(jumpTarget('printer', 'code', 2), '#settings?g=printer&f=code&printer=2');
  assert.equal(jumpTarget('backup', 'backup-list'), '#settings?g=backup&f=backup-list');
  assert.equal(jumpTarget('power', '', null), '#settings?g=power');
});

test('jumpRead: hin und zurück', () => {
  assert.deepEqual({ ...read(jumpTarget('printer', 'code', 2)) }, { g: 'printer', f: 'code', printer: 2 });
  assert.deepEqual({ ...read(jumpTarget('notify', 'nf-form')) }, { g: 'notify', f: 'nf-form', printer: null });
  assert.deepEqual({ ...read('#settings?g=features&f=f_repair') }, { g: 'features', f: 'f_repair', printer: null });
});

test('jumpRead: ohne oder mit ungültigem Ziel', () => {
  assert.equal(jumpRead(null), null);
  assert.equal(jumpRead(undefined), null);
  assert.equal(jumpRead(/** @type {any} */ ({ type: 'click' })), null); // e.g. an event instead of a query
  assert.equal(read('#settings'), null);
  assert.equal(read('#settings?g='), null);
  assert.equal(read('#settings?g=a"b'), null); // characters that would break a CSS selector
});

test('jumpRead: Feld und Drucker werden geprüft, Drucker allein reicht', () => {
  assert.deepEqual({ ...read('#settings?g=printer&f=x"]y&printer=abc') }, { g: 'printer', f: '', printer: null });
  assert.deepEqual({ ...read('#settings?g=printer&printer=-3') }, { g: 'printer', f: '', printer: null });
  assert.deepEqual({ ...read('#settings?printer=4&f=serial') }, { g: 'printer', f: 'serial', printer: 4 });
  assert.deepEqual({ ...read('#settings?g=stock&f=loc-list&printer=1.5') }, { g: 'stock', f: 'loc-list', printer: null });
});

test('jumpLinkHtml: Text maskiert, Adresse als Link', () => {
  assert.equal(jumpLinkHtml('Einstellungen › Strom', 'power', 'pw-outlets'), '<a href="#settings?g=power&f=pw-outlets">Einstellungen › Strom</a>');
  assert.match(jumpLinkHtml('<b>', 'power'), /&lt;b&gt;/);
});

/**
 * All .js files of a folder (recursive, without vendor).
 * @param {string} dir folder
 * @returns {string[]} paths
 */
const jsFiles = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) return e.name === 'vendor' ? [] : jsFiles(p);
  return e.name.endsWith('.js') ? [p] : [];
});
const browser = jsFiles(PUBLIC_SETTINGS_JUMP).map((p) => ({ p, text: fs.readFileSync(p, 'utf8') }));
const server = [...jsFiles(path.join(APP, 'lib')), path.join(APP, 'server.js')].map((p) => ({ p, text: fs.readFileSync(p, 'utf8') }));
const all = browser.map((d) => d.text).join('\n');
const groups = new Set([...all.matchAll(/grpOpen\('([a-z0-9_-]+)'/g)].map((m) => m[1]));
const features = new Set([...fs.readFileSync(path.join(APP, 'lib', 'core', 'features.js'), 'utf8').matchAll(/key: '([a-z0-9_]+)'/g)].map((m) => m[1]));

/**
 * Is there such a field anywhere in the interface? id, name, data-jump, a feature switch (name="f_<key>") or a
 * field whose name is the first argument of a field helper (num('power_price', …)); ams-<id>/ams-p<id> arise per unit.
 * @param {string} f
 * @returns {boolean}
 */
function fieldKnown(f) {
  if (/^ams(-p?\d+)?$/.test(f)) return all.includes('data-jump="ams');
  if (f.startsWith('f_')) return features.has(f.slice(2));
  return [`id="${f}"`, `name="${f}"`, `data-jump="${f}"`, `('${f}'`].some((s) => all.includes(s));
}
/**
 * All jump targets in the source: fixed addresses and calls of jumpTarget/jumpLinkHtml with fixed values.
 * @returns {Array<{ file: string, hash: string }>}
 */
function allTargets() {
  const out = [];
  for (const { p, text } of [...browser, ...server]) {
    const file = path.relative(APP, p);
    if (file.endsWith('settings-jump.js')) continue; // examples in the comments
    for (const m of text.matchAll(/#settings\?([^'"`\s<>)]+)/g)) out.push({ file, hash: `#settings?${m[1].replace(/&amp;/g, '&').replace(/\$\{[^}]*\}/g, '1')}` });
    for (const m of text.matchAll(/jumpTarget\('([^']*)'(?:, '([^']*)')?/g)) out.push({ file, hash: jumpTarget(m[1], m[2] || '') });
    for (const m of text.matchAll(/jumpLinkHtml\('[^']*', '([^']*)'(?:, '([^']*)')?/g)) out.push({ file, hash: jumpTarget(m[1], m[2] || '') });
  }
  return out;
}

// source guard: contract between all links written anywhere in the app and the groups and fields of the settings; the reader of the link is run
test('alle Links auf die Einstellungen zeigen auf vorhandene Gruppen und Felder', () => {
  const targets = allTargets();
  assert.ok(targets.length > 80, `nur ${targets.length} Sprungziele gefunden`);
  const wrong = targets.filter(({ hash }) => {
    const z = read(hash);
    return !z || !groups.has(z.g) || (z.f && !fieldKnown(z.f));
  }).map(({ file, hash }) => `${file}: ${hash}`);
  assert.deepEqual(wrong, []);
});

test('Gruppen der Sprungziele: die wichtigsten gibt es', () => {
  for (const g of ['account', 'display', 'features', 'costs', 'printer', 'stock', 'power', 'notify', 'backup', 'storage', 'ki']) assert.ok(groups.has(g), g);
});

// ---------- settings sub heading ----------
// Settings: the row of a folded subsection takes its title from the heading text, not from the <small> hint beside it.

const source = fs.readFileSync(new URL('../../layerholm/public/settings-groups.js', import.meta.url), 'utf8');
const found = /function grpSubHeadHtml\(heading\) \{[\s\S]*?\r?\n\}/.exec(source);
// source guard: false hit. The cut-out function is run in vm below; this only reports a failed cut
assert.ok(found, 'grpSubHeadHtml is there');
const headHtml = vm.runInNewContext(`(${found[0]})`, { esc: (s) => s.replace(/</g, '&lt;') });

/** A DOM node, as far as the function reads it. @param {string} tagName @param {string} textContent */
const node = (tagName, textContent) => ({ tagName, textContent });
/** A heading with these child nodes. @param {Array<ReturnType<typeof node>>} childNodes */
const heading = (...childNodes) => ({ childNodes, children: childNodes.filter((n) => n.tagName !== '#text'), textContent: childNodes.map((n) => n.textContent).join('') });

test('text with a small hint: the text is the title, the hint stays behind it', () => {
  const html = headHtml(heading(node('#text', 'Hell oder dunkel '), node('SMALL', '(nur dieses Gerät)')));
  assert.equal(html, '<span>Hell oder dunkel <small class="muted">(nur dieses Gerät)</small></span><span class="chev">›</span>');
});

test('spans: name and count as before; plain text without children', () => {
  assert.equal(headHtml(heading(node('SPAN', 'Lagerorte'), node('SPAN', '11'))), '<span>Lagerorte</span><span class="sub-count">11</span><span class="chev">›</span>');
  assert.equal(headHtml(heading(node('#text', 'Sicherung'))), '<span>Sicherung</span><span class="chev">›</span>');
});

// source guard: forbidden markup. A heading that starts with its <small> hint would give the folded row the wrong title
test('every heading that carries a small hint has its own text in front of it', () => {
  const dir = new URL('../../layerholm/public/', import.meta.url);
  const bare = fs.readdirSync(dir).filter((f) => f.endsWith('.js'))
    .filter((f) => /(?:class="section-title"|data-sub)[^<>]*>\s*<small/.test(fs.readFileSync(new URL(f, dir), 'utf8')));
  assert.deepEqual(bare, []);
});

// ---------- hash routes ----------
// Unit test: the addresses with # (hash routes) are English now; the old German names live on as aliases (public/legacy/old-names.js,
// tests/unit/api-aliases.test.mjs). The test reads all routes from public/*.js and requires each of the ones recorded below.
// New routes may be added; removing or renaming a route makes the test fail.

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');

/** As of 22.12.2026: all hash routes (English names). */
const PINNED = ['ams', 'archive', 'board', 'analysis', 'order-mail', 'library', 'glance', 'lid', 'print', 'prints', 'printer', 'print-statistics',
  'print-tools', 'nozzles', 'goods-receipt', 'purchase', 'settings', 'settings-list', 'labels', 'compartment', 'colors', 'humidity', 'guests', 'help',
  'stocktaking', 'calendar', 'calibration', 'calculation', 'small-parts', 'costs', 'customers', 'stock', 'stock-tools', 'empty-spools', 'dunnings', 'more',
  'nfc', 'trash', 'pdfs', 'plates', 'profile', 'projects', 'log', 'calculator', 'invoices', 'repairs', 'spool', 'year-review', 'variety',
  'status', 'power', 'tablet', 'switchover', 'overhead', 'queue', 'maintenance', 'wishes', 'accessories', 'inflow'];

/**
 * Keys of a ROUTES table: names before a colon, without comments and bracket contents.
 * @param {string} body content between the curly braces
 * @returns {string[]}
 */
function keysOf(body) {
  const flat = ',' + body.replace(/\/\/[^\n]*/g, '').replace(/\([^()]*(\([^()]*\)[^()]*)*\)/g, '()');
  return [...flat.matchAll(/(?:^|[,{]\s*)'?([a-z][a-z0-9_-]*)'?\s*:/g)].map((k) => k[1]);
}

/**
 * All routes that a source text registers in ROUTES: ROUTES.x = …, ROUTES['x'] = … and the keys of ROUTES = { … } and
 * Object.assign(ROUTES, { … }).
 * @param {string} source source text of a browser file
 * @returns {string[]}
 */
function routesOf(source) {
  const names = [...source.matchAll(/\bROUTES(?:\.([a-z0-9_]+)|\['([a-z0-9_-]+)'\])\s*=(?!=)/g)].map((m) => m[1] || m[2]);
  for (const m of source.matchAll(/(?:const ROUTES = |Object\.assign\(ROUTES, )\{([\s\S]*?)\n?\}\)?;/g)) names.push(...keysOf(m[1]));
  return names;
}

/**
 * All routes of the browser files.
 * @param {string[]} sources source texts
 * @returns {Set<string>}
 */
const routesFrom = (sources) => new Set(sources.flatMap(routesOf));

/** Source texts of all public/*.js. @returns {string[]} */
const publicSources = () => fs.readdirSync(PUBLIC).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(PUBLIC, f), 'utf8'));

// source guard: link contract: printed labels and bookmarks use these route names, so none may disappear from the ROUTES registrations
test('Hash-Routen: jeder bisherige Name besteht weiter', () => {
  const found = routesFrom(publicSources());
  assert.ok(found.size >= PINNED.length, `Routen gefunden (${found.size})`);
  assert.deepEqual(PINNED.filter((r) => !found.has(r)), [], 'fehlende Routen: Link, Etikett oder Startseite führt ins Leere');
});

// source guard: saved choices of an account (own bar, start page) name these keys, so renaming a page must keep them
test('own bar and start page: every saved key still exists', () => {
  const bar = ['stock', 'ams', 'printer', 'purchase', 'library', 'projects', 'board', 'calendar', 'customers', 'invoices', 'analysis', 'costs',
    'maintenance', 'stocktaking', 'colors', 'small-parts', 'archive', 'wishes', 'waiting', 'tablet', 'help'];
  const start = ['', 'printer', 'ams', 'queue', 'print-statistics', 'board', 'glance', 'purchase', 'costs', 'analysis', 'projects', 'tablet'];
  /** The array literal of a browser file, read from its source. */
  const list = (file, name) => new Function(`return ${new RegExp(`const ${name} = (\\[[^]*?\\n\\]);`).exec(
    fs.readFileSync(path.join(PUBLIC, file), 'utf8'))[1]}`)();
  assert.deepEqual(list('tabbar.js', 'TOOLBAR_CHOICE').map(([key]) => key).sort(), [...bar].sort());
  assert.deepEqual(list('startpage.js', 'START_PAGES').map(([key]) => key), start);
});

test('Hash-Routen: Gegenprobe, eine entfernte Route wird erkannt', () => {
  const found = routesFrom(["const ROUTES = { stock: a, 'goods-receipt': b };\nObject.assign(ROUTES, { ams: c });\nROUTES.glance = d;"]);
  assert.deepEqual([...found].sort(), ['ams', 'glance', 'goods-receipt', 'stock']);
  assert.ok(PINNED.some((r) => !found.has(r)), 'der Test würde bei diesem Stand rot');
});

// ---------- navigation reach ----------
// Unit test: every page a user role may see is reachable through the navigation, in every usage kind – also the pages of features
// that somebody switched on by hand (public/more.js moreMenuGroups, public/router.js SUBNAV and MAIN_TABS, public/feature-switches.js routeOff).

/** Text of a browser file. */
const sourceReach = (n) => fs.readFileSync(path.join(PUBLIC, n), 'utf8');
/** Source from the start text up to and including the end text. */
function cut(src, start, end) {
  const a = src.indexOf(start);
  const b = src.indexOf(end, a);
  assert.ok(a >= 0 && b > a, `section „${start}“ not found`);
  return src.slice(a, b + end.length);
}

// Pages that are opened from a link, a code or a button and need no menu entry of their own
const NO_MENU = new Set([
  'more', // the menu itself
  'lid', 'compartment', 'spool', // scanned codes
  'slip', // the job slip of one project: opened from the project window or its printed QR code
  'print', 'prints', // old addresses that lead to the printer tab
  'nfc', // the NFC button in the title bar (and the search on „More“)
  'mailjob', // one job of the order mail
  'variety', // variety page, opened from a scanned code
  'print-tools', // old address of the print statistics
  'queue', // old address of the queue tab in the printer area
  'settings-list', // the full list behind a button in the settings
]);
const ADMIN_PAGES = new Set(['guests', 'log']);

/** Names of all pages the browser files register. @returns {Set<string>} */
function allPages() {
  const all = fs.readdirSync(PUBLIC).filter((f) => f.endsWith('.js')).map(sourceReach).join('\n');
  const pages = new Set([...all.matchAll(/ROUTES(?:\.([\w-]+)|\['([\w-]+)'\])\s*=/g)].map((m) => m[1] || m[2]));
  for (const m of all.matchAll(/(?:Object\.assign\(ROUTES, \{|const ROUTES = \{)([\s\S]*?)\}\);?\n/g)) {
    for (const k of m[1].matchAll(/(?:^\s*|[{,]\s*)'?([\w-]+)'?:\s*(?:render|\()/gm)) pages.add(k[1]);
  }
  return pages;
}

/**
 * Pages reachable through menu tiles, the tabs at the top of their groups and the bottom bar.
 * @param {{kind: string, userRole: string, off: Set<string>}} c
 */
function reach(c) {
  const routeFeature = Object.fromEntries(FEATURES.flatMap((f) => (f.routes || []).map((r) => [r, f.key])));
  /** As public/feature-switches.js routeOff, for one user role. @param {string} r route @returns {boolean} */
  const routeOff = (r) => (c.userRole === 'view' && ['customers', 'invoices', 'calculation', 'calculator'].includes(r)) || (c.userRole !== 'admin' && ADMIN_PAGES.has(r))
    || c.off.has(routeFeature[r]);
  const ctx = vm.createContext({ iconHtml, routeOff, featSlim: () => c.kind !== 'selling', feat: () => true, terms: (t) => t, byRole: (a, o) => (c.userRole === 'admin' ? a : o),
    labelsPagesTitle: () => 'Labels', toolbarMoreTiles: () => [], featUsageKind: () => c.kind, routerGuestsTab: () => false, usageHasReceipts: () => false });
  const more = sourceReach('more.js'), router = sourceReach('router.js');
  vm.runInContext([cut(router, 'const MAIN_TABS', '\n'), cut(router, 'const SUBNAV', '\n];'), cut(more, 'const MORE_PARTS', 'const MORE_PDFS').replace(/const MORE_PDFS$/, ''),
    cut(more, 'function moreTileText', '\n}\n'), cut(more, 'function moreLabelsText', '\n}\n'), cut(more, 'const MORE_SLIM', '// "Read NFC"'),
    'globalThis.out = { SUBNAV, MAIN_TABS, groups: moreMenuGroups(), top: moreTopTiles() };'].join('\n'), ctx);
  const { SUBNAV, MAIN_TABS, groups, top } = ctx.out;
  const found = new Set(MAIN_TABS.filter((r) => !routeOff(r)));
  const tiles = [...top, ...groups.flatMap(([, list]) => list)];
  for (const t of tiles) found.add(t[4].find((r) => !routeOff(r)));
  const tabbed = SUBNAV.filter((g) => g.items.some(([r]) => found.has(r))).flatMap((g) => g.items.map(([r]) => r));
  for (const r of tabbed.filter((x) => !routeOff(x))) found.add(r);
  return { found, routeOff };
}

/** Pages one case cannot reach, as one line for the message; empty if none. */
function lostPages(pages, c) {
  const { found, routeOff } = reach(c);
  const lost = [...pages].filter((r) => !NO_MENU.has(r) && !routeOff(r) && !found.has(r));
  return lost.length ? `${c.kind}/${c.userRole}${c.off.size ? `/${[...c.off]} off` : ''}: ${lost.join(', ')}` : '';
}

test('every page is reachable for every usage kind and user role, with all features on and with each bottom tab off', () => {
  const pages = allPages();
  assert.ok(pages.size > 30 && pages.has('glance') && pages.has('overhead') && pages.has('ams'), `pages: ${[...pages].join(', ')}`);
  const tabFeatures = FEATURES.filter((f) => (f.routes || []).some((r) => ['stock', 'ams', 'printer', 'purchase', 'library'].includes(r))).map((f) => f.key);
  const cases = ['personal', 'friends', 'selling'].flatMap((kind) => ['admin', 'workshop', 'view'].flatMap((userRole) => [null, ...tabFeatures]
    .map((off) => ({ kind, userRole, off: new Set(off ? [off] : []) }))));
  const missing = cases.map((c) => lostPages(pages, c)).filter(Boolean);
  assert.deepEqual(missing, []);
});

// ---------- links to pages that are switched off ----------
/** The page helpers with the listed pages off. */
function pagesWithOff(off, viewer = false) {
  const box = vm.createContext({ iconHtml, routeOff: (n) => off.includes(n), viewerOnly: () => viewer, FEAT_BY_ROUTE: { library: 'library', archive: 'archive' },
    jumpTarget, maintenanceFeatOn: () => false, queueTime: String, queueItemHtml: () => '', queueOrderHtml: () => '', queueUploadCardHtml: () => '', queueNeedCardHtml: () => '',
    store: { get: () => '' }, terms: (t) => t, esc, illustrationsEmptyHtml: (text) => text });
  /** Test helper read. */
  const read = (f) => fs.readFileSync(path.join(PUBLIC_SETTINGS_JUMP, f), 'utf8');
  /** One function of a file. */
  const fn = (file, start) => { const t = read(file), a = t.indexOf(start); return t.slice(a, t.indexOf('\n}', a) + 2); };
  const href = read('feature-switches.js').split(/\r?\n/).find((l) => l.startsWith('const featHref'));
  const howto = read('folds.js').split(/\r?\n/).find((l) => l.startsWith('const foldHowtoHtml'));
  vm.runInContext([href.replace('const ', 'var '), howto.replace('const ', 'var '),
    fn('feature-switches.js', 'function featPageLink'), fn('queue.js', 'function queueHtml'),
    'var queueUploadCardHtml = () => "", queueHowtoHtml = () => "";'].join('\n'), box);
  return box;
}

// source guard: false hit. The cut-out functions are run in vm; the checks read the HTML they return
test('empty queue: a page that is off is not linked, the way to switch it on is named', () => {
  const html = pagesWithOff(['library']).queueHtml([], {}, {});
  assert.doesNotMatch(html, /href="#library"/);
  assert.match(html, /Modell-Bibliothek \(ausgeschaltet, <a href="#settings\?g=features&f=f_library">hier einschalten<\/a>\)/);
  assert.match(html, /<a href="#archive">Druckarchiv<\/a>/);
});

// source guard: false hit. The cut-out functions are run in vm; the checks read what they return
test('view only gets the bare name, a link attribute to a page that is off stays empty', () => {
  const box = pagesWithOff(['library', 'costs'], true);
  assert.equal(box.featPageLink('#library', 'Modell-Bibliothek'), 'Modell-Bibliothek');
  assert.equal(box.featHref('#costs?cat=x'), '');
  assert.equal(box.featHref('#projects'), ' href="#projects"');
});

test('costing page: „Leg zuerst ein Projekt an“ only while there is none', async () => {
  const text = fs.readFileSync(path.join(PUBLIC_SETTINGS_JUMP, 'projects.js'), 'utf8'), from = text.indexOf('async function renderCalculation');
  for (const [projects, sentence] of [[[], 'Leg zuerst ein Projekt an, dann kalkuliere.'], [[{}], 'Wähle ein Projekt, dann kalkuliere.']]) {
    let shown = '';
    /** Stubs of the page. */
    const box = vm.createContext({ iconHtml, esc, featTitle: () => 'Kalkulation', featSlim: () => false, routerSetTitle() {}, routerSetTopinfo() {}, buttonEl: () => ({}),
      /** Stubs of the page. */
      inputEl: () => ({}), pagesWireSearch() {}, projectRowHtml() {}, pagesWireOnce() {}, projectEdit() {},
      /** Stubs of the page. */
      pagesPagedList: () => ({ reload: async () => {} }), api: async () => projects,
      /** Stubs of the page. */
      view: { set innerHTML(html) { shown = /<span id="calc-first">([^<]+)</.exec(html)[1]; } },
      /** Stubs of the page. */
      $: (s) => (s === '#calc-first' ? { set textContent(t) { shown = t; } } : { addEventListener() {} }) });
    vm.runInContext(`${text.slice(from, text.indexOf('\n}', from) + 2)}globalThis.run = renderCalculation;`, box);
    await box.run();
    assert.equal(shown, sentence);
  }
});

/**
 * The queue page with one entry from a print request and missing filament, built by the whole of queue.js.
 * @param {string[]} off routes that are switched off
 * @returns {string} HTML
 */
function filledQueue(off) {
  /** Stub of every helper of the page that has no say in the links. */
  const none = () => '';
  const box = vm.createContext({ iconHtml, esc, routeOff: (n) => off.includes(n), viewerOnly: () => false, FEAT_BY_ROUTE: { wishes: 'guest_wishes', purchase: 'purchasing' },
    jumpTarget, maintenanceFeatOn: none, feat: none, store: { get: none }, terms: (t) => t, cssCol: String, fmtNum: String, pagesFmtDur: none, phintLineHtml: none,
    pieceLineHtml: none,
    wishLinkHtml: none, location: { hash: '' }, ICON: none, phintButtonHtml: none, ROUTES: {}, termsPrintFolderHtml: none, foldHowtoHtml: String,
    foldBarHtml: (id, title, html) => title + html, plural: (n, one, many) => (n === 1 ? one : many) });
  const switches = fs.readFileSync(path.join(PUBLIC_SETTINGS_JUMP, 'feature-switches.js'), 'utf8');
  const link = switches.slice(switches.indexOf('function featPageLink'), switches.indexOf('\n}', switches.indexOf('function featPageLink')) + 2);
  const page = ['queue-pin.js', 'queue.js'].map((f) => fs.readFileSync(path.join(PUBLIC_SETTINGS_JUMP, f), 'utf8')).join('\n');
  vm.runInContext(`${link}\n${page}`, box);
  const entry = { id: 1, name: 'Halter', qty: 2, file: null, wish: { id: 7 }, filaments: [], printers: [], priority: 0 };
  return box.queueHtml([entry], { needs: [], items: {} }, { needs: [{ label: 'PETG Rot', need_g: 200, have_g: 50, missing_g: 150 }] });
}

// source guard: false hit. queue.js is run in vm; the checks read the HTML it returns
test('filled queue: request and shopping list are linked only while their page is on', () => {
  const on = filledQueue([]);
  assert.match(on, /Für einen <a href="#wishes">Druckwunsch<\/a>/);
  assert.match(on, /href="#purchase"><svg[^>]*><\/svg> Zum Einkaufszettel/);
  const off = filledQueue(['wishes', 'purchase']);
  assert.match(off, /Halter/);
  assert.match(off, /PETG Rot/);
  assert.match(off, /Druckwunsch \(ausgeschaltet, <a href="#settings\?g=features&f=f_guest_wishes">hier einschalten<\/a>\)/);
  assert.doesNotMatch(off, /href="#(wishes|purchase)"/);
});
