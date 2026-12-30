// Interface fixes for guests, gateway and data export

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { source, cut, guestHeadSource } from './browser-source.mjs';

// ---------- d2fix ui ----------
// Audit run 11, round 2, UI fix (ui2-1 to ui2-9 and the guest pages). Without a browser: the page functions run in a vm environment.
// Every test was red against 01a6f3f. Contrast, tap targets, wrapping, fold markers and the guest pages' buttons are measured and clicked in
// tests/ui-measure-l11-edge-test.mjs.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/**
 * Read a file in the project.
 * @param {string} part Path from the project folder
 * @returns {string}
 */
function projectFile(part) {
  return fs.readFileSync(path.join(ROOT, part), 'utf8');
}
const css = source('style.css');
// source guard: the small fixed font sizes must not come back into the drawings (the sizes on screen are computed, see the next test)
test('ui2-3: keine feste 11-px-Schrift in den Druckerzeichnungen und im Lagerwerkzeug', () => {
  assert.doesNotMatch(source('printer-drawings.js'), /<tspan font-size="11"/);
  assert.doesNotMatch(source('stock-tools.js'), /font-size="11" /);
});

test('ui2-3: die Anzeige im Drucker-Bild bleibt auch auf winzigem Bildschirm mindestens 12 px groß', () => {
  const ctx = vm.createContext({});
  for (const f of ['terms.js', 'printer-drawings.js']) vm.runInContext(source(f), ctx);
  const screen = vm.runInContext('drawingScreen', ctx);
  /** Font size of the percentage for a screen this high. @param {number} h @returns {number} */
  const size = (h) => Number(/font-size:([\d.]+)px/.exec(screen({ pct: 50, printing: true, objCol: '#f00' }, 0, 0, 40, h))[1]);
  assert.deepEqual([size(8), size(20), size(30), size(80)], [12, 12, 15, 16]);
});

/**
 * Environment for gateway-rebuild.js together with the building blocks of the settings list page.
 * @returns {any} vm environment
 */
function logEnvironment() {
  const list = source('settings-list.js');
  const ctx = vm.createContext({ esc: String, fmtDateTime: String, state: {}, window: { setTimeout }, clearTimeout });
  vm.runInContext('var jumpTarget = (g) => `#settings?g=${g}`', ctx);
  vm.runInContext(`const SETTINGS_LIST_SHORT = 5, SETTINGS_LIST_SEARCH_FROM = 10;
const SETTINGS_LIST_SOURCES = {};
${['function settingsListButtonHtml', 'function settingsListTime(', 'function settingsListCompare', 'function settingsListNumberCompare', 'function settingsListTimeSortings',
      'function settingsListNumberSorting', 'function settingsListTextSorting', 'function settingsListHeadHtml']
    .map((f) => cut(list, f)).join('\n')}`, ctx);
  vm.runInContext(source('legacy/old-names.js'), ctx);
  vm.runInContext(source('gateway-rebuild.js'), ctx);
  return ctx;
}

/**
 * A deletion log entry to try out.
 * @param {number} i
 * @returns {object}
 */
function logEntry(i) {
  const tag = String((i % 28) + 1).padStart(2, '0');
  return { id: i, time: `2026-12-${tag}T10:00:00Z`, kind: 'admin', account_no: i, gateway: { accounts: 1 }, app: null, listed: true, notice: null };
}
/**
 * Replacement for api(): remembers every query and returns an entry.
 * @param {string[]} queried "METHOD path" entries end up here
 * @returns {(m: string, p: string) => Promise<object>}
 */
function answerAndRemember(queried) {
  return (m, p) => Promise.resolve(queried.push(`${m} ${p}`) && { entries: [logEntry(1)] });
}
/**
 * Box of the deletion log with n entries.
 * @param {any} ctx Environment from logEnvironment
 * @param {number} n
 * @returns {string}
 */
function logBox(ctx, n) {
  return vm.runInContext(`rebuildLogHtml(${JSON.stringify(Array.from({ length: n }, (_, i) => logEntry(i + 1)))})`, ctx);
}

