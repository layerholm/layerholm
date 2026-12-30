// Change material and color of an accepted wish (owner's request 15.12.), building blocks individually: app (rules, project, queue, history, sync, data export),
// gateway (message with art, display for the guest, data export, delete, older file) and guest page (text only). The chain with a real gateway is checked by
// tests/wish-material-gateway-test.mjs. Every claim has a counter-check in the same test (without the fix it would be red).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { createWishSend } from '../../layerholm/lib/gateway/gateway-wish-send.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { guestInfo } from '../../layerholm/lib/guests/guest-info.js';
import { historyFrom, messageSave } from '../../layerholm/lib/guests/wish-history.js';
import { NOTE_MAX, changeText, createWishMaterial } from '../../layerholm/lib/guests/wish-material.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { DELETED_NAME } from '../../layerholm/lib/gateway/gateway-guest-delete.js';
import { RequestError } from '../../layerholm/gateway/lib/sync.js';
import { wishDatabase } from './wishes-db.helpers.mjs';
import { T0, detail, gateway, guestPage, texts } from './wish-gateway.helpers.mjs';
import { loadScripts } from './browser-source.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
const EVIL = '<img src=x onerror=alert(1)> & "quote"';

/** Placeholder: does nothing. @returns {void} */
function noop() { /* nothing to do */ }

/**
 * In-memory database of the app with guest Anna, a wish, project, print list and the queue (part of the real schema).
 * @param {string} [status]
 * @returns {any}
 */
function appDatabase(status = 'accepted') {
  const db = wishDatabase();
  db.exec(`ALTER TABLE wish_messages ADD COLUMN kind TEXT; ALTER TABLE wishes ADD COLUMN project_id INTEGER;
    CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT, notes TEXT, quote_qty INTEGER); CREATE TABLE prints (id INTEGER PRIMARY KEY, project_id INTEGER);
    ALTER TABLE planned_prints ADD COLUMN file TEXT; ALTER TABLE planned_prints ADD COLUMN filaments TEXT;
    ALTER TABLE planned_prints ADD COLUMN ticked_qty INTEGER NOT NULL DEFAULT 0;
    INSERT INTO projects VALUES (1, 'Vase', 'Für Mama\nFarbe: PLA Rot\nBis Freitag', NULL);
    INSERT INTO wishes (id, user_id, user_name, title, qty, status, material, color, color_hex, project_id, created_at, updated_at)
      VALUES (1, 7, 'Anna', 'Vase', 1, '${status}', 'PLA', 'Rot', '#ff0000', 1, 'x', 'x');
    INSERT INTO planned_prints (id, wish_id, file, filaments) VALUES (1, 1, NULL, '[]'), (2, 1, 'datei.3mf', '[{"keep":1}]');`);
  return db;
}
/** Service for the checks. @param {any} db @returns {ReturnType<typeof createWishMaterial>} */
function service(db) {
  /** Fetch wish. @param {number} id @returns {any} */
  const wishById = (id) => db.prepare('SELECT * FROM wishes WHERE id = ?').get(id);
  return createWishMaterial({ db, HttpError, transaction: (fn) => fn(), wishById, wishPublic: (w) => ({ ...w }) });
}

test('App: Ändern nur bei „angenommen“ und „gedruckt“ und nur mit echter Änderung (Gegenprobe: alle anderen Stände 400, der Wunsch bleibt)', () => {
  for (const status of ['new', 'changed', 'query', 'collected', 'rejected', 'withdrawn']) {
    const db = appDatabase(status);
    assert.throws(() => service(db).handle(1, { material: 'PETG', color: 'Schwarz' }), (e) => e instanceof HttpError && e.status === 400, status);
    assert.equal(db.prepare('SELECT material FROM wishes WHERE id = 1').get().material, 'PLA', `${status}: unverändert`);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wish_messages').get().n, 0, `${status}: kein Eintrag im Verlauf`);
  }
  const db = appDatabase();
  assert.throws(() => service(db).handle(1, { material: 'PLA', color: 'Rot', note: 'nur eine Notiz' }), (e) => e instanceof HttpError && e.status === 400, 'ohne Änderung 400');
  assert.throws(() => service(db).handle(99, { material: 'PETG' }), (e) => e instanceof HttpError && e.status === 404, 'unbekannter Wunsch 404');
  const r = /** @type {any} */ (service(db).handle(1, { material: 'PETG', color: 'Schwarz', color_hex: '#111111' }));
  assert.deepEqual([r.material, r.color, r.color_hex], ['PETG', 'Schwarz', '#111111']);
  const printed = appDatabase('printed');
  assert.equal(/** @type {any} */ (service(printed).handle(1, { material: 'PETG', color: 'Schwarz' })).material, 'PETG', 'nach „Gedruckt“ ist die Änderung erlaubt');
});

