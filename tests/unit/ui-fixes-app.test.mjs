// Interface of app and guest pages: display functions and wording

import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { createGuestApi } from '../../layerholm/gateway/lib/guest-api.js';
import { source, cut } from './browser-source.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { draftTools, source as sourceL11Integration } from './l11-integration.helpers.mjs';
import { DELETE_TEXT } from '../../layerholm/lib/guests/guest-data.js';

// ---------- l11 ui ----------
// Audit run 11, agent UI: display functions of the app and the guest gateway (without a browser, via vm). Every test was red against cb36c8b.
// Colours and the pages themselves are checked in tests/ui-measure-l11-edge-test.mjs.

test('fmtBytes: kleine Dateien als KB, nicht als „0 MB“', () => {
  const f = new vm.Script(`${source('basics.js').match(/const BYTES_PER_GB[^\n]*\n/)[0]}const BYTES_MB_COMMA_UNDER = 10 * BYTES_PER_MB;
    ${cut(source('basics.js'), 'const fmtBytes = (b) =>').replace(/;;$/, ';')}fmtBytes`).runInNewContext({
    fmtNum: Number.prototype.toFixed.call.bind(Number.prototype.toFixed) });
  assert.equal(f(300 * 1024), '300\u00a0KB');
  assert.equal(f(100), '1\u00a0KB');
  assert.equal(f(0), '0\u00a0KB');
  assert.equal(f(5 * 1048576).slice(-3), '\u00a0MB');
});

test('Löschprotokoll: Zähler übersetzt, Mehrzahl richtig, kein Rohschlüssel', () => {
  const t = source('gateway-rebuild.js');
  const text = `${t.match(/const REBUILD_COUNTER = \{[\s\S]*?\};/)[0]}\n${cut(t, 'function rebuildCounterText')}\nrebuildCounterText`;
  const f = vm.runInNewContext(text, { legacyValue: (_kind, v) => v });
  assert.equal(f({ wishes: 2, accounts: 1, messages: 0 }), '2 Wünsche · 1 Konto');
  assert.equal(f({ wishes_deleted: 3 }), '3 Wünsche gelöscht');
  assert.doesNotMatch(f({ something_new: 2 }), /_/);
  assert.equal(f(null), 'nicht beteiligt');
});

test('Gäste-Seite: der Zustand „Löschung ausstehend“ steht in Worten, nicht als Schlüssel', () => {
  const ctx = vm.createContext({ esc: String, ROUTES: {}, state: { settings: {} }, ICON: { trash: '' }, $: () => null, $$: () => [], guestResetNote: () => '' });
  vm.runInContext(source('gateway-guests.js'), ctx);
  const html = vm.runInContext('guestAdminRowHtml', ctx)({ user_id: 1, name: 'Anna', state: 'deletion_pending' }, { connected: true });
  assert.match(html, /<span class="pill empty">Löschung ausstehend<\/span>/);
  assert.doesNotMatch(html, /deletion_pending/);
});

/**
 * Status and body of a page of the gateway.
 * @param {ReturnType<typeof createGuestApi>} api
 * @param {string} url
 * @returns {Promise<{ status: number, body: string }>}
 */
async function gatewayPage(api, url) {
  const out = { status: 0, body: '' };
  /** Nothing to record. @returns {void} */
  function none() {}
  /** Keep the status. @param {number} status @returns {void} */
  function writeHead(status) { out.status = status; }
  /** Keep the body. @param {any} text @returns {void} */
  function end(text) { out.body = String(text || ''); }
  const res = { setHeader: none, getHeader: none, writeHead, end };
  await api.handleRequest({ method: 'GET', url, headers: {}, socket: { remoteAddress: '127.0.0.1' } }, res, url);
  return out;
}