test('ui2-5: das Löschprotokoll zeigt höchstens 20 Zeilen und bietet „Alle anzeigen“ auf einer eigenen Seite', async () => {
  const ctx = logEnvironment();
  const many = logBox(ctx, 25);
  assert.match(many, /Alle anzeigen [(]25[)]/);
  assert.match(many, /href="#settings-list[?]l=deletion-log"/);
  assert.doesNotMatch(logBox(ctx, 20), /Alle anzeigen/);
  // the page fetches everything and leads back to the deadlines tab
  const sourceList = vm.runInContext("SETTINGS_LIST_SOURCES['deletion-log']", ctx);
  assert.ok(sourceList, 'Quelle deletion-log fehlt');
  assert.equal(sourceList.back, '#guests?t=deadlines');
  /** @type {string[]} */ const queried = [];
  ctx.api = answerAndRemember(queried);
  assert.equal((await sourceList.load()).length, 1);
  assert.equal(queried[0], 'GET gateway/deletion-log?all=1');
  assert.match(vm.runInContext("settingsListHeadHtml(SETTINGS_LIST_SOURCES['deletion-log'], 3)", ctx), /href="#guests[?]t=deadlines"/);
});

/**
 * Tab name in the browser with state set.
 * @param {string[]} models Model IDs of the printers
 * @param {string} choice setting multicolor_name
 * @returns {string}
 */
function tab(models, choice) {
  const ctx = vm.createContext({});
  for (const f of ['terms.js', 'printer-drawings.js']) vm.runInContext(source(f), ctx, { filename: f });
  return vm.runInContext(`state = { printers: ${JSON.stringify(models.map((model) => ({ model })))}, settings: { multicolor_name: '${choice}' } }; termsTab()`, ctx);
}

test('ui2-7: nur Prusa oder Klipper → Reiter „Fächer“; gemischt, ohne Drucker oder feste Wahl bleibt „AMS/CFS“', () => {
  assert.equal(tab(['MK4'], 'auto'), 'Fächer');
  assert.equal(tab(['MK4', 'VORON', 'COREXY'], 'auto'), 'Fächer');
  assert.equal(tab(['H2C', 'MK4'], 'auto'), 'AMS/CFS');
  assert.equal(tab(['H2C', 'K2'], 'auto'), 'AMS/CFS');
  assert.equal(tab([], 'auto'), 'AMS/CFS');
  assert.equal(tab(['MK4'], 'neutral'), 'AMS/CFS');
  assert.equal(tab(['H2C'], 'auto'), 'AMS');
  assert.equal(tab(['K2'], 'auto'), 'CFS');
  assert.equal(tab(['MK4'], 'ams'), 'AMS');
});

test('ui2-9: wer aus „Mehr“ auf eine Seite ohne eigenen Reiter kommt, bleibt auf „Mehr“', () => {
  const ctx = vm.createContext({ ROUTES: { guests: 1, library: 1, more: 1 } });
  vm.runInContext(cut(source('router.js'), 'function routerMarkTabChoose'), ctx);
  vm.runInContext("var routerActiveTabFor = function (name) { return name === 'more' ? 'more' : 'library'; };", ctx);
  /**
   * Tab that lights up after the page change.
   * @param {string} name
   * @param {string} so
   * @returns {string}
   */
  function choice(name, so) {
    return vm.runInContext(`routerMarkTabChoose('${name}', '${so}', ['stock', 'ams', 'library'])`, ctx);
  }
  assert.equal(choice('guests', 'more'), 'more'); // More › Guests
  assert.equal(choice('guests', 'library'), 'library'); // via the tabs at the top from "Models"
  assert.equal(choice('guests', ''), 'library'); // address opened directly
  assert.equal(choice('library', 'more'), 'library'); // "Models" is in the bar itself: it lights up
});

// source guard: these technical words stay off the guest pages
test('Gast-Seiten: keine Fachwörter „Abgleich“ und „Werkstatt-App räumt“', () => {
  const g = projectFile('layerholm/gateway/public/guest.js');
  assert.doesNotMatch(g, /Abgleich/);
  assert.doesNotMatch(g, /Werkstatt-App räumt/);
});