test('App: Eintrag im Verlauf mit vorher → jetzt und Notiz (höchstens 500 Zeichen), kind nur dort (Gegenprobe: gewöhnliche Nachricht ohne kind)', () => {
  const db = appDatabase();
  service(db).handle(1, { material: 'PETG', color: 'Schwarz', note: ` ${EVIL} ${'x'.repeat(600)}` });
  messageSave(db, 1, 'workshop', 'Hallo');
  const wish = db.prepare('SELECT * FROM wishes WHERE id = 1').get();
  const [change, plain] = historyFrom(db, wish, 'Werkstatt');
  assert.equal(change.kind, 'change');
  assert.equal(change.sender, 'workshop');
  const note = change.text.split('\nNotiz der Werkstatt: ')[1];
  assert.equal(change.text.split('\n')[0], '1 Teil jetzt PETG Schwarz statt PLA Rot');
  assert.equal(note.length, NOTE_MAX);
  assert.ok(note.startsWith(EVIL.slice(0, 20)), 'der Text bleibt, wie er ist (maskiert wird erst bei der Anzeige)');
  assert.equal('kind' in plain, false, 'eine gewöhnliche Nachricht trägt kein kind');
  assert.equal(changeText(['1 Teil jetzt nicht festgelegt statt PLA Rot'], null), '1 Teil jetzt nicht festgelegt statt PLA Rot');
  assert.equal(changeText([], 'nur Notiz'), '', 'ohne Änderung kein Text');
});

test('App: ein gelöschter Gast bekommt keinen Eintrag, die Änderung gilt trotzdem (Gegenprobe: ein anderer Gast bekommt ihn)', () => {
  const db = appDatabase();
  db.prepare('UPDATE wishes SET user_name = ?, user_id = NULL').run(DELETED_NAME);
  service(db).handle(1, { material: 'PETG', color: 'Schwarz' });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wish_messages').get().n, 0);
  assert.equal(db.prepare('SELECT material FROM wishes WHERE id = 1').get().material, 'PETG');
  const other = appDatabase();
  service(other).handle(1, { material: 'PETG', color: 'Schwarz' });
  assert.equal(other.prepare('SELECT COUNT(*) AS n FROM wish_messages').get().n, 1);
});

test('App: Projekt zieht mit, solange nichts gedruckt ist; sonst nur Hinweis; Merkposten folgt, Eintrag mit Datei nicht (Gegenprobe: je ohne diesen Fall)', () => {
  const db = appDatabase();
  assert.equal(/** @type {any} */ (service(db).handle(1, { material: 'PETG', color: 'Schwarz' })).project_material, 'updated');
  assert.equal(db.prepare('SELECT notes FROM projects WHERE id = 1').get().notes, 'Für Mama\nFarbe: PETG Schwarz\nBis Freitag', 'die Zeile ist ersetzt, der Rest bleibt');
  const reminder = JSON.parse(db.prepare('SELECT filaments FROM planned_prints WHERE id = 1').get().filaments);
  assert.deepEqual(reminder, [{ type: 'PETG', color: null, name: 'Schwarz' }], 'Merkposten folgt');
  assert.equal(db.prepare('SELECT filaments FROM planned_prints WHERE id = 2').get().filaments, '[{"keep":1}]', 'Eintrag mit Datei bleibt');
  service(db).handle(1, { material: '', color: '' });
  assert.equal(db.prepare('SELECT notes FROM projects WHERE id = 1').get().notes, 'Für Mama\nBis Freitag', 'ohne Material und Farbe fällt die Zeile weg');
  db.exec("UPDATE projects SET notes = NULL; INSERT INTO prints VALUES (1, 1)");
  assert.equal(/** @type {any} */ (service(db).handle(1, { material: 'ASA', color: 'Grau' })).project_material, 'already_printed');
  assert.equal(db.prepare('SELECT notes FROM projects WHERE id = 1').get().notes, null, 'gedruckt: die Notizen bleiben');
  const none = appDatabase();
  none.exec('UPDATE wishes SET project_id = NULL');
  assert.equal(/** @type {any} */ (service(none).handle(1, { material: 'PETG', color: '' })).project_material, null, 'ohne Projekt null');
  const fresh = appDatabase();
  fresh.prepare('UPDATE projects SET notes = ?').run('Without colour line');
  service(fresh).handle(1, { material: 'PETG', color: 'Schwarz' });
  assert.equal(fresh.prepare('SELECT notes FROM projects WHERE id = 1').get().notes, 'Without colour line\nFarbe: PETG Schwarz', 'fehlt die Zeile, kommt sie dazu');
});

