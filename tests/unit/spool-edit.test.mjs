// Spools: booking, card, QR lid and weight choice

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { spoolCharge, remainingSave, restRound } from '../../layerholm/lib/inventory/spool-booking.js';
import vm from 'node:vm';
import { source, cut, loadScripts, iconHtml } from './browser-source.mjs';
import { parseQrLink } from '../../layerholm/lib/util/qr-link.js';
import { lastWeighing } from '../../layerholm/lib/http/routes-stock.js';

// ---------- spool book ----------
// Charge a spool – one rule for all paths (concept Dec 1, F1, lib/inventory/spool-booking.js): remainder to 0.01 g, never below 0, a new spool
// becomes opened on the day of the first consumption. Before, Spoolman sync and trash rounded to whole grams.
// Call: node --test tests/unit/

const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'lib');

/**
 * Database with one spool.
 * @param {string} status
 * @param {number|null} rest
 * @returns {{ db: DatabaseSync, role: () => any }}
 */
function withSpool(status, rest) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE spools (id INTEGER PRIMARY KEY, status TEXT, remaining_g REAL, opened_at TEXT); CREATE TABLE usage_log (spool_id INTEGER, source TEXT)');
  db.prepare('INSERT INTO spools (id, status, remaining_g, opened_at) VALUES (1, ?, ?, NULL)').run(status, rest);
  return { db, role: () => db.prepare('SELECT * FROM spools WHERE id = 1').get() };
}

test('kleine Mengen auf 0,01 g – der Rest driftet nicht (0,4 g zehnmal = 4 g, 0,04 g fünfmal = 0,2 g)', () => {
  const { db, role: spool } = withSpool('opened', 500);
  for (let i = 0; i < 10; i++) spoolCharge(db, spool(), 0.4, spool().remaining_g, '2026-12-01');
  assert.equal(spool().remaining_g, 496);
  assert.equal(spoolCharge(db, spool(), 0.26, spool().remaining_g, '2026-12-01'), 495.74);
  assert.equal(spool().remaining_g, 495.74);
  for (let i = 0; i < 5; i++) spoolCharge(db, spool(), 0.04, spool().remaining_g, '2026-12-01');
  assert.equal(spool().remaining_g, 495.54, 'F9b-07: Kleinstmengen unter 0,05 g gehen nicht verloren');
});

test('neue Rolle: angebrochen am Tag des Verbrauchs; nie unter 0; unbekannter Rest bleibt unbekannt', () => {
  const a = withSpool('new', null);
  assert.equal(spoolCharge(a.db, a.role(), 12.34, 1000, '2026-11-30'), 987.66);
  assert.deepEqual({ ...a.role() }, { id: 1, status: 'opened', remaining_g: 987.66, opened_at: '2026-11-30' });
  const b = withSpool('opened', 5);
  assert.equal(spoolCharge(b.db, b.role(), 20, 5, '2026-12-01'), 0);
  assert.equal(b.role().remaining_g, 0);
  const c = withSpool('opened', null);
  assert.equal(spoolCharge(c.db, c.role(), 20, null, '2026-12-01'), null);
  remainingSave(c.db, c.role(), 123.456, '2026-12-01');
  assert.equal(c.role().remaining_g, 123.46);
  assert.equal(restRound(0.005), 0.01);
});

// source guard: forbidden pattern. A booking way with its own UPDATE or rounding would keep other grams; the shared functions are run in the tests above
test('alle Wege, die eine Rolle belasten, nutzen lib/inventory/spool-booking.js – kein eigenes Runden auf ganze Gramm', () => {
  for (const file of ['printing/prints-capture.js', 'printing/prints-rebooking.js', 'core/fallback-role.js', 'inventory/spoolman.js', 'db/trash.js', 'http/routes-stock.js']) {
    const text = fs.readFileSync(path.join(LIB, file), 'utf8');
    assert.match(text, /from '(\.\.\/inventory|\.)\/spool-booking\.js'/, file);
    assert.doesNotMatch(text, /UPDATE spools SET remaining_g = \?, status = 'opened'/, `${file}: eigenes „angebrochen“-Update`);
    assert.doesNotMatch(text, /Math\.round\([^)]*(remaining|before|after)[^)]*\)\)?, *(debit|spool|s)\.(date|id)/, `${file}: Rest auf ganze Gramm`);
  }
  const spoolman = fs.readFileSync(path.join(LIB, 'inventory', 'spoolman.js'), 'utf8');
  assert.doesNotMatch(spoolman, /const stored = after == null \? null : Math\.round\(after\)/);
});

