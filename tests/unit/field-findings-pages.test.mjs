// Field test findings (L13): pages drawn in a sandbox – what a guest and the person who runs the app read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const APP = path.join(import.meta.dirname, '..', '..', 'layerholm');
/** Text of a program file. @param {string} rel @returns {string} */
const read = (rel) => fs.readFileSync(path.join(APP, rel), 'utf8');

/** A stand-in that always answers the same. @param {any} [value] @returns {() => any} */
const stub = (value) => function () { return value; };

/**
 * Minimal stand-in for an element: tag, text, attributes and children.
 * @param {string} tag
 * @param {string} [text]
 * @returns {any}
 */
function mk(tag, text = '') {
  const node = { tag, textContent: text, kids: /** @type {any[]} */ ([]), attrs: /** @type {any} */ ({}), dataset: {}, style: {}, hidden: false,
    addEventListener: stub(), next: /** @type {any} */ (null) };
  Object.assign(node, {
    /** Add children. @param {any[]} k @returns {void} */
    append(...k) { node.kids.push(...k); },
    /** Replace the children. @param {any[]} k @returns {void} */
    replaceChildren(...k) { node.kids = k; },
    /** Set an attribute. @param {string} k @param {string} v @returns {void} */
    setAttribute(k, v) { node.attrs[k] = v; },
  });
  return node;
}
/** All texts of an element and its children. @param {any} node @returns {string} */
const allText = (node) => `${node.textContent} ${node.kids.map(allText).join(' ')}`;

/** Load one function of a script, up to the next top-level one. @param {string} rel @param {string} name @returns {string} */
function functionText(rel, name) {
  const source = read(rel);
  const at = source.indexOf(`function ${name}(`);
  return source.slice(at, source.indexOf('\n}\n', at) + 2);
}

/** The hint under the file field of the guest page. @param {boolean} photos whether guests may send photos @returns {string} */
function fileHint(photos) {
  const ctx = vm.createContext({ guestOpt: { files: { enabled: true, max_mb: 5 } }, guestE: {}, guestImagesOn: stub(photos), guestEl: mk,
    guestErrorField: stub(mk('p')), guestFileRow: stub('') });
  vm.runInContext(functionText('gateway/public/guest-file.js', 'guestFileCard'), ctx);
  return allText(ctx.guestFileCard());
}
test('L13-5: die Seite sagt nur dann, dass Fotos nicht gehen, wenn sie wirklich nicht gehen', () => {
  assert.doesNotMatch(fileHint(true), /Fotos/, 'Fotos sind an: kein Satz dazu');
  assert.match(fileHint(false), /Fotos lassen sich noch nicht schicken/);
});

test('L13-6: ein Farbkreis steht nur bei bekannter Farbe', () => {
  const ctx = vm.createContext({ guestEl: mk });
  vm.runInContext(functionText('gateway/public/guest-new.js', 'guestColorSelection'), ctx);
  /** Number of parts of one colour choice. */
  const swatches = (/** @type {string|null} */ hex) => ctx.guestColorSelection({ name: 'Rot', hex }, 0, false).kids.length;
  assert.equal(swatches(null), 2, 'ohne Code: nur Haken und Name');
  assert.equal(swatches('#cc0605'), 3, 'mit Code: Haken, Kreis, Name');
});

test('Gast-Passwort: bei jeder Regel steht, ob sie Pflicht ist', async () => {
  for (const all of [false, true]) {
    const pw = Object.assign(mk('input'), { value: '' });
    const rules = [{ text: 'mindestens 12 Zeichen', ok: false, required: true }, { text: 'eine Zahl', ok: false, required: all }];
    const ctx = vm.createContext({ guestEl: mk,
      INVITATION_RULE_WAIT_MS: 0, clearTimeout, setTimeout,
      invitationSend: stub(Promise.resolve({ status: 200, data: { rules, needs_all: all } })) });
    const parts = ['invitationRulesShort', 'invitationRuleLine', 'invitationRulesBlock', 'invitationRulesLive'];
    vm.runInContext(parts.map((n) => functionText('gateway/public/invitation.js', n)).join(''), ctx);
    const out = ctx.invitationRulesBlock(), [, note, fold] = out.block.kids, list = fold.kids[1];
    ctx.invitationRulesLive(out, pw, 'Anna');
    await new Promise((done) => setTimeout(done, 5));
    assert.equal(list.kids[0].textContent, 'mindestens 12 Zeichen (Pflicht)');
    assert.equal(list.kids[1].textContent, `eine Zahl (${all ? 'Pflicht' : 'empfohlen'})`);
    assert.equal(!note.hidden && /Von unterwegs musst du alle Punkte/.test(note.textContent), all);
  }
});