test('Gast-Seiten: nur ein gesperrtes Konto gilt als gesperrt', () => {
  const g = projectFile('layerholm/gateway/public/guest.js');
  const ctx = vm.createContext({});
  vm.runInContext(`const GUEST_CODE_FIELDS = ['code', 'error_code', 'reason'];\n${cut(g, 'function guestIsBlocked')}`, ctx);
  assert.equal(vm.runInContext("guestIsBlocked({ error: 'x', code: 'locked' })", ctx), true);
  assert.equal(vm.runInContext("guestIsBlocked({ error: 'Name oder Passwort stimmt nicht.' })", ctx), false);
});

// ---------- d3fix ui ----------
// Audit run 11, round 3, UI fix (ui3-1 to ui3-11, guest data export, login, deleting a guest). Without a browser: the page functions run in a vm
// environment. Every test was red against cee03c2. Sizes, colours, wrapping, buttons and the draft of the wish form are measured and clicked in
// tests/ui-measure-l11-edge-test.mjs.

/**
 * Read a file in the project.
 * @param {string} part Path from the project folder
 * @returns {string}
 */
const read = (part) => fs.readFileSync(path.join(ROOT, part), 'utf8');
const cssD3fix = source('style.css');

/**
 * Load the settings list modules including the deletion log in one environment.
 * @returns {any}
 */
function listsEnvironment() {
  const ctx = vm.createContext({ esc: (/** @type {unknown} */ t) => String(t), ROUTES: {}, $$: () => [], api: () => Promise.resolve([]), fmtDateTime: String,
    jumpTarget: () => '#x', $: () => null });
  vm.runInContext(read('layerholm/public/settings-list.js'), ctx);
  vm.runInContext(read('layerholm/public/legacy/old-names.js'), ctx);
  vm.runInContext(read('layerholm/public/gateway-rebuild.js'), ctx);
  return ctx;
}

test('the rebuild page names every case in which the app rebuilds by itself, and its reasons in words', () => {
  const ctx = logEnvironment();
  const page = [ctx.rebuildAreaHtml({}, [], { auto: true, reserved: { reason: 'restored' } }), ctx.rebuildSwitchHtml({})].join(' ').replace(/\s+/g, ' ');
  for (const part of ['Er läuft von selbst nach dem Zurückspielen einer Sicherung (auch beim Umzug)', 'An: nach dem Zurückspielen einer Sicherung',
    'der Gast-Zugang neu aufgesetzt wurde oder seine Daten auf einem älteren Stand sind', 'vorgemerkt: Sicherung zurückgespielt']) assert.ok(page.includes(part), part);
});

test('ui3-1: „Neueste zuerst“ stimmt auch bei gleicher Zeit (die laufende Nummer entscheidet), „Älteste zuerst“ ebenso', () => {
  const ctx = listsEnvironment();
  const q = vm.runInContext('SETTINGS_LIST_SOURCES', ctx)['deletion-log'];
  const same = '2026-12-10T10:00:00.000Z';
  const rows = [3, 15, 22, 33, 4].map((nr) => ({ id: nr, time: same, kind: 'admin', account_no: nr }));
  const filter = vm.runInContext('settingsListFilter', ctx);
  assert.deepEqual(filter(rows, q, '', 'newest').map((/** @type {any} */ r) => r.id), [33, 22, 15, 4, 3]);
  assert.deepEqual(filter(rows, q, '', 'oldest').map((/** @type {any} */ r) => r.id), [3, 4, 15, 22, 33]);
  const mixed = [{ id: 1, time: '2026-12-09T10:00:00.000Z' }, { id: 2, time: '2026-12-10 08:00:00' }, { id: 3, time: '2026-12-09T23:00:00.000Z' }];
  assert.deepEqual(filter(mixed, q, '', 'newest').map((/** @type {any} */ r) => r.id).sort(), [1, 2, 3]);
  assert.equal(filter(mixed, q, '', 'newest')[0].id, 2, 'die Zeit zählt, nicht der Text');
});

test('ui3-1: das Löschprotokoll lässt sich nach der Kontonummer als Zahl sortieren (22 vor 3)', () => {
  const ctx = listsEnvironment();
  const q = vm.runInContext('SETTINGS_LIST_SOURCES', ctx)['deletion-log'];
  const rows = [3, 22, 15].map((nr) => ({ id: nr, time: '2026-12-10T10:00:00.000Z', kind: 'admin', account_no: nr }));
  const filter = vm.runInContext('settingsListFilter', ctx);
  assert.deepEqual(filter(rows, q, '', 'nr').map((/** @type {any} */ r) => r.account_no), [22, 15, 3]);
});