// ---------- spool card extra ----------
// Unit test: pencil in the stock list opens the spool card (spool-actions.js) and tile "Zuletzt gewogen" (last weighed) (spool-card.js, lib/http/routes-stock.js).
// Owner wish: expect the spool card behind the pencil (from there "Bearbeiten" (edit)); the card lacked when it was last weighed.

const ACTIONS = source('spool-actions.js');
const CARD = source('spool-card.js');

test('Lagerliste: der Knopf rechts öffnet die Rollenkarte (data-act="card", ⋯, sprechender Name), nicht mehr das Formular', () => {
  /** Fake building block without output. @returns {string} */
  const empty = () => '';
  const ctx = vm.createContext({ iconHtml,
    SPOOL_NEXT_ACTION: { new: ['opened', 'Anbrechen'] }, fmtDate: String, DEFAULT_SPOOL_G: 1000, fmtNum: String, xfText: empty, stockSel: new Set(),
    stockSelMode: false, spoolPill: empty, fmtEur: String, fmtItemPrice: String, spoolRowPackHtml: empty, spoolRowHintsHtml: empty, spoolRowRemainingHtml: empty,
    stockRemainingInfo: empty, esc: String, iconCaption: (/** @type {string} */ i) => i,
    ICON: { scale: '', edit: 'STIFT', more: 'PUNKTE' }, stockPlaceName: empty,
  });
  vm.runInContext([cut(ACTIONS, 'function spoolRowInfoHtml('), cut(ACTIONS, 'function spoolRowHtml(')].join('\n'), ctx);
  const html = ctx.spoolRowHtml({ id: 7, status: 'new', price: 1 });
  assert.doesNotMatch(html, /data-act="edit"/);
  assert.match(html, /<button[^>]*data-act="card"[^>]*data-id="7"[^>]*aria-label="Rollenkarte[^"]*"[^>]*>PUNKTE</);
  assert.doesNotMatch(html, /STIFT/);
});

test('lastWeighing: Waage, von Hand, gar nichts, und die jüngere Wägung gewinnt', () => {
  assert.equal(lastWeighing(null, null), null);
  assert.deepEqual({ ...lastWeighing('2026-12-01T10:00:00.000Z', null) }, { at: '2026-12-01T10:00:00.000Z', via: 'scale' });
  assert.deepEqual({ ...lastWeighing(null, '2026-12-02 08:30:00') }, { at: '2026-12-02T08:30:00.000Z', via: 'hand' });
  assert.equal(lastWeighing('2026-12-01T10:00:00.000Z', '2026-12-02 08:30:00').via, 'hand');
  assert.equal(lastWeighing('2026-12-03T10:00:00.000Z', '2026-12-02 08:30:00').via, 'scale');
});

test('lastWeighing: bucht die Waage, schreibt das Protokoll Sekunden später „manuell“ – das zählt als Waage', () => {
  assert.equal(lastWeighing('2026-12-03T10:00:00.000Z', '2026-12-03 10:00:01').via, 'scale');
});

test('Kachel „Zuletzt gewogen“: Datum mit Uhrzeit und Art; ohne Wägung bleibt sie leer', () => {
  const ctx = vm.createContext({ iconHtml,
    cardCardKv: (/** @type {string} */ k, /** @type {string} */ v) => (v ? `<kv>${k}|${v}</kv>` : ''), fmtDateTime: (/** @type {string} */ i) => `ZEIT(${i})`,
      legacyValue: (/** @type {string} */ _k, /** @type {string} */ v) => v,
  });
  vm.runInContext(cut(CARD, 'function cardWeighedKv'), ctx);
  assert.equal(ctx.cardWeighedKv({ at: 'X', via: 'scale' }), '<kv>Zuletzt gewogen|ZEIT(X) · Waage</kv>');
  assert.equal(ctx.cardWeighedKv({ at: 'X', via: 'hand' }), '<kv>Zuletzt gewogen|ZEIT(X) · von Hand</kv>');
  assert.equal(ctx.cardWeighedKv(null), '');
  assert.equal(ctx.cardWeighedKv(undefined), '');
});