/**
 * The tiles of "More" for a set of switched-off features.
 * @param {string[]} off
 * @returns {{ text: (href: string) => string, routes: (href: string) => string[] }}
 */
function tiles(off) {
  const ctx = vm.createContext({ ROUTES: {}, terms: String, featSlim: stub(false), labelsPagesTitle: stub('NFC'), byRole: (/** @type {string} */ admin) => admin,
    feat: (/** @type {string} */ k) => !off.includes(k), routeOff: stub(false) });
  const source = read('public/more.js');
  vm.runInContext(source.slice(source.indexOf('const MORE_PARTS'), source.indexOf('// the four booklets as PDF')), ctx);
  vm.runInContext(functionText('public/more.js', 'moreTileText') + functionText('public/more.js', 'moreLabelsText'), ctx);
  /** The tile as it is drawn. */
  const tile = (/** @type {string} */ href) => vm.runInContext(`moreTileText(MORE_MENU.flatMap((g) => g[1]).find((t) => t[0] === '${href}'))`, ctx);
  /** Title and text. @param {string} href @returns {string} */
  const text = (href) => `${tile(href)[2]} ${tile(href)[3]}`;
  /** Pages behind the tile. @param {string} href @returns {string[]} */
  const routes = (href) => tile(href)[4];
  return { text, routes };
}
test('L13-17: abgeschaltete Funktionen stehen nicht mehr in den Kacheltexten', () => {
  const off = tiles(['calibration', 'humidity', 'calendar', 'repairs', 'dunning', 'costs', 'qr']);
  assert.doesNotMatch(off.text('#colors'), /Kalibrier/);
  assert.equal(off.text('#stocktaking'), 'Inventur Lagerort durchzählen');
  assert.doesNotMatch(off.text('#board'), /Kalender/);
  assert.equal(off.text('#maintenance'), 'Wartung Intervalle, Protokoll');
  assert.doesNotMatch(off.text('#invoices'), /Mahn/);
  assert.doesNotMatch(off.text('#analysis'), /Kosten/);
  assert.doesNotMatch(off.text('#labels'), /QR/);
  const none = tiles(['leftovers', 'color_search', 'sort_compare', 'tidy_hints', 'price_history', 'lent', 'material_guide', 'color_mixer']);
  assert.equal(none.text('#stock-tools'), 'Lager-Werkzeuge Platz', 'the space overview of the roll list has no switch, the tile keeps it');
  assert.match(tiles([]).text('#board'), /Tafel & Kalender/, 'alles an: Text wie bisher');
});

test('L13-17: „Waage selbst bauen“ geht erst, wenn jemand die Waage abschaltet', () => {
  const cfg = {};
  const ctx = vm.createContext({ FEAT_BY_ROUTE: {}, FEAT_VIEWER_OFF: new Set(), FEAT_ADMIN_ROUTES: new Set(),
    isAdmin: stub(true), viewerOnly: stub(false), areaPageOff: stub(false),
    feat: stub(true), featUiCfg: stub(cfg) });
  vm.runInContext(functionText('public/feature-switches.js', 'routeOff'), ctx);
  assert.equal(ctx.routeOff('scale-kit'), false, 'ab Werk aus, aber nicht abgeschaltet');
  Object.assign(cfg, { features: { scale: false } });
  assert.equal(ctx.routeOff('scale-kit'), true);
});