test('ui3-2: das Suchfeld jeder Liste nennt die Felder, die wirklich durchsucht werden', () => {
  const ctx = listsEnvironment();
  const sources = vm.runInContext('SETTINGS_LIST_SOURCES', ctx);
  const head = vm.runInContext('settingsListHeadHtml', ctx);
  /** @type {string[]} */ const texts = [];
  for (const [name, q] of Object.entries(sources)) {
    const html = head(q, 30);
    const placeholder = /placeholder="([^"]*)"/.exec(html)?.[1] || '';
    assert.ok(placeholder, `${name}: no placeholder`);
    if (name !== 'profile') assert.doesNotMatch(placeholder, /Name, Hersteller, Text/, name);
    texts.push(placeholder);
  }
  assert.equal(new Set(texts).size, texts.length, 'jede Liste hat ihren eigenen Platzhalter');
  assert.doesNotMatch(head(sources['deletion-log'], 30), /Hersteller/, 'im Löschprotokoll gibt es keine Hersteller');
});

// source guard: no rule of the whole stylesheet may set text under 12 px; samples are measured in ui-measure-l11-edge-test.mjs
test('ui3-6: keine Schriftgröße unter 12 px im Stylesheet (außer in Zeichnungen)', () => {
  /** @type {string[]} */ const shut = [];
  cssD3fix.split('\n').forEach((line, i) => {
    if (/lv-svg|\.ph-lbl/.test(line)) return;
    for (const m of line.matchAll(/font-size: (\.[0-9]+|[0-9.]+)(rem|px|em)/g)) {
      const px = m[2] === 'px' ? Number(m[1]) : m[2] === 'rem' ? Number(m[1]) * 16 : 99; // em depends on the parent: covered in small max()
      if (px < 12) shut.push(`${i + 1}: ${m[0]}`);
    }
  });
  assert.deepEqual(shut, []);
});

// source guard: the brand name is no longer drawn into the pictures
test('ui3-6: „Bambu Lab“ steht nicht mehr in 4,6 bis 6 px in den Zeichnungen', () => {
  for (const d of ['gfx.js', 'gfx-ams.js', 'printer-drawings.js']) assert.doesNotMatch(source(d), /Bambu Lab<\/(tspan|text)>/, d);
});

// ---------- Guest page of the gateway ----------

/** Mock node with the parts of the DOM interface that gateway/public/guest.js uses. */
class FakeNode {
  /** @param {string} tag */
  constructor(tag) {
    this.tag = tag;
    this.textContent = '';
    /** @type {any[]} */ this.children = [];
    /** @type {Record<string, string>} */ this.attr = {};
  }

  /** Last child. @returns {any} */
  get lastElementChild() { return this.children.at(-1) ?? null; }

  /** Append children. @param {...any} k */
  append(...k) { this.children.push(...k); }

  /** Replace children. @param {...any} k */
  replaceChildren(...k) { this.children = k; }

  /** Set attribute. @param {string} n @param {string} v */
  setAttribute(n, v) { this.attr[n] = v; }

  /** Remove attribute. @param {string} n */
  removeAttribute(n) { delete this.attr[n]; }

  /** Listener (no effect here). */
  addEventListener() {}

  /** Focus (no effect here). */
  focus() {}
}
/**
 * New fake node.
 * @param {string} tag
 * @returns {any}
 */
const element = (tag) => new FakeNode(tag);
/**
 * All descendants.
 * @param {any} el
 * @returns {any[]}
 */
const descendants = (el) => (el.children || []).flatMap((/** @type {any} */ k) => [k, ...descendants(k)]);
/**
 * Visible text of a tree.
 * @param {any} el
 * @returns {string}
 */
const textFrom = (el) => [el.textContent || el.text || '', ...(el.children || []).map(textFrom)].join(' ');

/**
 * Load gateway/public/guest.js into a mock environment; the function supplies answers per path.
 * @param {(path: string) => { status: number, data: object }} answer
 * @returns {Promise<{ app: any, ctx: any }>}
 */