test('Rollenkarte hat einen Platz für die Kachel und füllt ihn aus dem Verbrauchs-Abruf', async () => {
  const calls = /** @type {string[]} */ ([]);
  let body = '';
  /** Fake building block without output. @returns {string} */
  const empty = () => '';
  const ctx = loadScripts(['legacy/old-names.js', 'spool-card.js'], { viewerOnly: () => false,
    SPOOL_NEXT_ACTION: { new: ['opened', 'Anbrechen'] }, SPOOL_STATUS: {}, iconCaption: (/** @type {string} */ i) => i,
    ICON: { scale: '', edit: '' }, state: { spools: [], amsUnits: [] },
    $: () => null, $$: () => [],
    /** Stand-in of the page: formOpenModal. */
    formOpenModal: (/** @type {any} */ o) => { body = o.body; }, feat: () => false, terms: String, esc: String, stockRemainingInfo: empty, dot: empty, spoolDot: empty,
    spoolPill: empty, locPath: String,
    pfSpoolLent: () => '', fmtDate: String, fmtDateTime: (/** @type {string} */ i) => `ZEIT(${i})`, fmtNum: String, fmtEur: String, cssCol: String, xfPairs: () => [],
    stockSortInfo: () => null, stockIsAirtight: () => false, stockCanAirtight: () => false, isSampleSize: () => false, spoolReelPossible: () => false, spoolHexGuessed: () => false,
    stockPlaceName: empty, location: { hash: '' }, formModal: {}, waitShort: (/** @type {Promise<any>[]} */ a) => Promise.allSettled(a),
    sphotoAsk: async () => '',
    /** Stand-in of the page: api. */
    api: async (/** @type {string} */ m, /** @type {string} */ p) => { calls.push(`${m} ${p}`); return { rows: [], last_weighed: { at: 'X', via: 'scale' } }; },
  });
  await ctx.cardShow({ id: 7, status: 'new' });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls, ['GET spoolusage/7']);
  assert.match(body, /id="card-wg">.*Zuletzt gewogen.*ZEIT\(X\) · Waage/);
});

// ---------- spool lid ----------
// Unit test: QR lid of a spool in the edit window and in the spool card (spool-actions.js, spool-card.js, forms.js).
// Owner finding: the "Spool" window did not show which lid is on the spool, and it could not be assigned or removed there.
// The functions are cut out of the source and run in a vm environment with a fake DOM and counted calls.

const ACTIONS_LID = source('spool-actions.js');
const CARD_LID = source('spool-card.js');
const FORMS = source('forms.js');

/** Fake element with listeners, value, text and hidden. @returns {any} */
function element() {
  /** @type {any} */
  const el = {
    value: '', textContent: '', hidden: false, listeners: /** @type {Record<string, Function[]>} */ ({}),
    /** Remember listeners. @param {string} type @param {Function} fn */
    addEventListener(type, fn) { (el.listeners[type] ||= []).push(fn); },
    /** Fire an event and wait for completion. @param {string} type @param {any} [ev] */
    async trigger(type, ev = {}) { for (const fn of el.listeners[type] || []) await fn(ev); },
  };
  return el;
}

/**
 * Fake external functions of the page; every call lands in the log.
 * @param {any[]} log
 * @param {Record<string, any>} els fake elements by selector
 * @param {(no: number) => any} [assign] response of spoolAssignCapTo
 * @returns {Record<string, any>}
 */
function fakePage(log, els, assign) {
  /** Selector → fake element. @param {string} s @returns {any} */
  const lookup = (s) => els[s];
  /** Remember a notice. @param {string} t */
  const toast = (t) => log.push(['toast', t]);
  /** Remember an error. @param {any} e */
  const fail = (e) => log.push(['fail', e.message]);
  /** Remember the assignment. @param {number} no @returns {Promise<any>} */
  const spoolAssignCapTo = async (no) => { log.push(['assign', no]); return assign ? assign(no) : undefined; };
  /** Remember the stock redraw. @returns {Promise<void>} */
  const stockRefresh = async () => { log.push(['refresh']); };
  /** Remember the API call. @param {string} m @param {string} p @param {any} b @returns {Promise<object>} */
  const api = async (m, p, b) => { log.push(['api', m, p, b]); return {}; };
  /** Nothing changed elsewhere (the check itself runs in one-tap-two-devices-edge-test). @param {any} s */
  const spoolStill = async (s) => s;
  return {
    spoolStill, spoolDone: () => null,
    parseQrLink, // the page gets it from /gen/rules.js
    $: lookup, inputEl: lookup, buttonEl: lookup, toast, fail, esc: String, stockRefresh: stockRefresh, api, spoolAssignCapTo: spoolAssignCapTo, String, Number, parseInt,
    scanPickPhoto: async () => ({}), scanReadQrFromFile: async () => 'https://x/R/77', formModal: { close: () => log.push(['close']) },
    lockedClick: (/** @type {Function} */ action) => action,
  };
}
const CAP_FEATURES = ['function spoolCapRowHtml', 'function spoolCapRowShow', 'function spoolCapRowWire', 'async function spoolUncap',
  'async function spoolScanCapForSpool'];