test('Gast-Pforte: Datenschutzseite und die Skripte für Kopf und Datenschutztext werden ausgeliefert', async () => {
  const api = createGuestApi({ db: openDb(':memory:'), config: {}, accounts: {}, sessions: {} });
  for (const [url, mark] of [['/privacy', /<html/i], ['/guest-head.js', /function guestHeadBuild/], ['/privacy-text.js', /function privacyShort/]]) {
    const r = await gatewayPage(api, String(url));
    assert.equal(r.status, 200, String(url));
    assert.match(r.body, /** @type {RegExp} */ (mark), String(url));
  }
});

// source guard: the old invitation form of the app is gone; the setup assistant's gateway fields are clicked in the browser test
test('Gäste nur über die Pforte: kein Einladungsformular in der App', () => {
  const t = source('invitations.js');
  assert.doesNotMatch(t, /einlPforteAktiv|einlAnlegen|[/]api[/]einladungen/, 'der alte Einladungsweg der App ist weg');
});

// ---------- l11r ui ----------
// Audit run 11, residual fixes, agent RU: UI (without a browser, via vm). Every test was red against 867a72e.
// Sizes, colours, layout and the clicks behind them are measured at 375 and 1280 px in tests/ui-measure-l11-edge-test.mjs.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Read a file in the project. @param {string} part path starting from the project folder @returns {string} */
function read(part) { return fs.readFileSync(path.join(ROOT, part), 'utf8'); }

/**
 * Environment for the refresh-planning function: timers are only counted, redraws are counted along.
 * @param {unknown} focus element holding the focus (or null)
 * @returns {{ ctx: any, planned: Function[], counter: { drawn: number } }}
 */
function pnEnvironment(focusCalls) {
  const t = source('gateway-rebuild.js');
  const planned = /** @type {Function[]} */ ([]);
  const counter = { drawn: 0 };
  /** Remember the timer. @param {Function} f @returns {number} */
  function remember(f) { planned.push(f); return planned.length; }
  /** Count redraws along. @returns {Promise<void>} */
  function draw() { counter.drawn += 1; return Promise.resolve(); }
  /** Is the box still on the page? @returns {boolean} */
  function withValue() { return true; }
  const ctx = { window: { setTimeout: remember }, clearTimeout: Object, document: { body: { contains: withValue }, activeElement: focusCalls }, rebuildArea: draw };
  vm.createContext(ctx);
  vm.runInContext(`${t.match(/const REBUILD_REFRESH_MS = \d+;/)[0]}
let rebuildTimer = 0;
${cut(t, 'function rebuildScheduleRefresh')}`, ctx);
  return { ctx, planned, counter };
}

test('l11-a10: Der Reiter „Fristen und Löschungen“ frischt sich auf, solange eine Löschung aussteht', () => {
  const { ctx, planned } = pnEnvironment(null);
  const plane = vm.runInContext('rebuildScheduleRefresh', ctx);
  const box = { contains: () => false };
  plane(box, { deletions_open: [{ user_id: 1 }] });
  assert.equal(planned.length, 1, 'mit ausstehender Löschung: ein Zeitgeber');
  plane(box, { deletions_open: [] });
  plane(box, {});
  assert.equal(planned.length, 1, 'Gegenprobe: ohne ausstehende Löschung kein weiterer Zeitgeber');
});

test('l11-a10: rebuildArea plant die Auffrischung mit dem Stand, den die App liefert', async () => {
  const status = { deletions_open: [{ user_id: 1 }] };
  /** @type {any[]} */ const planned = [];
  const answers = { 'gateway/status': status, 'gateway/deletion-log': { entries: [] } };
  /** Answer of the app for this path. @param {string} _m @param {string} p @returns {Promise<any>} */
  async function api(_m, p) { return answers[p] || {}; }
  /** Remember what would be planned. @param {any} box @param {any} s @returns {void} */
  function rebuildScheduleRefresh(box, s) { planned.push([box, s]); }
  /** Allow everything. @returns {boolean} */
  function yes() { return true; }
  /** The area's markup is not under test. @returns {string} */
  function rebuildAreaHtml() { return '<p>x</p>'; }
  /** Nothing to wire. @returns {void} */
  function rebuildWire() {}
  const ctx = vm.createContext({ feat: yes, isAdmin: yes, rebuildAreaHtml, rebuildWire, api, rebuildScheduleRefresh });
  vm.runInContext(cut(source('gateway-rebuild.js'), 'async function rebuildArea'), ctx);
  const box = { innerHTML: '' };
  await vm.runInContext('rebuildArea', ctx)(box);
  assert.equal(box.innerHTML, '<p>x</p>');
  assert.equal(planned.length, 1);
  assert.ok(planned[0][0] === box && planned[0][1] === status);
});