test('L13-16: ohne Pforte steht in einfachen Worten der eine Schritt zur eigenen Installation, der Rest ist eingeklappt', () => {
  const ctx = vm.createContext({ ROUTES: {}, esc: String });
  const source = read('public/gateway-guests.js');
  vm.runInContext(source.slice(source.indexOf('/** The one step'), source.indexOf('/**\n * Show the instructions and wire up')), ctx);
  // everyday words in the open part, commands and file names only folded away
  for (const [platform, own, technical] of [['Windows', /Setup noch einmal/, /Setup noch einmal/], ['Docker', /Docker-Einrichtung/, /docker-compose/],
    ['Linux', /auf dem Layerholm läuft/, /systemctl/], ['Home Assistant', /in den Optionen/, /guest_proxy/]]) {
    const html = ctx.guestAdminWithoutGatewayHtml({ enabled: true }, platform);
    const [open, folded] = html.split('<details');
    assert.match(open, /** @type {RegExp} */ (own));
    assert.doesNotMatch(open, /GATEWAY_|<code>|systemctl|docker-compose|HTTPS|Proxy|Port/);
    if (platform !== 'Windows') assert.match(folded, /** @type {RegExp} */ (technical));
    assert.match(folded, /GATEWAY_URL/);
  }
});

/**
 * Run the start-up question "what is new?".
 * @param {{ seen: string|null, sinceInstall: number|null }} state
 * @returns {Promise<string[]>} titles shown
 */
async function news({ seen, sinceInstall }) {
  const entries = [{ title: 'C', operators_only: true }, { title: 'B' }, { title: 'A' }];
  const shown = /** @type {string[]} */ ([]);
  const ctx = vm.createContext({ api: stub(Promise.resolve({ entries, new_since_install: sinceInstall })), state: { spools: [{}] }, STATUS_WHATS_NEW_MAX_ENTRIES: 3,
    store: { get: (/** @type {string} */ k) => (k === 'seenChangelog' ? seen : false), set: stub() }, statusMarkChangelogSeen: stub(),
    statusShowWhatsNew: (/** @type {boolean} */ _a, /** @type {any[]} */ only) => shown.push(...only.map((e) => e.title)) });
  vm.runInContext(`async ${functionText('public/status.js', 'statusMaybeWhatsNew')}`, ctx);
  await ctx.statusMaybeWhatsNew();
  return shown;
}
test('L13-14: nach der Installation nichts Altes, auch auf einem zweiten Gerät; Betreiber-Einträge nie von selbst', async () => {
  assert.deepEqual(await news({ seen: null, sinceInstall: 0 }), [], 'frische Installation, neues Gerät');
  assert.deepEqual(await news({ seen: null, sinceInstall: 2 }), ['B'], 'nach einem Update: der neue Eintrag, nicht der für Betreiber');
  assert.deepEqual(await news({ seen: 'A', sinceInstall: 2 }), ['B']);
  assert.deepEqual(await news({ seen: 'B', sinceInstall: 3 }), [], 'nur ein Betreiber-Eintrag ist neu');
});

test('n3: without the files the scale page names both ways a clone lacks them, not only Docker', () => {
  const html = vm.runInNewContext(`${functionText('public/scale-kit.js', 'scaleKitMissingHtml')}\nscaleKitMissingHtml()`, { SCALE_KIT_REPO_URL: '' });
  assert.match(html, /Klon[\s\S]*install\.sh[\s\S]*Docker-Image/);
});

test('h1: without a known home network, lifting the emergency lock promises no sign-in from the home network', () => {
  const source = read('public/gateway-emergency.js');
  const code = source.slice(source.indexOf('const EMERGENCY_QUESTION_LIFT ='), source.indexOf('\n', source.indexOf("kommt kein Gast herein.');")));
  const question = vm.runInNewContext(`${code}\nEMERGENCY_QUESTION_LIFT_NO_HOME`, {});
  assert.match(question, /Solange er aus ist, kommt kein Gast herein/);
  assert.doesNotMatch(question, /im Heimnetz wieder anmelden/);
  assert.match(question, /Einladungen von vorher gelten nicht mehr/, 'the rest of the question stays');
});