/** The sent message as JSON without written_at, which has to be the time the app stored (same clocks here). @param {any} db @param {any} message @returns {string} */
function beforeWrittenAt(db, message) {
  const { written_at: at, ...rest } = message;
  const stored = db.prepare('SELECT created_at FROM wish_messages WHERE id = ?').get(message.app_msg_id).created_at;
  assert.equal(at, Math.floor(Date.parse(stored) / 1000));
  return JSON.stringify(rest);
}

test('Sync: Nachricht ohne Änderung bleibt byte-gleich, die Änderung trägt kind; die Fassung zeigt das neue Material (Gegenprobe: ohne kind kein Feld)', async () => {
  const db = appDatabase();
  db.exec("UPDATE wishes SET gateway_ref = 'aaaaaaaaaaaa', gateway_rev = 1, gateway_msg_until = 0, more_colors = NULL");
  /** @type {any[]} */
  const sent = [];
  /** Gateway stub: collects the requests. @param {any} f @returns {Promise<{ rev: number }>} */
  const post = async (f) => { sent.push(f); return { rev: 2 }; };
  const sender = createWishSend({ db, client: /** @type {any} */ (() => ({ state: post })), retrieve: /** @type {any} */ (noop), log: noop });
  messageSave(db, 1, 'workshop', 'Kommt Freitag');
  await sender.dispatch();
  const plain = sent.find((x) => x.message);
  assert.equal(beforeWrittenAt(db, plain.message), '{"text":"Kommt Freitag","app_msg_id":1}', 'byte-gleich wie vorher');
  sent.length = 0;
  service(db).handle(1, { material: 'PETG', color: 'Schwarz', note: 'Rot war aus' });
  await sender.dispatch();
  const text = '1 Teil jetzt PETG Schwarz statt PLA Rot\nNotiz der Werkstatt: Rot war aus';
  assert.equal(beforeWrittenAt(db, sent.find((x) => x.message).message), JSON.stringify({ text, app_msg_id: 2, kind: 'change' }));
  const state = sent.find((x) => x.edition);
  assert.equal(state.edition.material, 'PETG');
  assert.deepEqual(state.edition.colors, [{ name: 'Schwarz', hex: null }]);
  sent.length = 0;
  await sender.dispatch();
  assert.equal(sent.length, 0, 'danach wird nichts noch einmal gesendet');
});