/**
 * Environment with the lid functions of the spool.
 * @param {{ assign?: (no: number) => any }} [opt]
 */
function environment(opt = {}) {
  const els = { '#cr-cur': element(), '#cr-no': element(), '#cr-set': element(), '#cr-off': element(), '#cr-scan': element() };
  els['#cr-set'].click = () => els['#cr-set'].trigger('click'); // Enter in the number field presses this button
  /** @type {any[]} */
  const log = [];
  const ctx = vm.createContext(Object.assign({ iconHtml }, fakePage(log, els, opt.assign)));
  vm.runInContext([cut(FORMS, 'function formOwnWindow'), ...CAP_FEATURES.map((n) => cut(ACTIONS_LID, n))].join(';'), ctx);
  return { ctx, els, log };
}

test('Zeile zeigt die Deckelnummer oder „keiner“; Abnehmen nur, wenn ein Deckel steckt', () => {
  const { ctx } = environment();
  const withValue = ctx.spoolCapRowHtml({ id: 1, cap_no: 12 });
  const without = ctx.spoolCapRowHtml({ id: 1, cap_no: null });
  assert.match(withValue, /id="cr-cur"[^>]*>Deckel 12</);
  assert.match(without, /id="cr-cur"[^>]*>keiner</);
  assert.doesNotMatch(withValue, /id="cr-off"[^>]*hidden/);
  assert.match(without, /id="cr-off"[^>]*hidden/);
  for (const h of [withValue, without]) assert.match(h, /data-icon="camera"><\/svg> Scannen/);
});

test('eingetippte Nummer wird über spoolAssignCapTo zugeordnet; Anzeige und Abnehmen-Knopf ziehen nach', async () => {
  const { els, ctx, log } = environment();
  const s = { id: 1, cap_no: null };
  ctx.spoolCapRowWire(s);
  els['#cr-no'].value = '905';
  await els['#cr-set'].trigger('click');
  assert.deepEqual(log.find((l) => l[0] === 'assign'), ['assign', 905]);
  assert.equal(els['#cr-cur'].textContent, 'Deckel 905');
  assert.equal(els['#cr-off'].hidden, false);
  assert.equal(els['#cr-no'].value, '');
  assert.equal(s.cap_no, 905);
});

test('Abbruch einer Rückfrage (spoolAssignCapTo gibt false): Anzeige bleibt, Nummer bleibt im Feld', async () => {
  const { els, ctx } = environment({ assign: () => false });
  const s = { id: 1, cap_no: null };
  ctx.spoolCapRowWire(s);
  els['#cr-no'].value = '12';
  await els['#cr-set'].trigger('click');
  assert.equal(s.cap_no, null);
  assert.equal(els['#cr-no'].value, '12');
});

test('Enter im Nummernfeld ordnet zu und schickt das Formular nicht ab; ohne Nummer nur ein Hinweis', async () => {
  const { els, ctx, log } = environment();
  ctx.spoolCapRowWire({ id: 1, cap_no: null });
  let prevented = 0;
  await els['#cr-no'].trigger('keydown', { key: 'Enter', preventDefault: () => prevented++ });
  assert.equal(prevented, 1);
  assert.ok(log.some((l) => l[0] === 'toast'));
  assert.ok(!log.some((l) => l[0] === 'assign'));
  els['#cr-no'].value = '3';
  await els['#cr-no'].trigger('keydown', { key: 'Enter', preventDefault: () => prevented++ });
  assert.deepEqual(log.find((l) => l[0] === 'assign'), ['assign', 3]);
});