test('l11-a10: Wer im Bereich tippt, wird beim Auffrischen nicht überschrieben', () => {
  const input = {};
  const { ctx, planned, counter } = pnEnvironment(input);
  const plane = vm.runInContext('rebuildScheduleRefresh', ctx);
  plane({ contains: (/** @type {unknown} */ e) => e === input }, { deletions_open: [{}] });
  planned[0]();
  assert.equal(counter.drawn, 0, 'Fokus im Bereich: nicht neu zeichnen');
  assert.equal(planned.length, 2, 'stattdessen später wieder versuchen');
  plane({ contains: () => false }, { deletions_open: [{}] });
  planned[2]();
  assert.equal(counter.drawn, 1, 'Gegenprobe: ohne Fokus im Bereich wird neu gezeichnet');
});

// source guard: the help text and the setup assistant name the page "Gäste" as the way to invite; the "More" tile is read in the browser test
test('l11-b2: Hilfe und Assistent nennen die Seite Gäste als Einladungsweg', () => {
  const help = ['help-data.js', 'help-faq-1.js', 'help-faq-2.js'].map(source).join('\n');
  const i = help.indexOf('Wie lade ich Freunde ein');
  assert.match(help.slice(i, i + 900), /Über die Seite <b>Gäste<[/]b>/);
  assert.doesNotMatch(source('setup.js'), /Mehr › Druckwünsche/, 'Assistent verweist auf die richtige Kachel');
});

// source guard: the type check covers exactly the scripts the gateway pages load (tsconfig and type-check.mjs)
test('j11-10: Typ- und Namensprüfung erfassen die Gast-Seiten der Pforte', async () => {
  const names = await import(pathToFileURL(path.join(ROOT, 'tools', 'global-names.mjs')).href);
  const pages = names.collectGateway();
  assert.deepEqual(pages.map((s) => s.page), ['closed.html', 'guest.html', 'invitation.html', 'legal.html', 'not-found.html', 'privacy.html', 'reset.html']);
  assert.equal(pages.find((s) => s.page === 'guest.html').files.length, 9);
  for (const s of pages) assert.deepEqual(names.duplicate(s.files), [], `${s.page}: keine doppelten Namen`);
  for (const s of pages) assert.deepEqual(names.prefixWarnings(s.files), [], `${s.page}: Präfixe stimmen`);
  // Control check: a duplicate name on one page is detected
  const copy = pages[1].files.map((d) => ({ ...d }));
  copy.push({ ...copy[copy.length - 1], file: 'second.js' });
  assert.ok(names.duplicate(copy).length > 0);
  const config = JSON.parse(read('tools/type-check/tsconfig.gateway-guest.json'));
  const inConfig = config.files.filter((/** @type {string} */ f) => f.endsWith('.js')).map((/** @type {string} */ f) => path.basename(f)).sort();
  const inHtml = [...new Set(pages.flatMap((s) => s.files.map((d) => path.basename(d.file))))].sort();
  assert.deepEqual(inConfig, inHtml, 'tsconfig.gateway-guest.json enthält genau die Skripte der Seiten');
  assert.match(read('tools/type-check.mjs'), /tsconfig\.gateway-guest\.json/);
});

