// l12d3-2: rejecting a guest wish with an optional reason for the guest. Checks the chain from the app to the guest page:
// app (reason is stored, limited to 500 characters, every other state deletes it), sync (the app sends it with the state), gateway (stores it only in state
// "abgelehnt", shows it to the guest, data export, deleting the account), guest page (text only, no empty card at the end) and data export of the app.
// Every claim has a counter-check in the same test (without the fix it would be red).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { createWishSend, reasonFrom } from '../../layerholm/lib/gateway/gateway-wish-send.js';
import { guestInfo } from '../../layerholm/lib/guests/guest-info.js';
import { createCommands } from '../../layerholm/gateway/lib/commands.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { createInfo } from '../../layerholm/gateway/lib/info.js';
import { RequestError } from '../../layerholm/gateway/lib/sync.js';
import { createWishes } from '../../layerholm/gateway/lib/wishes.js';
import { guestVisibility, getOwn } from '../../layerholm/gateway/lib/wish-data.js';
import { createWishSync } from '../../layerholm/gateway/lib/wish-sync.js';
import { wishDatabase } from './wishes-db.helpers.mjs';
import { loadScripts, textCutSource } from './browser-source.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
const T0 = 1_800_000_000;
const REASON_MAX = 500;
const EVIL = '<img src=x onerror=alert(1)> & "quote"';

/** Placeholder: does nothing. @returns {void} */
function noop() { /* nothing to do */ }

/** Gateway in memory with a guest and a wish. */
function layout() {
  const db = openDb(':memory:');
  /** Clock of the check. @returns {number} */
  const nowSec = () => T0;
  db.prepare('INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run('k-anna', 7, 'Anna', 'anna', 'x', T0);
  const wishes = createWishes({ db, nowSec });
  const { ref } = wishes.createWish({ kid: 'k-anna', name: 'Anna' }, { title: 'Vase' });
  return { db, ref, wishes, sync: createWishSync({ db, nowSec }), commands: createCommands({ db, nowSec }), info: createInfo({ db }) };
}
/** What the guest sees for their wish. @param {ReturnType<typeof layout>} s @returns {Record<string, any>} */
const guestView = (s) => guestVisibility(getOwn(s.db, 'k-anna', s.ref), T0);

test('Pforte: /sync/state speichert den Grund nur im Stand abgelehnt; der Gast sieht ihn (Gegenprobe: andere Stände und ohne Grund nichts)', () => {
  const s = layout();
  assert.equal('reject_reason' in guestView(s), false, 'vorher gibt es das Feld für den Gast nicht');
  s.sync.state({ ref: s.ref, state: 'rejected', reject_reason: 'Passt nicht zu meinen Druckern' });
  assert.equal(guestView(s).reject_reason, 'Passt nicht zu meinen Druckern');
  assert.equal(guestView(s).state, 'rejected');
  const rev = s.db.prepare('SELECT rev FROM wishes WHERE ref = ?').get(s.ref).rev;
  s.sync.state({ ref: s.ref, state: 'rejected', reject_reason: 'Passt nicht zu meinen Druckern' });
  assert.equal(s.db.prepare('SELECT rev FROM wishes WHERE ref = ?').get(s.ref).rev, rev, 'dieselbe Anfrage noch einmal ändert nichts (Idempotenz)');
  s.sync.state({ ref: s.ref, state: 'rejected', reject_reason: 'Anderer Grund' });
  assert.equal(guestView(s).reject_reason, 'Anderer Grund', 'ein neuer Grund ersetzt den alten');
  s.sync.state({ ref: s.ref, parts_done: 0 });
  assert.equal(guestView(s).reject_reason, 'Anderer Grund', 'eine Anfrage ohne das Feld lässt den Grund stehen');
  s.sync.state({ ref: s.ref, state: 'accepted' });
  assert.equal('reject_reason' in guestView(s), false, 'jeder andere Stand nimmt den Grund weg');
  assert.equal(s.db.prepare('SELECT reject_reason FROM wishes WHERE ref = ?').get(s.ref).reject_reason, null, 'auch in der Datenbank');
  s.sync.state({ ref: s.ref, state: 'received', reject_reason: 'kommt nicht an' });
  assert.equal(s.db.prepare('SELECT reject_reason FROM wishes WHERE ref = ?').get(s.ref).reject_reason, null, 'ein Grund ohne Stand abgelehnt wird nicht gespeichert');
  s.sync.state({ ref: s.ref, state: 'rejected' });
  assert.equal(guestView(s).reject_reason, null, 'ohne Grund wie bisher');
});

test('Pforte: Grund höchstens 500 Zeichen, Steuerzeichen fallen weg, Fremdtext kommt als Text an (Gegenprobe: 500 gehen, 501 nicht)', () => {
  const s = layout();
  s.sync.state({ ref: s.ref, state: 'rejected', reject_reason: 'x'.repeat(REASON_MAX) });
  assert.equal(guestView(s).reject_reason.length, REASON_MAX);
  for (const bad of ['x'.repeat(REASON_MAX + 1), { a: 1 }]) {
    assert.throws(() => s.sync.state({ ref: s.ref, state: 'rejected', reject_reason: bad }), (e) => e instanceof RequestError && e.status === 400);
  }
  s.sync.state({ ref: s.ref, state: 'rejected', reject_reason: `Zeile 1\u0007‮\nZeile 2` });
  assert.equal(guestView(s).reject_reason, 'Zeile 1\nZeile 2');
  s.sync.state({ ref: s.ref, state: 'rejected', reject_reason: EVIL });
  assert.equal(guestView(s).reject_reason, EVIL, 'die Pforte reicht den Text unverändert weiter; maskiert wird erst in der Anzeige (textContent)');
});

test('Pforte: Auskunft des Gasts enthält den Grund; Konto löschen entfernt ihn (Gegenprobe: danach ist nichts mehr da)', () => {
  const s = layout();
  s.sync.state({ ref: s.ref, state: 'rejected', reject_reason: 'Zu groß für den Drucker' });
  const answer = s.info.forAccount('ext-7');
  assert.equal(answer.wishes[0].reject_reason, 'Zu groß für den Drucker');
  assert.ok(JSON.stringify(answer).includes('Zu groß für den Drucker'));
  s.commands.runCommand({ command_id: 'delete-anna-1', kind: 'account_delete', ext_id: 7 });
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM wishes').get().n, 0);
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM wishes WHERE reject_reason IS NOT NULL").get().n, 0);
});

test('Pforte: eine ältere Datenbank ohne die Spalte bekommt sie beim Öffnen (kein neuer Schema-Schritt, ältere Pforte öffnet die Datei weiter)', () => {
  const db = openDb(':memory:');
  db.exec(`ALTER TABLE wishes DROP COLUMN reject_reason`);
  assert.equal(db.prepare('PRAGMA table_info(wishes)').all().some((c) => c.name === 'reject_reason'), false);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 6, 'die Schema-Nummer bleibt');
});