async function guestLoad(answer) {
  const app = element('main');
  const document = { getElementById: () => app, createElement: element, createTextNode: (/** @type {string} */ text) => ({ text, children: [] }), body: element('body') };
  /**
   * Fake fetch.
   * @param {string} path
   * @returns {Promise<{ status: number, text: () => Promise<string> }>}
   */
  const fetch = async (route) => ({ status: answer(route).status, text: async () => JSON.stringify(answer(route).data) });
  const ctx = vm.createContext({ document, fetch, JSON, console, URL: { createObjectURL: () => 'blob:x' }, Blob: class {}, Date, Object, Number, String, Array });
  vm.runInContext(`const GUEST_DIALECT_HEADERS = { 'X-Guest-Dialect': 'en2' };
${guestHeadSource()}${read('layerholm/gateway/public/privacy-text.js')}
${read('layerholm/gateway/public/guest.js')}`, ctx);
  await new Promise((r) => setTimeout(r, 20));
  return { app, ctx };
}
/** Answer "not logged in". @returns {{ status: number, data: object }} */
const loggedOut = () => ({ status: 200, data: { signed_in: false } });

test('g32: das Code-Feld der Anmeldung ist ohne Fachwörter erklärt', async () => {
  const { app } = await guestLoad(loggedOut);
  const text = textFrom(app);
  assert.doesNotMatch(text, /Authenticator-App oder Ersatzcode/);
  assert.match(text, /Sicherheitscode \(nur, wenn du die Zwei-Faktor-Anmeldung eingerichtet hast\)/);
  assert.match(text, /Hast du die Zwei-Faktor-Anmeldung nie eingerichtet, lass das Feld leer/);
});

test('g40: endet eine laufende Sitzung, erklärt die Anmeldeseite einmal, was passiert sein kann (auch Sperre)', async () => {
  const { app, ctx } = await guestLoad(loggedOut);
  assert.doesNotMatch(textFrom(app), /Du bist abgemeldet/, 'beim normalen Start kein Hinweis');
  await vm.runInContext('guestExpired()', ctx);
  const hint = descendants(app).find((e) => e.attr.role === 'status');
  assert.ok(hint, 'Hinweis mit role=status');
  assert.match(hint.textContent, /Du bist abgemeldet[\s\S]*gesperrt/);
  await vm.runInContext('guestLogin()', ctx);
  assert.doesNotMatch(textFrom(app), /Du bist abgemeldet/, 'nur einmal');
});

test('g17: „Meine Daten“ zeigt die Auskunft als lesbare Seite mit Zeiten in Klartext; die Datei bleibt als Zusatz', async () => {
  const account = { name: 'Anna', status: 'active', account_created_at: 1796872113, permanent: false, has_strong_password: true, two_factor: false, recovery_codes: 0, new_field_at:
    1796872113 };
  const wish = { title: 'Dose', state: 'received', messages: [], appointment: { day: '2026-12-24', time: '16:30' } };
  const log = [{ time: '2026-12-09T10:00:00.000Z', kind: 'login_ok', address: '10.0.0.1' }];
  const responsible = { workshop: 'Werkstatt Lindenhof', contact: 'a@b.de' };
  const gateway = { account: account, invitations: [{ name: 'Anna', active: 1, used_at: null }], sessions: [{ created_at: 1796872113, outside: true }], wishes: [wish],
    login_log: log, failed_attempts_counted: 2, note: 'Teil der Pforte.' };
  const info = { kind: 'Auskunft nach Art. 15 DSGVO (Gast-Zugang)', created: '2026-12-10T10:00:00.000Z', responsible, retention: { delete_days: 30, ip_days: 7 },
    gateway, note: 'Die App kennt mehr.' };
  const { app, ctx } = await guestLoad(loggedOut);
  vm.runInContext('guestInfoPage', ctx)(info, element('p'));
  const text = textFrom(app);
  assert.doesNotMatch(text, /1796872113/, 'keine Unix-Sekunden');
  assert.match(text, /Dezember 2026/);
  assert.doesNotMatch(text, /account_created_at|two_factor|has_strong_password|new_field_at/, 'keine Schlüsselwörter');
  assert.match(text, /Zwei-Faktor-Anmeldung eingerichtet[\s\S]*Nein/);
  assert.match(text, /New field[\s\S]*Dezember 2026/, 'auch unbekannte Felder werden lesbar gezeigt');
  assert.match(text, /Link noch nutzbar\s+Ja/, 'die 1 der Datenbank heißt Ja');
  assert.match(text, /30 Tage/); assert.match(text, /24\. Dezember 2026/);
  assert.match(text, /Anmeldung(?!_ok)/);
  assert.doesNotMatch(text, /login_ok/);
  const buttons = descendants(app).filter((e) => e.tag === 'button').map((e) => e.textContent);
  assert.ok(buttons.includes('Als Datei speichern') && buttons.includes('Zurück'), buttons.join('|'));
});