test('Bezeichnung „Fächer“ folgt dem Gerät: AMS bei Bambu, CFS bei Creality, sonst Fächer', () => {
  const ctx = vm.createContext({ state: { printers: [], settings: { multicolor_name: 'auto' } } });
  for (const f of ['terms.js', 'printer-drawings.js']) vm.runInContext(read(`layerholm/public/${f}`), ctx);
  /** Name for these printers and this choice. @param {string[]} models @param {string} choice @returns {string} */
  const name = (models, choice) => {
    ctx.state = { printers: models.map((model) => ({ model })), settings: { multicolor_name: choice } };
    return vm.runInContext('termsCompartments()', ctx);
  };
  assert.equal(name(['H2C'], 'auto'), 'AMS');
  assert.equal(name(['K2PLUS'], 'auto'), 'CFS');
  assert.equal(name([], 'auto'), 'Fächer');
  assert.equal(name(['H2C', 'K2PLUS'], 'auto'), 'Fächer');
  assert.equal(name(['VORON'], 'auto'), 'Fächer');
  assert.equal(name(['VORON'], 'ams'), 'AMS', 'feste Wahl gilt');
  // source guard: the old help title is gone
  assert.doesNotMatch(['help-data.js', 'help-faq-1.js', 'help-faq-2.js'].map((n) => read(`layerholm/public/${n}`)).join('\n'), /title: 'Fächer live und Belegung'/);
});

/**
 * Load the settings list module in an environment (helper functions from outside are dummies).
 * @returns {any} browser context with the names from settings-list.js
 */
function listsEnvironment() {
  const ctx = vm.createContext({ esc: (/** @type {unknown} */ t) => String(t), ROUTES: {}, $$: () => [], api: () => Promise.resolve([]) });
  vm.runInContext(read('layerholm/public/settings-list.js'), ctx);
  return ctx;
}

test('Einstellungen: lange Listen zeigen nur die neuesten 5 und den Knopf „Alle anzeigen (n)“', () => {
  const ctx = listsEnvironment();
  const rows = Array.from({ length: 12 }, (_, i) => ({ id: i }));
  const html = vm.runInContext('settingsListShortHtml', ctx)('scale', rows, (/** @type {any} */ r) => `<i>${r.id}</i>`);
  assert.equal((html.match(/<i>/g) || []).length, 5);
  assert.match(html, /Alle anzeigen \(12\)/);
  assert.match(html, /href="#settings-list\?l=scale"/);
  const short = vm.runInContext('settingsListShortHtml', ctx)('scale', rows.slice(0, 5), (/** @type {any} */ r) => `<i>${r.id}</i>`);
  assert.doesNotMatch(short, /Alle anzeigen/, 'Gegenprobe: bei höchstens 5 Einträgen kein Knopf');
  assert.ok(vm.runInContext('SETTINGS_LIST_SOURCES', ctx).scale && vm.runInContext('ROUTES', ctx)['settings-list'], 'Seite ist angemeldet');
});

test('Einstellungen: die ganze Liste führt zurück auf die Seite, von der sie kommt', () => {
  const ctx = listsEnvironment();
  vm.runInContext("var jumpTarget = (g) => '#settings?g=' + g", ctx);
  const head = vm.runInContext('settingsListHeadHtml', ctx);
  const sources = vm.runInContext('SETTINGS_LIST_SOURCES', ctx);
  assert.match(head(sources.scale, 8), new RegExp(`href="#settings\\?g=${sources.scale.group}">`));
  assert.match(head({ ...sources.scale, back: '#guests?t=deadlines' }, 8), /href="#guests\?t=deadlines">/);
});

test('Einstellungen: ganze Liste lässt sich sortieren und durchsuchen', () => {
  const ctx = listsEnvironment();
  const q = vm.runInContext('SETTINGS_LIST_SOURCES', ctx).scale;
  const rows = [{ ts: '2026-12-01 10:00:00', grams: 500, color: 'Rot' }, { ts: '2026-12-03 10:00:00', grams: 900, color: 'Blau' },
    { ts: '2026-12-02 10:00:00', grams: 700, color: 'Grün' }];
  const filter = vm.runInContext('settingsListFilter', ctx);
  assert.deepEqual(filter(rows, q, '', 'newest').map((/** @type {any} */ r) => r.grams), [900, 700, 500]);
  assert.deepEqual(filter(rows, q, '', 'oldest').map((/** @type {any} */ r) => r.grams), [500, 700, 900]);
  assert.deepEqual(filter(rows, q, '', 'weight').map((/** @type {any} */ r) => r.grams), [900, 700, 500]);
  assert.deepEqual(filter(rows, q, 'grün', 'newest').map((/** @type {any} */ r) => r.grams), [700]);
});