test('Abnehmen gibt den Deckel frei (spool_id null) und zeigt „keiner“', async () => {
  const { els, ctx, log } = environment();
  const s = { id: 1, cap_no: 12 };
  ctx.spoolCapRowWire(s);
  await els['#cr-off'].trigger('click');
  assert.equal(JSON.stringify(log.find((l) => l[0] === 'api')), JSON.stringify(['api', 'POST', 'caps/12/assign', { spool_id: null }]));
  assert.equal(els['#cr-cur'].textContent, 'keiner');
  assert.equal(els['#cr-off'].hidden, true);
  assert.equal(s.cap_no, null);
});

test('Scannen im Bearbeiten-Fenster schließt das Fenster nicht (sonst gingen ungespeicherte Änderungen verloren)', async () => {
  const { els, ctx, log } = environment();
  const s = { id: 1, cap_no: null };
  ctx.spoolCapRowWire(s);
  await els['#cr-scan'].trigger('click');
  assert.deepEqual(log.find((l) => l[0] === 'assign'), ['assign', 77]);
  assert.ok(!log.some((l) => l[0] === 'close'), 'Fenster bleibt offen');
  assert.equal(els['#cr-cur'].textContent, 'Deckel 77');
});

test('Scannen ohne Rückruf (Dialog „Deckel aufstecken?“) schließt das Fenster weiterhin', async () => {
  const { ctx, log } = environment();
  await ctx.spoolScanCapForSpool({ id: 1 });
  assert.ok(log.some((l) => l[0] === 'close'));
});

test('Bearbeiten-Fenster: Zeile nur bei bestehender Rolle, nicht bei einer neuen', () => {
  const ctx = vm.createContext({ iconHtml,
    feat: () => false, FIELDS: { spools: [], hotends: [] }, xfFormHtml: () => '', formEditRecordFieldHtml: () => '',
    spoolCapRowHtml: () => '<div id="cr-row"></div>', formEditRecordGridHtml: (_t, _r, _n, tail) => tail, Boolean,
  });
  vm.runInContext(cut(FORMS, 'function formEditRecordBodyHtml'), ctx);
  assert.match(ctx.formEditRecordBodyHtml('spools', { id: 5 }, false), /id="cr-row"/);
  assert.doesNotMatch(ctx.formEditRecordBodyHtml('spools', {}, true), /id="cr-row"/);
  assert.doesNotMatch(ctx.formEditRecordBodyHtml('hotends', { id: 5 }, false), /id="cr-row"/);
});

test('Rollenkarte: ohne Deckel „Deckel zuordnen“, mit Deckel „Deckel abnehmen“', () => {
  const ctx = vm.createContext({ iconHtml,
    SPOOL_NEXT_ACTION: { new: ['opened', 'Anbrechen'], opened: ['empty', 'Leer'], empty: ['new', 'Zurück'] },
    viewerOnly: () => false,
    cardPackButtonsHtml: () => '', spoolReelPossible: () => false, terms: (/** @type {string} */ t) => t, feat: () => false, iconCaption: (/** @type {string} */ i) => i,
    ICON: { scale: '', edit: '' }, fmtDate: String,
  });
  vm.runInContext(cut(CARD_LID, 'function cardButtonsHtml'), ctx);
  const without = ctx.cardButtonsHtml({ status: 'new', cap_no: null });
  const withValue = ctx.cardButtonsHtml({ status: 'new', cap_no: 12 });
  assert.match(without, /data-card="cap">Deckel zuordnen</);
  assert.doesNotMatch(without, /data-card="uncap"/);
  assert.match(withValue, /data-card="uncap">Deckel abnehmen</);
  assert.doesNotMatch(withValue, /data-card="cap"/);
});