// ---------- Delete guest (a72) ----------

test('a72: auf dem Wunsch eines gelöschten Gasts gibt es kein Nachrichtenfeld mit „Senden“ mehr', () => {
  const q = source('print-wishes.js');
  const head = ['const WISH_DELETED_NAME', 'const WISH_GUEST_REMOVE_TEXT', 'const WISH_QUESTION_AFTER'].map((a) => q.slice(q.indexOf(a), q.indexOf('\n', q.indexOf(a)))).join('\n');
  const ctx = vm.createContext({ me: { id: 1 }, WISH_OPEN: ['new'], esc: String });
  vm.runInContext(`${head}\n${q.slice(q.indexOf('const wishGuestRemove'), q.indexOf('\n', q.indexOf('const wishGuestRemove')))}\n${cut(q, 'function wishWriteHtml')}`, ctx);
  const write = vm.runInContext('wishWriteHtml', ctx);
  const way = write({ id: 5, user_id: null, user_name: 'gelöschter Gast', status: 'accepted' });
  assert.doesNotMatch(way, /Senden|<form|<textarea/);
  assert.match(way, /Der Gast ist gelöscht/);
  assert.match(write({ id: 6, user_id: 9, user_name: 'Anna', status: 'accepted' }), /Senden/, 'Gegenprobe: normaler Gast');
  assert.match(write({ id: 7, user_id: null, user_name: 'Wunschlink-Besucher', status: 'new' }), /Senden/, 'Gegenprobe: Wunsch-Link');
});

// ---------- Re-check np-3: guest data export of the gateway tidied up ----------

/** Data export as the gateway builds it (real function), with all kinds of fields. @returns {Promise<Record<string, any>>} */
async function realInfo() {
  const { guestInfo } = await import('../../layerholm/gateway/lib/info-guest.js');
  const t = 1796872113;
  const raw = { account: { name: 'Anna', status: 'active', account_created_at: t, last_login: t, expires_at: t + 86400,
      permanent: false, has_strong_password: true, two_factor: false, recovery_codes: 0 },
    invitations: [{ name: 'Anna', valid_until: t, account_expires_at: t, active: 1, permanent: 0, used_at: t }],
    sessions: [{ created_at: t, last_seen: t, valid_until: t, outside: 1, mfa: 0 }],
    wishes: [{ ref: 'abc', title: 'Dose', link: null, material: 'PLA', note: 'n', purpose: 'z', wanted_by: null, state: 'received',
      colors: [{ hex: '#ff0000', quantity: 1 }], quantity: 1,
      catalog_answers: null, suggestion: null, parts_done: 0, parts_total: 1, pickup_hint: null, ready_for_pickup_at: t,
      appointment: { day: '2026-12-24', time: '16:30', sender: 'workshop', state: 'open' },
      account_created_at: t, changed_at: t, messages: [{ sender: 'guest', text: 'hi', created_at: t }],
      files: [{ name: 'a.stl', kind: 'model', size_bytes: 10, scan_status: 'clean', app_status: 'open', generated_at: t, picked_up_at: t }],
      finished_print_photo: { mime_type: 'jpg', size_bytes: 5, generated_at: t } }],
    loose_files: [{ name: 'b.stl', kind: 'model', size_bytes: 3, scan_status: 'skipped', generated_at: t }],
    login_log: [{ time: t, kind: 'login_ok', address: '10.0.0.1' }], failed_attempts_counted: 0, open_events: 0, note: 'x' };
  return guestInfo({ raw, workshop: 'Werkstatt Lindenhof', contact: 'a@b.de', deleteDays: 30, ipDays: 7, zone: 'Europe/Berlin', nowSec: t });
}