test('App: Auskunft für den Gast nennt den Eintrag samt Notiz (Gegenprobe: ohne Eintrag fehlt er)', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT, created_at TEXT, permanent INTEGER DEFAULT 0);
    CREATE TABLE wishes (id INTEGER PRIMARY KEY, user_id INTEGER, title TEXT, status TEXT, qty INTEGER, note TEXT, material TEXT, color TEXT);
    CREATE TABLE wish_messages (id INTEGER PRIMARY KEY, wish_id INTEGER, sender TEXT, text TEXT, created_at TEXT, kind TEXT);
    INSERT INTO users VALUES (7, 'Anna', 'guest', '2026-12-01', 0); INSERT INTO wishes VALUES (1, 7, 'Vase', 'accepted', 1, NULL, 'PETG', 'Schwarz');`);
  assert.equal(JSON.stringify(guestInfo(db, 7, 'Werkstatt')).includes('PLA Rot → PETG Schwarz'), false);
  const message = 'Material/Farbe: PLA Rot → PETG Schwarz\nNotiz der Werkstatt: Rot war aus';
  db.prepare('INSERT INTO wish_messages VALUES (1, 1, ?, ?, ?, ?)').run('workshop', message, '2026-12-15T10:00:00Z', 'change');
  const text = JSON.stringify(guestInfo(db, 7, 'Werkstatt'));
  assert.ok(text.includes('PLA Rot → PETG Schwarz') && text.includes('Rot war aus'));
});


test('Pforte: Nachricht mit kind wird gespeichert und dem Gast mit Tag gezeigt (Gegenprobe: ohne kind kein Feld, falsches kind 400, einmal je app_msg_id)', () => {
  const g = gateway();
  g.sync.state({ ref: g.ref, state: 'accepted', message: { text: 'Hallo', app_msg_id: 1 } });
  assert.deepEqual(Object.keys(detail(g).messages[0]), ['id', 'sender', 'text', 'unread'], 'gewöhnliche Nachricht: wie bisher, ohne kind und day');
  g.sync.state({ ref: g.ref, message: { text: `Material/Farbe: PLA → PETG\nNotiz der Werkstatt: ${EVIL}`, app_msg_id: 2, kind: 'change' } });
  const m = detail(g).messages[1];
  assert.equal(m.kind, 'change');
  assert.match(m.day, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(m.text.split('\n')[1], `Notiz der Werkstatt: ${EVIL}`, 'die Pforte reicht den Text unverändert weiter; maskiert wird erst in der Anzeige');
  assert.equal(m.unread, true);
  const rev = g.db.prepare('SELECT rev FROM wishes WHERE ref = ?').get(g.ref).rev;
  g.sync.state({ ref: g.ref, message: { text: 'duplicate', app_msg_id: 2, kind: 'change' } });
  assert.equal(g.db.prepare('SELECT rev FROM wishes WHERE ref = ?').get(g.ref).rev, rev, 'dieselbe app_msg_id wirkt nur einmal');
  for (const bad of ['other', 1, null, {}]) {
    assert.throws(() => g.sync.state({ ref: g.ref, message: { text: 'x', app_msg_id: 9, kind: bad } }), (e) => e instanceof RequestError && e.status === 400, JSON.stringify(bad));
  }
  const other = { ref: g.ref, message: { text: 'x', app_msg_id: 9, day: '2026-01-01' } };
  assert.throws(() => g.sync.state(other), (e) => e instanceof RequestError && e.status === 400, 'andere Felder weiter 400');
});

test('Pforte: Auskunft enthält die Änderung, Konto löschen entfernt sie (Gegenprobe: danach nichts mehr da)', () => {
  const g = gateway();
  g.sync.state({ ref: g.ref, state: 'accepted', message: { text: 'Material/Farbe: PLA → PETG', app_msg_id: 1, kind: 'change' } });
  assert.ok(JSON.stringify(g.info.forAccount('ext-7')).includes('PLA → PETG'));
  g.commands.runCommand({ command_id: 'delete-anna-1', kind: 'account_delete', ext_id: 7 });
  assert.equal(g.db.prepare('SELECT COUNT(*) AS n FROM messages').get().n, 0);
  assert.equal(g.db.prepare('SELECT COUNT(*) AS n FROM messages WHERE kind IS NOT NULL').get().n, 0);
});


/** All elements with this class. @param {any} node @param {string} cls @returns {any[]} */
const withClass = (node, cls) => [...(String(node.cls || '').split(' ').includes(cls) ? [node] : []), ...node.children.flatMap((c) => withClass(c, cls))];

test('Gast-Seite: Änderung der Werkstatt steht hervorgehoben mit Tag, vorher → jetzt und Notiz nur als Text (Gegenprobe: gewöhnliche Nachricht heißt „Werkstatt“)', () => {
  const page = guestPage('guestHistory');
  const box = page.guestHistory([{ id: 1, by: 'workshop', text: 'Kommt Freitag', unread: false },
    { id: 2, by: 'workshop', text: `Material/Farbe: PLA Rot → PETG Schwarz\nNotiz der Werkstatt: ${EVIL}`, unread: true, kind: 'change', day: '2026-12-15' }]);
  const all = texts(box);
  assert.ok(all.includes('Werkstatt') && all.includes('Kommt Freitag'));
  assert.ok(all.includes('Geändert von der Werkstatt am 15.12.2026'), all.join('|'));
  assert.ok(all.includes(`Material/Farbe: PLA Rot → PETG Schwarz\nNotiz der Werkstatt: ${EVIL}`), 'der Text steht als Text im Element');
  assert.equal(withClass(box, 'change').length, 1, 'nur die Änderung ist hervorgehoben');
  assert.ok(all.includes(' (neu)'), 'die Marke „neu“ steht einmal an der Änderung');
  assert.equal(all.filter((t) => t === ' (neu)').length, 1);
  const noDay = texts(page.guestHistory([{ id: 3, by: 'workshop', text: 'x', unread: false, kind: 'change' }]));
  assert.ok(noDay.includes('Geändert von der Werkstatt'), 'ohne Tag nur die Überschrift');
});

/** One dialog row of the app page as it is read on saving. @returns {any} */
function partsRowStub() {
  return { dataset: { wmrowId: '4' }, f: { '.wm-mat': 'PETG', '.wm-col': 'Rot', '.wm-qty': '2' } };
}
/**
 * Wish page of the app (print-wishes.js and wish-material.js): windows, API calls and the material choice are recorded.
 * @param {any} wish
 * @returns {{ ctx: any, log: any[], windows: any[], click: () => Promise<void> }}
 */
function materialPage(wish) {
  const log = /** @type {any[]} */ ([]), windows = /** @type {any[]} */ ([]), listeners = /** @type {Function[]} */ ([]);
  const button = { dataset: { wmat: String(wish.id) }, addEventListener: (/** @type {string} */ _t, /** @type {Function} */ fn) => listeners.push(fn) };
  const ctx = loadScripts(['legacy/old-names.js', 'print-wishes.js', 'wish-material.js'], {
    ROUTES: {}, $: () => ({ addEventListener: noop }),
    $$: (/** @type {string} */ sel) => (sel === '[data-wmat]' ? [button] : sel === '.wm-row' ? [partsRowStub()] : []),
    /** Stand-in of the page: api. */
    api: async (/** @type {any[]} */ ...a) => { log.push(a); return a[0] === 'GET' ? { materials: [], purposes: [] } : {}; },
    esc: (/** @type {unknown} */ x) => String(x ?? ''), toast: noop, fail: noop, feat: () => false, ICON: { trash: '' }, pickupHtml: () => '', wishLeftoverHtml: () => '',
    inviteWishButtonsHtml: () => '', formOpenModal: (/** @type {any} */ o) => windows.push(o), calibFindById: () => wish,
    selectionField: (/** @type {string} */ s, /** @type {any} */ row) => ({ value: row.f[s] }),
    inputValue: (/** @type {string} */ s, /** @type {any} */ row) => row.f[s], inputEl: () => ({ checked: false }),
  });
  // the material choice of the wish dialog, recorded (the script itself defines it, so replaced after loading)
  /** Stand-in of the page: wishMaterialOptionsHtml. */
  ctx.wishMaterialOptionsHtml = (/** @type {any} */ options) => { log.push(['options', Boolean(options.materials)]); return ''; };
  ctx.wmWire({}, [wish], () => log.push(['again']));
  /** Stand-in of the page: click. */
  return { ctx, log, windows, click: async () => { listeners[0](); await new Promise((r) => setImmediate(r)); } };
}

test('App-Seite: Knopf „Teile ändern“ nur bei „angenommen“ und „gedruckt“ und in den Knöpfen der Karte', () => {
  const { ctx } = materialPage({ id: 3 });
  for (const status of ['new', 'changed', 'query', 'accepted', 'printed', 'collected', 'rejected', 'withdrawn']) {
    const shown = status === 'accepted' || status === 'printed';
    assert.equal(ctx.wishAdminButtonsHtml({ id: 3, status }).includes('data-wmat="3">Teile ändern<'), shown, status);
  }
});

test('App-Seite: Klick öffnet den Dialog mit der Auswahl aus dem Lager und Notiz bis 500 Zeichen; Speichern schickt die Zeilen', async () => {
  const page = materialPage({ id: 3, status: 'accepted', title: 'Vase', gateway_ref: 'x', user_id: 7, parts: [] });
  await page.click();
  assert.equal(page.windows.length, 1);
  assert.equal(page.windows[0].title, 'Teile: Vase');
  assert.match(page.windows[0].body, new RegExp(`maxlength="${NOTE_MAX}"`), 'the same limit as the server');
  assert.equal(NOTE_MAX, 500);
  page.log.length = 0;
  page.ctx.wmRowHtml({ id: null, qty: 1, material: null, color: null, done_qty: 0 }, { materials: [], purposes: [] });
  assert.deepEqual(page.log, [['options', true]], 'the rows use the material choice of the wish dialog');
  page.log.length = 0;
  await page.windows[0].onSubmit({ note: '  Rot war aus ' });
  assert.equal(JSON.stringify(page.log[0]), JSON.stringify(['POST', 'wishes/3/parts', {
    parts: [{ id: 4, qty: 2, material: 'PETG', color: 'Rot', color_hex: '', done: false }], note: 'Rot war aus' }]));
  assert.equal(JSON.stringify(page.log[1]), '["again"]');
});

test('App-Seite: der Verlauf hebt die Änderung hervor, eine gewöhnliche Nachricht nicht', () => {
  const { ctx } = materialPage({ id: 3 });
  const message = { id: 1, sender: 'workshop', name: 'Werkstatt', text: 'x', created_at: '2026-12-15T10:00:00Z' };
  const changed = ctx.wishMessageHtml({ ...message, kind: 'change' }, { id: 3 });
  assert.match(changed, /class="wish-message aenderung"/);
  assert.match(changed, />Geändert · /);
  assert.doesNotMatch(ctx.wishMessageHtml(message, { id: 3 }), /aenderung|Geändert/);
});

/** Accepted wish with one row of two pieces: one printed, one given up ("not reprinted"). @returns {any} */
function givenUpDatabase() {
  const db = appDatabase();
  db.exec('ALTER TABLE projects ADD COLUMN stage TEXT; ALTER TABLE projects ADD COLUMN closed INTEGER; ALTER TABLE projects ADD COLUMN stage_before_finish TEXT');
  db.exec("UPDATE wishes SET qty = 2; INSERT INTO wish_parts (id, wish_id, qty, material, color, done_qty, given_up) VALUES (5, 1, 2, 'PLA', 'Rot', 1, 1)");
  return db;
}
/** Change the one row and read it back. @param {any} db @param {Record<string, any>} part @returns {{ status: string, given: number }} */
function changed(db, part) {
  const wish = /** @type {any} */ (service(db).handle(1, { parts: [{ id: 5, material: 'PETG', color: 'Schwarz', ...part }] }));
  return { status: wish.status, given: Number(db.prepare('SELECT given_up FROM wish_parts WHERE id = 5').get().given_up) };
}

test('App: aufgegebene Teile zählen nicht als offen, nach der Änderung gilt der Wunsch als gedruckt', () => {
  assert.equal(changed(givenUpDatabase(), { qty: 2 }).status, 'printed');
});

test('App: „nicht nachgedruckt“ bleibt beim Ändern, weniger Teile nehmen es zurück, ein Haken „gedruckt“ hebt es auf', () => {
  assert.equal(changed(givenUpDatabase(), { qty: 2 }).given, 1, 'Farbe geändert: bleibt');
  assert.equal(changed(givenUpDatabase(), { qty: 3 }).given, 1, 'mehr Teile: bleibt');
  assert.equal(changed(givenUpDatabase(), { qty: 1 }).given, 0, 'ein Teil weniger: das war das aufgegebene');
  assert.equal(changed(givenUpDatabase(), { qty: 2, done: true }).given, 0, 'alles gedruckt');
});