test('Einstellungen: „Alle anzeigen“ bei der Waage holt bis zu 500 Messungen (scale/log?limit=500)', async () => {
  /** @type {string[]} */
  const callLog = [];
  /** Remember the call and return an empty list. @param {string} m @param {string} way @returns {Promise<any[]>} */
  function api(m, way) { callLog.push(`${m} ${way}`); return Promise.resolve([]); }
  const ctx = vm.createContext({ esc: (/** @type {unknown} */ t) => String(t), ROUTES: {}, $: () => [], api });
  vm.runInContext(read('layerholm/public/settings-list.js'), ctx);
  await vm.runInContext('SETTINGS_LIST_SOURCES', ctx).scale.load();
  assert.deepEqual(callLog, ['GET scale/log?limit=500']);
  const callsProfile = callLog.length;
  await vm.runInContext('SETTINGS_LIST_SOURCES', ctx).profile.load();
  assert.equal(callLog[callsProfile], 'GET profiles', 'Gegenprobe: andere Listen unverändert');
});

test('Gäste: abgelehnte Stände (j11-13) stehen als Hinweis in der Liste, ohne Ablehnung nichts', () => {
  const ctx = vm.createContext({ esc: String, ROUTES: {}, state: { settings: {} }, jumpTarget: () => '#x', $: () => null, $$: () => [] });
  vm.runInContext(read('layerholm/public/gateway-guests.js'), ctx);
  const html = vm.runInContext('guestAdminRejectedHtml', ctx);
  assert.match(html({ state_rejected: 2 }), /Stand von 2 Wünschen abgelehnt/);
  assert.match(html({ state_rejected: 1 }), /Stand von 1 Wunsch abgelehnt/);
  assert.equal(html({ state_rejected: 0 }), '', 'Gegenprobe: keine Ablehnung, kein Hinweis');
  assert.equal(html({}), '');
});

// ---------- l11 integration ----------
// Audit run 11, merge: what was missing between LOGIC and UI. Both tests were red on the merged state before this commit.

/** Shape that the gateway accepts (gateway/lib/wish-input.js) */
const FORM = /^[0-9a-f]{8,32}$/;

test('Wunschformular schickt je Formular eine zufällige request_id mit, beim Ändern nicht (a11b-5)', () => {
  const { f, storage } = draftTools();
  const a = f.empty(), b = f.empty();
  assert.match(a.request_id, FORM);
  assert.notEqual(a.request_id, b.request_id, 'jedes Formular eine eigene Kennung');
  assert.equal(f.payload({ ...a, title: 'Vase' }).request_id, a.request_id, 'neuer Wunsch: Kennung im Körper');
  assert.equal(f.payload({ ...a, ref: 'w1', title: 'Vase' }).request_id, undefined, 'Ändern: Kennung fehlt');
  storage.guestWishDraft = JSON.stringify({ ...a, title: 'Vase' });
  assert.equal(f.read().request_id, a.request_id, 'Entwurf nach Neuladen behält die Kennung');
  storage.guestWishDraft = JSON.stringify({ title: 'Vase', colors: [], request_id: '<b>' });
  assert.match(f.read().request_id, FORM, 'kaputte Kennung wird ersetzt');
});