/** Open the spool card and click the button with this data-card. @param {any} spool @param {string} act @returns {Promise<any[]>} */
async function cardClick(spool, act) {
  const log = /** @type {any[]} */ ([]), buttons = /** @type {any[]} */ ([]); let body = '';
  /** Fake building block without output. @returns {string} */
  const empty = () => '';
  /** Buttons as the card's HTML delivers them. @returns {any[]} */
  const rendered = () => [...body.matchAll(/data-card="([a-z]+)"/g)].map((m) => {
    /** Stand-in of the page: addEventListener. */
    const button = { dataset: { card: m[1] }, addEventListener: (/** @type {string} */ _t, /** @type {Function} */ fn) => { buttons.push({ act: m[1], fn }); } };
    return button;
  });
  const ctx = loadScripts(['spool-card.js'], { viewerOnly: () => false, stockPlaceName: () => '', // may write
    SPOOL_NEXT_ACTION: { new: ['opened', 'Anbrechen'] }, SPOOL_STATUS: {}, iconCaption: (/** @type {string} */ i) => i,
    ICON: { scale: '', edit: '' }, state: { spools: [], amsUnits: [] }, $: () => null, lockedClick: (/** @type {Function} */ action) => action, spoolDot: () => '',
    /** Stand-in of the page: formOpenModal. */
    $$: rendered, formOpenModal: (/** @type {any} */ o) => { body = o.body; }, formModal: { close: () => log.push(['close']) }, feat: () => false, terms: String,
    esc: String, stockRemainingInfo: empty, dot: empty, spoolPill: empty, locPath: String, pfSpoolLent: () => '',
    fmtDate: String, fmtNum: String, fmtEur: String, cssCol: String, xfPairs: () => [],
    stockSortInfo: () => null, stockIsAirtight: () => false, stockCanAirtight: () => false, isSampleSize: () => false, spoolReelPossible: () => false, spoolHexGuessed: () => false,
    location: { hash: '' }, waitShort: (/** @type {Promise<any>[]} */ a) => Promise.allSettled(a), sphotoAsk: async () => '', api: async () => ({ rows: [] }),
    spoolOfferCap: (/** @type {any} */ s) => log.push(['offer', s.id]), spoolUncap: (/** @type {any} */ s) => log.push(['uncap', s.id]),
  });
  await ctx.cardShow(spool);
  await buttons.find((b) => b.act === act).fn();
  return log;
}

test('Rollenkarte: „cap“ öffnet denselben Dialog wie das Anbrechen (spoolOfferCap), „uncap“ nutzt spoolUncap', async () => {
  assert.deepEqual(await cardClick({ id: 1, status: 'new', cap_no: null }, 'cap'), [['close'], ['offer', 1]]);
  assert.deepEqual(await cardClick({ id: 2, status: 'new', cap_no: 12 }, 'uncap'), [['close'], ['uncap', 2]]);
});

// ---------- form weight chips ----------
// Spool weight quick choice: 750 g rolls are common, and every chip shows its own weight (the old label printed "0,5" for anything below 1 kg).
// Counter-test: against the old forms.js (no 750, fixed "0,5") both tests are red.

const src = source('forms.js');
const start = src.indexOf('const FORM_WEIGHT_CHOICES');
const end = src.indexOf('document.addEventListener', start);
const ctx = vm.createContext({ iconHtml });
vm.runInContext(src.slice(start, end).replace(/^const /gm, 'var '), ctx);
/** @type {(cur: number|null) => string} */
const chips = (cur) => vm.runInContext(`formWeightChips(${JSON.stringify(cur)})`, ctx);

test('Schnellauswahl bietet 0,25 kg und 0,75 kg zwischen 0,5 und 1 kg', () => {
  const labels = [...chips(null).matchAll(/data-wset="(\d+)">([^<]+)</g)].map((m) => `${m[1]}=${m[2]}`);
  assert.deepEqual(labels, ['50=50 g', '250=0,25 kg', '500=0,5 kg', '750=0,75 kg', '1000=1 kg', '2000=2 kg', '3000=3 kg', '5000=5 kg']);
});

test('das aktuelle Gewicht 750 g ist markiert', () => {
  assert.match(chips(750), /class="chip on" data-wset="750"/);
});