test('np-3: jede Zeit steht auf der Seite nur einmal, lesbar (nicht zusätzlich als „… lesbar“ und als ISO-Text)', async () => {
  const { app, ctx } = await guestLoad(loggedOut);
  vm.runInContext('guestInfoPage', ctx)(await realInfo(), element('p'));
  const text = textFrom(app);
  assert.doesNotMatch(text, /lesbar/i, 'keine Beschriftung „… lesbar“');
  assert.doesNotMatch(text, /\d{4}-\d\d-\d\dT/, 'keine ISO-Zeit');
  const created = descendants(app).filter((e) => e.tag === 'dt' && e.textContent === 'Angelegt am');
  assert.ok(created.length >= 1);
  const account = descendants(app).find((e) => e.tag === 'dt' && e.textContent === 'Angelegt am');
  const dl = descendants(app).find((e) => e.tag === 'dl' && (e.children || []).includes(account));
  assert.equal(dl.children.filter((/** @type {any} */ k) => k.tag === 'dt' && k.textContent === 'Angelegt am').length, 1, 'je Angabe eine Zeit');
  assert.match(textFrom(dl.children[dl.children.indexOf(account) + 1]), /^\s*10\.12\.2026/);
});

/**
 * Collect keys of the data export for which the page has no label of its own.
 * @param {any} w
 * @param {string} parent
 * @param {Record<string, string>} names
 * @param {Set<string>} missing
 * @returns {void}
 */
function keyWithoutNames(w, parent, names, missing) {
  if (Array.isArray(w)) { for (const e of w) keyWithoutNames(e, parent, names, missing); return; }
  if (!w || typeof w !== 'object') return;
  for (const [k, v] of Object.entries(w)) {
    if (!k.endsWith('_readable') && k !== 'created' && !Object.hasOwn(names, k) && parent !== 'retention') missing.add(k);
    keyWithoutNames(v, k, names, missing);
  }
}

test('np-3: alle Beschriftungen mit Umlaut, kein „Empfaenger“, „aussen“ oder „Erstellt“-Doppelung; Frist mit „nach 30 Tagen“', async () => {
  const { app, ctx } = await guestLoad(loggedOut);
  const info = await realInfo();
  vm.runInContext('guestInfoPage', ctx)(info, element('p'));
  const text = textFrom(app);
  assert.doesNotMatch(text, /Empfaenger|aussen|ausserhalb|Groesse|Pruefung|gueltig|laeuft|loesch|wuensche|geaendert|_/i);
  assert.match(text, /Wer deine Daten bekommt/);
  assert.match(text, /Von außerhalb des Heimnetzes/);
  assert.doesNotMatch(text, /Erstellt/, 'Zeit der Erstellung steht schon im Satz „Stand: …“');
  assert.doesNotMatch(text, /nach 30 Tage(?!n)/);
  assert.doesNotMatch(text, /Löschung eines abgelaufenen Kontos/, 'die Frist steht im Satz, nicht noch einmal als Zahl');
  assert.doesNotMatch(text, /nur die Zahl/);
  // every field the gateway delivers has a label of its own (otherwise it would fall back to the key)
  const missing = new Set();
  keyWithoutNames(info, '', vm.runInContext('GUEST_REPORT_NAMES', ctx), missing);
  assert.deepEqual([...missing], [], 'Schlüssel ohne Beschriftung');
});

test('np-3: der Text für ?format=text hat Umlaute und beginnt jede Zeile groß', async () => {
  const { infoText } = await import('../../layerholm/gateway/lib/info-guest.js');
  const text = infoText(await realInfo());
  assert.doesNotMatch(text, /Empfaenger|ausserhalb|groesse|pruefung|\bgueltig/i);
  assert.match(text, /Größe in Byte/);
  assert.match(text, /^ {6}Von außerhalb des Heimnetzes: Ja$/m);
});

test('np-3: steht die Frist nur als Zahl da, heißt es „nach 30 Tagen“', async () => {
  const { app, ctx } = await guestLoad(loggedOut);
  vm.runInContext('guestInfoPage', ctx)({ kind: 'x', retention: { delete_days: 30, ip_days: 7 }, gateway: {} }, element('p'));
  const text = textFrom(app);
  assert.match(text, /nach 30 Tagen/);
  assert.doesNotMatch(text, /nach 30 Tage(?!n)/);
  assert.match(text, /7 Tage/);
});