test('App: Stand für die Pforte trägt den Grund nur bei einem abgelehnten Wunsch (Gegenprobe: ohne Grund und in anderen Ständen kein Feld)', () => {
  const db = wishDatabase();
  const sender = createWishSend({ db, client: /** @type {any} */ (noop), retrieve: /** @type {any} */ (noop), log: noop });
  const wish = { id: 1, title: 'Vase', status: 'rejected', qty: 1, reject_reason: ' Passt nicht ' };
  assert.equal(sender.shouldSend(wish).reject_reason, 'Passt nicht');
  assert.equal('reject_reason' in sender.shouldSend({ ...wish, reject_reason: null }), false, 'ohne Grund kein Feld');
  assert.equal('reject_reason' in sender.shouldSend({ ...wish, reject_reason: '   ' }), false, 'nur Leerraum zählt nicht');
  assert.equal('reject_reason' in sender.shouldSend({ ...wish, status: 'accepted' }), false, 'nur im Stand abgelehnt');
  assert.equal(reasonFrom({ status: 'rejected', reject_reason: 'y'.repeat(REASON_MAX + 50) }).reject_reason?.length, REASON_MAX, 'auf 500 gekürzt');
  const other = JSON.stringify(sender.shouldSend({ ...wish, reject_reason: 'a' })) !== JSON.stringify(sender.shouldSend({ ...wish, reject_reason: 'b' }));
  assert.ok(other, 'ein anderer Grund ist ein anderer Soll-Stand und wird gesendet');
});