// ---------- remainder above the spool weight ----------
/** The save path of the edit window and of the remaining weight dialog, with a confirm that answers `yes`. */
function remainderPage(yes) {
  const asked = [], sent = [];
  /** Stubs of the page. */
  const box = vm.createContext({ iconHtml, confirm: (t) => { asked.push(t); return yes; }, parseNum: (v) => Number(String(v ?? '').replace(',', '.')) || 0,
    fmtNum: (n) => Number(n).toLocaleString('de-DE'), DEFAULT_SPOOL_G: 1000, REMAINING_OVERFULL_FACTOR: 1.1, FIELDS: { spools: [] }, $: () => null,
    /** Stubs of the page. */
    api: async (m, p, b) => { sent.push(b); return null; },
    /** A new record goes through the same stub as api. */
    formSendRequest: async (_table, m, p, b) => { sent.push(b); return null; }, toast: () => {}, spoolAskReel: () => {}, formColorOk: () => true, formShowMore: () => {},
    /** Stubs of the page. */
    formRecordBody: (_table, d) => d,
    /** Notes that the edit was sent. */
    formSendRecord: async (_table, rec, form) => { sent.push(form); return rec; }, typedNumber: () => 0 });
  const remaining = source('remaining-weight.js');
  const line = remaining.slice(remaining.indexOf('const remainingFits ='), remaining.indexOf(';', remaining.indexOf('confirm(`Auf die Rolle')) + 1);
  vm.runInContext([line.replace('const ', 'var '), cut(remaining, 'function remainingFitsForm'), 
    cut(remaining, 'async function remainingGramsFromForm'),
    cut(FORMS, 'async function formSaveEditRecord')].join('\n'), box);
  return { asked, sent, box };
}

test('mehr Rest als auf die Rolle passt: Rückfrage mit beiden Zahlen, bis 10 % darüber still', async () => {
  const isNew = { status: 'new' };
  for (const [rest, question] of [['5000', true], ['1101', true], ['1100', false], ['900', false], ['', false]]) {
    const p = remainderPage(false);
    const result = await p.box.formSaveEditRecord('spools', isNew, true, { weight_g: '1000', remaining_g: rest });
    assert.equal(p.asked.length, question ? 1 : 0, rest);
    assert.equal(result === false, question, 'abgelehnt: Fenster bleibt offen');
    assert.equal(p.sent.length, question ? 0 : 1);
  }
  const p = remainderPage(true);
  await p.box.formSaveEditRecord('spools', isNew, true, { weight_g: '1000', remaining_g: '5000' });
  assert.equal(p.asked[0], 'Auf die Rolle passen 1.000 g, du trägst 5.000 g ein. Stimmt das?');
  assert.equal(p.sent.length, 1);
});

test('Bearbeiten fragt nur nach einer Änderung an Rest oder Rollengewicht', async () => {
  const rec = { id: 1, weight_g: 1000, remaining_g: 1500 };
  const same = remainderPage(false);
  await same.box.formSaveEditRecord('spools', rec, false, { weight_g: '1000', remaining_g: '1500' });
  assert.equal(same.asked.length, 0);
  const lighter = remainderPage(false);
  await lighter.box.formSaveEditRecord('spools', rec, false, { weight_g: '750', remaining_g: '1500' });
  assert.equal(lighter.asked.length, 1);
});

test('Restgewicht-Fenster und Zurückholen: derselbe Vergleich beim eingetippten Rest', async () => {
  const p = remainderPage(false);
  assert.equal(await p.box.remainingGramsFromForm({}, { rest: '5000' }, { full: 1000 }), undefined);
  assert.equal(p.asked.length, 1);
  assert.equal(await p.box.remainingGramsFromForm({}, { rest: '1050' }, { full: 1000 }), 1050);
  assert.equal(p.asked.length, 1);
});

test('abgelehntes Feld: leer, keine Zahl und sonst falsch bekommen verschiedene Sätze', () => {
  const box = vm.createContext({ iconHtml });
  vm.runInContext(cut(FORMS, 'function formInvalidText'), box);
  /** A field below its label. */
  const field = (type, validity, inputMode = '') => ({ type, inputMode, validity, closest: () => ({ firstChild: { textContent: 'Rollengewicht (g) ' } }) });
  assert.equal(box.formInvalidText(field('number', { valueMissing: true, badInput: false })), 'Pflichtfeld ausfüllen: Rollengewicht (g)');
  assert.equal(box.formInvalidText(field('number', { valueMissing: true, badInput: true })), 'Bitte prüfen: Rollengewicht (g) ist keine gültige Zahl');
  assert.equal(box.formInvalidText(field('text', { valueMissing: false }, 'decimal')), 'Bitte prüfen: Rollengewicht (g) ist keine gültige Zahl');
  assert.equal(box.formInvalidText(field('url', { valueMissing: false })), 'Bitte prüfen: Rollengewicht (g)');
});