// source guard: three texts (gateway page, privacy notice, DELETE_TEXT) must promise the same
test('Löschtexte: Konto-Bereich der Pforte, Datenschutz 6a und DELETE_TEXT sagen dasselbe', () => {
  const app = vm.runInNewContext(`${cut(sourceL11Integration('guest.js'), 'function guestDeleteTextApp')}\nguestDeleteTextApp`, {});
  const ds = sourceL11Integration('privacy-text.js');
  for (const piece of ['alles von dir', 'auch angenommene', 'ohne deinen Namen und ohne deine Dateien']) {
    assert.ok(app(true).includes(piece), `Konto-Bereich: ${piece}`);
    assert.ok(ds.includes(piece), `Datenschutz 6a: ${piece}`);
  }
  assert.ok(DELETE_TEXT.includes('alles von dir') && DELETE_TEXT.includes('auch angenommene') && DELETE_TEXT.includes('ohne deinen Namen und ohne deine Dateien'));
  assert.ok(!/gesperrt/.test(DELETE_TEXT), 'DELETE_TEXT verspricht keine Sperre, die bei nicht erreichbarer Pforte nicht gilt');
  assert.ok(app(false).includes('bleibt dort') && ds.includes('bleibt in der App'), '6b: App löscht nicht mit');
});

test('a draft stored under the former key with today\'s field names is taken over', () => {
  const { f, storage } = draftTools(true);
  const a = { ...f.empty(), title: 'Vase' };
  storage.gp_draft = JSON.stringify(a);
  assert.equal(f.read().request_id, a.request_id);
});

// ---------- archive download ----------
// Round 11, G7: archive card with a "Herunterladen" (download) button (link to archive/download?id=<print ID>). Control check: red against the old state.

const ctx = vm.createContext({ esc: (/** @type {any} */ s) => String(s).replace(/"/g, '&quot;') });
vm.runInContext(cut(source('print-archive.js'), 'function archiveFileHtml'), ctx);
/**
 * Button row of a card.
 * @param {object} g group from archive
 * @returns {string}
 */
const html = (g) => vm.runInContext(`archiveFileHtml(${JSON.stringify(g)})`, ctx);

test('druckbare Datei: Verweis nur mit der Archiv-ID, kein Dateiname, kein Hinweis', () => {
  const h = html({ file: 'Halter.3mf', sliced: true, last_id: 42 });
  assert.match(h, /<a class="btn sm" href="\/api\/archive\/download\?id=42" download/);
  assert.doesNotMatch(h, /href="[^"]*Halter/);
  assert.doesNotMatch(h, /nicht druckbar/);
});

test('Vorschau-Kopie: Herunterladen bleibt, dazu der Hinweis „nicht druckbar“', () => {
  const h = html({ file: 'v.gcode', sliced: false, last_id: 7 });
  assert.match(h, /archive\/download\?id=7/);
  assert.match(h, /nicht druckbar/);
});

test('Gegenprobe: ohne archivierte Datei kein Herunterladen', () => {
  const h = html({ file: null, sliced: false, last_id: 9 });
  assert.doesNotMatch(h, /download/);
  assert.match(h, /nicht archiviert/);
});

test('die ID wird kodiert, auch wenn der Server Unsinn lieferte', () => {
  assert.match(html({ file: 'a.3mf', sliced: true, last_id: '1&x=<' }), /id=1%26x%3D%3C"/);
});

// ---------- history purpose ----------
// Words about selling in the history only with "Ich verkaufe"; a print that is already marked as sale stays readable.
// Control: before, every account saw "Verkauf (mit Marge)" in the dialog of every print.

const prints = source('prints.js');

/** The purpose field as built for one print. @param {boolean} slim not selling @param {boolean} sale print marked as sale @returns {string} */
function field(slim, sale) {
  const ctx = vm.createContext({ featSlim: Boolean.bind(null, slim) });
  vm.runInContext(cut(prints, 'function printsPurposeFieldHtml'), ctx);
  return ctx.printsPurposeFieldHtml({ sale });
}

test('without selling: no sales words, the print stays private', () => {
  assert.doesNotMatch(field(true, false), /Verkauf|Marge/);
  assert.match(field(true, false), /name="sale" value="0"/);
});

test('an older sale stays readable, and selling shows the choice', () => {
  assert.match(field(true, true), /value="1" selected>Verkauf/);
  assert.match(field(false, false), /Verkauf \(mit Marge\)/);
});