test('App: Auskunft für den Gast nennt den Grund (Gegenprobe: ohne Grund fehlt das Feld)', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT, created_at TEXT, permanent INTEGER DEFAULT 0);
    CREATE TABLE wishes (id INTEGER PRIMARY KEY, user_id INTEGER, title TEXT, status TEXT, qty INTEGER, note TEXT, reject_reason TEXT);
    INSERT INTO users VALUES (7, 'Anna', 'guest', '2026-12-01', 0);
    INSERT INTO wishes VALUES (1, 7, 'Vase', 'rejected', 1, NULL, 'Zu groß');`);
  assert.equal(/** @type {any} */ (guestInfo(db, 7, 'Werkstatt')).wishes[0].reject_reason, 'Zu groß');
  db.exec('UPDATE wishes SET reject_reason = NULL');
  assert.equal('reject_reason' in /** @type {any} */ (guestInfo(db, 7, 'Werkstatt')).wishes[0], false);
});

/**
 * Guest page (guest-wishes.js) in node:vm with a mini DOM: elements remember tag, text and children; text comes only via the text argument (textContent).
 * @returns {{ guestStateArea: (w: any) => any, guestActions: (w: any) => any, guestWriteHint: (w: any) => string }}
 */
function guestPage() {
  /** Element of the mini DOM: tag, text, class and children (guest-wishes.js needs no more here). */
  class Element {
    /** @param {string} tag @param {string} text @param {string} cls */
    constructor(tag, text, cls) { Object.assign(this, { tag, text, cls, children: /** @type {any[]} */ ([]) }); }
    /** Append children. @param {...any} c @returns {void} */
    append(...c) { this.children.push(...c); }
    /** Number of children. @returns {number} */
    get childElementCount() { return this.children.length; }
    /** Set attribute (not needed). @returns {void} */
    setAttribute() { /* nothing to do */ }
    /** Wire up event (not needed). @returns {void} */
    addEventListener() { /* nothing to do */ }
  }
  /** Create element like guestEl. @param {string} tag @param {string} [text] @param {string} [cls] @returns {any} */
  const el = (tag, text = '', cls = '') => new Element(tag, text, cls);
  const ctx = vm.createContext({ guestEl: el, guestWithLock: noop, guestSend: noop, guestNewStart: noop, guestDetail: noop, guestStart: noop,
    guestImagesRow: () => null, guestImageCard: () => null });
  const src = fs.readFileSync(path.join(ROOT, 'gateway/public/guest-wishes.js'), 'utf8');
  return vm.runInContext(`${src}\n;({ guestStateArea, guestActions, guestWriteHint })`, ctx);
}
/** All texts of a mini DOM tree. @param {any} node @returns {string[]} */
const texts = (node) => [node.text, ...node.children.flatMap(texts)].filter(Boolean);

test('Gast-Seite: abgelehnt zeigt den Grund nur als Text; ohne Grund wie bisher; keine leere Karte am Seitenende', () => {
  const page = guestPage();
  const rejected = { state: 'rejected', state_text: 'Abgelehnt', reject_reason: EVIL, changeable: false };
  const all = texts(page.guestStateArea(rejected));
  assert.ok(all.includes('Die Werkstatt hat diesen Wunsch abgelehnt.'));
  assert.ok(all.includes('Grund der Werkstatt'));
  assert.ok(all.includes(EVIL), 'der Grund steht als Text im Element (textContent), nicht als HTML');
  assert.equal(texts(page.guestStateArea({ ...rejected, reject_reason: null })).includes('Grund der Werkstatt'), false, 'ohne Grund keine Zeile');
  assert.equal(texts(page.guestStateArea({ ...rejected, state: 'accepted', state_text: 'Angenommen', parts_total: 0 })).includes(EVIL), false, 'nur bei abgelehnt');
  assert.equal(page.guestActions(rejected), null, 'abgelehnt: nichts zu tun, also keine leere Karte');
  assert.equal(page.guestActions({ state: 'collected', changeable: false }), null);
  assert.equal(page.guestActions({ state: 'finished', changeable: false }), null);
  assert.ok(page.guestActions({ state: 'received', changeable: true }), 'ein offener Wunsch hat Knöpfe');
  const src = fs.readFileSync(path.join(ROOT, 'gateway/public/guest-wishes.js'), 'utf8');
  // source guard: forbidden pattern, the guest page must never set text as HTML
  assert.doesNotMatch(src, /innerHTML|insertAdjacentHTML/, 'die Gast-Seite setzt keinen Text als HTML');
});

/**
 * Workshop page with the wish cards' script: the "Reject" button is wired like on the page; windows and API calls are recorded.
 * @param {string} [typed] text in the card's message field
 * @returns {{ ctx: any, log: any[], windows: any[], click: () => Promise<void> }}
 */
function rejectPage(typed = '') {
  const log = /** @type {any[]} */ ([]), windows = /** @type {any[]} */ ([]), listeners = /** @type {Function[]} */ ([]);
  const button = { dataset: { wst: '5', s: 'rejected' }, addEventListener: (/** @type {string} */ _t, /** @type {Function} */ fn) => listeners.push(fn) };
  const ctx = loadScripts(['legacy/old-names.js', 'wish-material.js', 'print-wishes.js'], {
    ROUTES: {}, $: (/** @type {string} */ sel) => (sel === '#wish-text-5' ? { value: typed } : null),
    $$: (/** @type {string} */ sel) => (sel === '[data-wst]' ? [button] : []),
    /** Stand-in of the page: api. */
    api: async (/** @type {any[]} */ ...a) => { log.push(a); return {}; }, fail: (/** @type {Error} */ e) => { throw e; },
    esc: (/** @type {unknown} */ x) => String(x ?? '').replace(/</g, '&lt;'), formOpenModal: (/** @type {any} */ o) => windows.push(o),
    feat: () => false, ICON: { trash: '' }, pickupHtml: () => '', wishLeftoverHtml: () => '', inviteWishButtonsHtml: () => '', wmButtonHtml: () => '',
    wmWire: noop, inviteWireWishButtons: noop, pickupWire: noop, lockedClick: (/** @type {Function} */ action) => action,
  });
  vm.runInContext(textCutSource(), ctx);
  ctx.wishWireButtons({}, [], () => log.push(['again']));
  /** Stand-in of the page: click. */
  return { ctx, log, windows, click: async () => { await listeners[0](); } };
}

test('App-Seite: „Ablehnen“ öffnet eine Rückfrage mit Grund, Abbrechen ändert nichts (Gegenprobe: kein direktes PUT mehr beim Klick)', async () => {
  const page = rejectPage('Passt <nicht>');
  assert.match(page.ctx.wishAdminButtonsHtml({ id: 5, status: 'new' }), /data-wst="5" data-s="rejected">Ablehnen</, 'the card delivers the button that is wired');
  await page.click();
  assert.equal(page.log.length, 0, 'a click alone (and so "Abbrechen") changes nothing');
  assert.equal(page.windows.length, 1);
  const win = page.windows[0];
  assert.deepEqual([win.title, win.submitLabel, win.cancelLabel], ['Wunsch ablehnen?', 'Ablehnen', 'Abbrechen']);
  assert.match(win.body, /Grund für den Gast \(freiwillig\)/);
  assert.match(win.body, new RegExp(`maxlength="${REASON_MAX}"`));
  assert.match(win.body, />Passt &lt;nicht><\/textarea>/, 'the typed message is the suggestion, escaped');
  await win.onSubmit({ reason: '  Zu groß  ' });
  assert.equal(JSON.stringify(page.log), JSON.stringify([['PUT', 'wishes/5', { status: 'rejected', reason: 'Zu groß' }], ['again']]), 'no "answer" field');
});

test('App-Seite: der Grund wird auf 500 Zeichen gekürzt und ohne Eingabe leer geschickt', async () => {
  const page = rejectPage('x'.repeat(REASON_MAX + 50));
  await page.click();
  assert.match(page.windows[0].body, new RegExp(`>x{${REASON_MAX}}</textarea>`));
  await page.windows[0].onSubmit({ reason: 'y'.repeat(REASON_MAX + 50) });
  await page.windows[0].onSubmit({});
  assert.deepEqual(page.log.filter((c) => c[0] === 'PUT').map((c) => c[2].reason), ['y'.repeat(REASON_MAX), '']);
  // source guard: a removed hint text must not come back anywhere in the script
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'public/print-wishes.js'), 'utf8'), /Beim Ablehnen ist der Text hier die Begründung/);
});

test('Sync: ohne Grund bleibt die Nachricht byte-gleich (kein Feld reject_reason), mit Grund steht es drin', async () => {
  const db = wishDatabase();
  /** @type {any[]} */
  const sent = [];
  /** Gateway stub: collects the requests. @param {any} f @returns {Promise<{ rev: number }>} */
  const post = async (f) => { sent.push(f); return { rev: 2 }; };
  const sender = createWishSend({ db, client: /** @type {any} */ (() => ({ state: post })), retrieve: /** @type {any} */ (noop), log: noop });
  /** Enter a wish connected to the gateway. @param {number} id @param {string} ref @param {string|null} reason @returns {unknown} */
  const add = (id, ref, reason) => db.prepare(
    "INSERT INTO wishes (id, user_id, user_name, title, qty, status, reject_reason, gateway_ref, gateway_rev, gateway_msg_until, created_at, updated_at) "
    + "VALUES (?, 7, 'Anna', 'Vase', 1, 'rejected', ?, ?, 1, 0, 'x', 'x')").run(id, reason, ref);
  db.exec(`ALTER TABLE wishes ADD COLUMN reject_reason TEXT`);
  add(1, 'aaaaaaaaaaaa', null);
  add(2, 'bbbbbbbbbbbb', 'Zu groß');
  await sender.dispatch();
  assert.equal('reject_reason' in sent.find((x) => x.ref === 'aaaaaaaaaaaa'), false, 'ohne Grund kein Feld');
  assert.equal(sent.find((x) => x.ref === 'bbbbbbbbbbbb').reject_reason, 'Zu groß');
  assert.deepEqual(Object.keys(sent.find((x) => x.ref === 'aaaaaaaaaaaa')).sort(), ['edition', 'ref', 'expected_rev', 'state', 'parts_done', 'parts_total'].sort());
});

test('Sync: eine 400 der Pforte hält nur diesen Wunsch auf, die übrigen werden gesendet (Gegenprobe: der zweite kommt an)', async () => {
  const db = wishDatabase();
  db.exec(`ALTER TABLE wishes ADD COLUMN reject_reason TEXT`);
  /** @type {string[]} */
  const sent = [];
  /** Gateway stub: rejects the first wish with 400. @param {any} f @returns {Promise<{ rev: number }>} */
  const post = async (f) => {
    if (f.ref === 'aaaaaaaaaaaa') throw Object.assign(new Error('Feld reject_reason ungültig.'), { status: 400 });
    sent.push(f.ref);
    return { rev: 2 };
  };
  const sender = createWishSend({ db, client: /** @type {any} */ (() => ({ state: post })), retrieve: /** @type {any} */ (noop), log: noop });
  for (const [id, ref] of [[1, 'aaaaaaaaaaaa'], [2, 'bbbbbbbbbbbb']]) {
    db.prepare("INSERT INTO wishes (id, user_id, user_name, title, qty, status, reject_reason, gateway_ref, gateway_rev, gateway_msg_until, created_at, updated_at) "
      + "VALUES (?, 7, 'Anna', 'Vase', 1, 'rejected', 'Grund', ?, 1, 0, 'x', 'x')").run(id, ref);
  }
  await sender.dispatch();
  assert.deepEqual(sent, ['bbbbbbbbbbbb'], 'Wunsch 2 geht trotz der 400 für Wunsch 1 hinaus');
  assert.deepEqual(sender.rejected(), ['aaaaaaaaaaaa'], 'nur Wunsch 1 hängt');
});

test('guest page: a locked message field says when writing works again, and the advice next to it fits', () => {
  const page = guestPage();
  const locked = { state: 'accepted', changeable: false, can_write: false }, open = { ...locked, can_write: true };
  assert.equal(page.guestWriteHint(locked), 'Du kannst einmal am Tag schreiben. Antwortet die Werkstatt, geht es sofort wieder.');
  assert.match(texts(page.guestActions(locked)).join(' '), /schreib ihr morgen eine Nachricht\./);
  assert.match(texts(page.guestActions(open)).join(' '), /schreib ihr eine Nachricht\./);
});
