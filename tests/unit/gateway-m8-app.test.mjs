// Guest gateway M8 in the app: ready for pickup with a note, pickup appointment of the guest, photo of the finished print, catalog editor. The gateway client is a stub.
// Every function can be switched (pickup and catalog of the guest gateway); every case has a counter-check, and the counter-check "Funktion aus" shows that without the switch
// the old behavior stays. In addition: app and gateway compute the same result for the same catalog.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createGatewayWishes } from '../../layerholm/lib/gateway/gateway-wishes.js';
import { nameKeyRegister } from '../../layerholm/lib/util/name-key.js';
import { WishInvalid, checkWish } from '../../layerholm/lib/gateway/gateway-wish-form.js';
import { createGatewayPickup } from '../../layerholm/lib/gateway/gateway-pickup-routes.js';
import { createGatewayCatalog, readCatalog, saveCatalog } from '../../layerholm/lib/gateway/gateway-catalog.js';
import { CATALOG_DEFAULT, chooseMaterial } from '../../layerholm/shared/material-choice.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { chunk, png } from '../gateway-images.mjs';
import { createWishes } from '../../layerholm/gateway/lib/wishes.js';
import { createCommands } from '../../layerholm/gateway/lib/commands.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { tempDir } from '../../tools/temp-run.mjs';

const REF = 'abcdefghijkl';
const TODAY = '2026-12-09';

/** Database with the tables the modules need. @returns {any} */
function database() {
  const db = new DatabaseSync(':memory:');
  nameKeyRegister(db);
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT);
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE wishes (id INTEGER PRIMARY KEY, user_id INTEGER, user_name TEXT, link TEXT, title TEXT, color TEXT, color_hex TEXT, material TEXT, qty INTEGER, note TEXT,
      purpose TEXT, more_colors TEXT, status TEXT, created_at TEXT, updated_at TEXT, wanted_by TEXT, guest_hint TEXT, seen INTEGER DEFAULT 0,
      guest_read_until INTEGER DEFAULT 0, workshop_read_until INTEGER DEFAULT 0, entered_by_workshop INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE wish_messages (id INTEGER PRIMARY KEY, wish_id INTEGER, sender TEXT, text TEXT, created_at TEXT, kind TEXT);
    CREATE TABLE planned_prints (id INTEGER PRIMARY KEY, wish_id INTEGER, qty INTEGER DEFAULT 1, done INTEGER DEFAULT 0);
    CREATE TABLE spools (id INTEGER PRIMARY KEY, material TEXT, color TEXT, color_hex TEXT, status TEXT, is_sample INTEGER DEFAULT 0, lent_to TEXT);
    INSERT INTO users VALUES (7, 'Anna', 'guest');`);
  return db;
}

/** Wish that the gateway delivers, with pickup. @param {Record<string, any>} [extra] @returns {any} */
const raw = (extra = {}) => ({ wish: { ref: REF, account_id: 'k', ext_id: 7, name: 'Anna', title: 'Vase', link: null, colors: [], material: 'PLA', quantity: 1, note: null,
  purpose: null, catalog_answers: null, suggestion: null, catalog_version: 1, wanted_by: null, state: 'finished', rev: 5, app_rev: 3, parts_done: 1, parts_total: 1,
  pickup_hint: null, appointment_day: null, appointment_time: null, appointment_by: null, appointment_state: null, ...extra }, messages: [] });

/**
 * Module with a gateway stub; returns the calls of the client.
 * @param {any} db
 * @param {{ an?: boolean, catalogOn?: boolean, wish?: any, dataDir?: string, foto400?: boolean, foto500?: boolean }} z
 * @returns {{ w: ReturnType<typeof createGatewayWishes>, callLog: any[], messageLog: string[], logs: string[], z: typeof z }}
 */
function module(db, z = {}) {
  const callLog = /** @type {any[]} */ ([]), messages = /** @type {string[]} */ ([]), logs = /** @type {string[]} */ ([]);
  const client = stub(z, callLog);
  /** Remember message. */
  const notify = (/** @type {string} */ kind) => { messages.push(kind); };
  /** Remember the log line. */
  const log = (/** @type {string} */ m) => { logs.push(m); };
  const w = createGatewayWishes({ db, gateway: () => ({ connection: { client } }), notify, log, pickupOn: () => z.on !== false, catalogOn: () => z.catalogOn !== false,
    dataDir: z.dataDir || '' });
  return { w, callLog, messageLog: messages, logs, z };
}

/**
 * Gateway client as a stub; writes every call to "calls".
 * @param {{ wish?: any, foto400?: boolean, foto500?: boolean }} z
 * @param {any[]} calls
 * @returns {any}
 */
function stub(z, callLog) {
  return {
    /** Fetch wish (stub). */
    wish: async () => z.wish,
    /** Send state (stub). */
    state: async (/** @type {any} */ f) => { callLog.push(['state', f]); return { ok: true, rev: 6 }; },
    /** Sync page (stub). */
    wishReconcile: async () => ({ wishes: [], more: false }),
    /** Command (stub). */
    runCommand: async (/** @type {string} */ kind, /** @type {any} */ f) => { callLog.push([kind, f]); return {}; },
    /** Store photo (stub). */
    photo: async (/** @type {string} */ ref, /** @type {Buffer} */ buf) => {
      callLog.push(['photo', ref, buf.length]);
      if (z.foto400) throw Object.assign(new Error('Foto abgelehnt: kaputt'), { status: 400 });
      if (z.foto500) throw Object.assign(new Error('Pforte antwortet mit 500'), { status: 500 });
      return { ok: true };
    },
    /** Delete photo (stub). */
    deletePhoto: async (/** @type {string} */ ref) => { callLog.push(['photo-delete', ref]); return { ok: true }; },
  };
}

/** Database with a wish from the gateway in state "gedruckt" (columns created). @param {Record<string, any>} [columns] @returns {any} */
async function withWish(columns = {}) {
  const db = database();
  await module(db).w.dispatch(); // creates the columns
  db.exec(`INSERT INTO wishes (id, user_id, title, status, gateway_ref) VALUES (1, 7, 'Vase', 'printed', '${REF}')`);
  for (const [k, v] of Object.entries(columns)) db.prepare(`UPDATE wishes SET ${k} = ? WHERE id = 1`).run(v);
  return db;
}
/** The states sent. @param {any[]} calls @returns {any[]} */
const states = (callLog) => callLog.filter((a) => a[0] === 'state').map((a) => a[1]);

test('Senden: mit der Funktion gehen „abholbereit“, Hinweis und Termin mit dem Stand hinaus, ohne den Haken bleibt es „fertig“; Funktion aus: das alte Verhalten',
  async () => {
  const db = await withWish({ ready_for_pickup: 1, pickup_hint: 'Bitte klingeln', appointment_day: '2026-12-12', appointment_time: '16:30', appointment_by: 'workshop',
    appointment_state: 'proposed' });
  const m = module(db);
  assert.equal(await m.w.dispatch(), 1);
  const [s] = states(m.callLog);
  assert.equal(s.state, 'ready_for_pickup');
  assert.equal(s.pickup_hint, 'Bitte klingeln');
  assert.deepEqual([s.appointment_day, s.appointment_time, s.appointment_by, s.appointment_state], ['2026-12-12', '16:30', 'workshop', 'proposed']);
  assert.equal(await m.w.dispatch(), 0, 'nichts geändert: nichts gesendet');
  db.exec('UPDATE wishes SET ready_for_pickup = 0, appointment_day = NULL, appointment_by = NULL, appointment_state = NULL WHERE id = 1');
  assert.equal(await m.w.dispatch(), 1);
  const z = states(m.callLog)[1];
  assert.deepEqual([z.state, z.appointment_day, z.appointment_by, z.appointment_state], ['finished', null, null, null], 'Haken weg: wieder „fertig“, Termin gelöscht');
  const old = await withWish({ ready_for_pickup: 1, pickup_hint: 'Bitte klingeln' });
  const out = module(old, { on: false, catalogOn: false });
  await out.w.dispatch();
  assert.deepEqual(Object.keys(states(out.callLog)[0]).sort(), ['ref', 'state', 'parts_done', 'parts_total', 'expected_rev', 'edition'].sort(),
    'Funktion aus: genau die alten Felder');
  assert.equal(states(out.callLog)[0].state, 'finished');
});

test('Import: der Termin des Gasts kommt in die App und meldet sich; unveränderter Termin und Stand der App melden nichts; Funktion aus: nichts übernommen', async () => {
  const db = await withWish({ gateway_rev: 3 });
  const from = raw({ appointment_day: '2026-12-14', appointment_time: '09:15', appointment_by: 'guest', appointment_state: 'proposed' });
  const m = module(db, { wish: from });
  await m.w.event({ kind: 'appointment_guest', ref: REF, extId: 7, rev: 5, messageId: null });
  const w = db.prepare('SELECT * FROM wishes WHERE id = 1').get();
  assert.deepEqual([w.appointment_day, w.appointment_time, w.appointment_by, w.appointment_state], ['2026-12-14', '09:15', 'guest', 'proposed']);
  assert.deepEqual(m.messageLog, ['appointment']);
  assert.equal(w.status, 'printed', 'der Stand der App bleibt');
  await m.w.event({ kind: 'appointment_guest', ref: REF, extId: 7, rev: 5, messageId: null });
  assert.deepEqual(m.messageLog, ['appointment'], 'Gegenprobe: dieselbe Änderung meldet nicht noch einmal');
  const own = await withWish({ gateway_rev: 5 });
  const m2 = module(own, { wish: raw({ rev: 5, app_rev: 5, appointment_day: '2026-12-14', appointment_by: 'guest', appointment_state: 'proposed' }) });
  await m2.w.event({ kind: 'appointment_guest', ref: REF, extId: 7, rev: 5, messageId: null });
  assert.equal(own.prepare('SELECT appointment_day FROM wishes WHERE id = 1').get().appointment_day, null,
    'Gegenprobe: was die App selbst gesendet hat, ist keine Änderung des Gasts');
  const out = await withWish({ gateway_rev: 3 });
  const m3 = module(out, { on: false, wish: from });
  await m3.w.event({ kind: 'appointment_guest', ref: REF, extId: 7, rev: 5, messageId: null });
  assert.equal(out.prepare('SELECT appointment_day FROM wishes WHERE id = 1').get().appointment_day, null);
  assert.deepEqual(m3.messageLog, []);
});

test('Formprüfung: Termin aus der Pforte nur ganz oder gar nicht, Hinweis gekürzt und bereinigt, ein Nicht-Text ist ein Formfehler', () => {
  const ok = checkWish(raw({ pickup_hint: `Hallo\u0000 ${'x'.repeat(300)}`, appointment_day: '2026-12-14', appointment_time: '09:15', appointment_by: 'guest',
    appointment_state: 'confirmed' }), REF);
  assert.equal(ok.pickup.notice.length, 200);
  assert.doesNotMatch(ok.pickup.notice, /\u0000/);
  assert.deepEqual([ok.pickup.day, ok.pickup.time, ok.pickup.sender, ok.pickup.state], ['2026-12-14', '09:15', 'guest', 'confirmed']);
  for (const bad of [{ appointment_day: '14.12.2026' }, { appointment_by: 'somebody' }, { appointment_state: 'open' }, { appointment_day: null }]) {
    const a = checkWish(raw({ appointment_by: 'guest', appointment_state: 'proposed', ...bad }), REF).pickup;
    assert.equal(a.day, null, `unvollständiger oder ungültiger Termin fällt ganz weg: ${JSON.stringify(bad)}`);
  }
  assert.equal(checkWish(raw({ appointment_time: '25:99', appointment_day: '2026-12-14', appointment_by: 'guest', appointment_state: 'proposed' }), REF).pickup.time, null);
  assert.throws(() => checkWish(raw({ pickup_hint: { a: 1 } }), REF), WishInvalid);
});

/** Folder for photos. @returns {string} */
const tempFolder = () => tempDir('lh-m8app-');
/** Small valid PNG as a data URL (with a text block that has to be sanitized). @param {number} [gray] @returns {string} */
function pngUrl(gray = 7) {
  const text = chunk('tEXt', Buffer.from('GPS\0Standort'));
  return `data:image/png;base64,${png(2, 2, { extra: [text], roh: Buffer.alloc(2 * (1 + 2 * 3), gray) }).toString('base64')}`;
}

/**
 * Mock response: remembers status and body.
 * @param {any} res
 * @param {number} st
 * @param {any} b
 */
function send(res, st, b) {
  res.st = st;
  res.b = b;
}

/**
 * Mock request body.
 * @param {any} req
 * @returns {Promise<any>}
 */
async function readBody(req) {
  return req.body || {};
}

/**
 * Mock response with writeHead and end (for images).
 * @returns {any}
 */
function answerStub() {
  const res = /** @type {any} */ ({});
  /** Remember the header. */
  function writeHead(/** @type {number} */ st, /** @type {any} */ k) {
    res.st = st;
    res.head = k;
  }
  /** Remember body. */
  function end(/** @type {any} */ b) {
    res.raw = b;
  }
  return Object.assign(res, { writeHead, end });
}

/**
 * Request to a route module; errors arrive as HttpError.
 * @param {{ handle: Function }} moduleRoute
 * @param {string} m method
 * @param {string} path
 * @param {any} [body]
 * @returns {Promise<any>}
 */
async function request(moduleRoute, m, route, body) {
  const res = answerStub();
  const handled = await moduleRoute.handle({ method: m, body }, res, route.split('/'));
  return { handled, ...res };
}

/**
 * Pickup routes with mock responses.
 * @param {any} db
 * @param {{ an?: boolean, dir: string }} z
 * @returns {{ signInCall: (m: string, path: string, body?: any) => Promise<any> }}
 */
function routes(db, z) {
  const r = createGatewayPickup({ db, HttpError, featOn: () => z.on !== false, today: () => TODAY, dataDir: z.dir, send, readBody });
  /** Request to the routes. */
  function signInCall(/** @type {string} */ m, /** @type {string} */ route, /** @type {any} */ body) {
    return request(r, m, route, body);
  }
  return { signInCall };
}

test('Routen Abholung: Haken, Hinweis, Termin vorschlagen und löschen, Vorschlag des Gasts bestätigen; Regeln für Stand, Datum, Uhrzeit, Besitz, Schalter', async () => {
  const db = await withWish();
  const r = routes(db, { dir: tempFolder() });
  let a = await r.signInCall('PUT', 'gateway/wish/1/pickup', { ready_for_pickup: true, pickup_hint: 'Tür links' });
  assert.deepEqual([a.b.ready_for_pickup, a.b.pickup_hint], [true, 'Tür links']);
  a = await r.signInCall('PUT', 'gateway/wish/1/pickup', { appointment: { day: '2026-12-20', time: '17:00' } });
  assert.deepEqual(a.b.appointment, { day: '2026-12-20', time: '17:00', by: 'workshop', state: 'proposed' });
  await assert.rejects(r.signInCall('PUT', 'gateway/wish/1/pickup', { confirm_appointment: true, appointment_seen: { day: '2026-12-20', time: '17:00' } }), (e) => e.status === 409,
    'ein eigener Vorschlag lässt sich nicht selbst bestätigen');
  db.exec("UPDATE wishes SET appointment_by = 'guest' WHERE id = 1");
  a = await r.signInCall('PUT', 'gateway/wish/1/pickup', { confirm_appointment: true, appointment_seen: { day: '2026-12-20', time: '17:00' } });
  assert.equal(a.b.appointment.state, 'confirmed');
  a = await r.signInCall('PUT', 'gateway/wish/1/pickup', { appointment: null });
  assert.equal(a.b.appointment, null);
});

test('Routen Abholung: schlechte Eingaben sind ein 400, Stand, Besitz und Schalter werden geprüft', async () => {
  const db = await withWish();
  const r = routes(db, { dir: tempFolder() });
  for (const bad of [{ appointment: { day: '2026-12-08' } }, { appointment: { day: '2026-13-40' } }, { appointment: { day: '2026-12-20', time: '25:00' } },
    { appointment: 'tomorrow' }, { pickup_hint: 5 }]) {
    await assert.rejects(r.signInCall('PUT', 'gateway/wish/1/pickup', bad), (e) => e.status === 400, JSON.stringify(bad));
  }
  db.exec("UPDATE wishes SET status = 'accepted' WHERE id = 1");
  await assert.rejects(r.signInCall('PUT', 'gateway/wish/1/pickup', { ready_for_pickup: true }), (e) => e.status === 409, 'erst nach „gedruckt“');
  assert.equal((await r.signInCall('PUT', 'gateway/wish/1/pickup', { pickup_hint: 'ok' })).b.pickup_hint, 'ok', 'Gegenprobe: ein Hinweis geht in jedem Stand');
  db.exec('UPDATE wishes SET gateway_ref = NULL WHERE id = 1');
  await assert.rejects(r.signInCall('PUT', 'gateway/wish/1/pickup', { pickup_hint: 'x' }), (e) => e.status === 400, 'Wunsch ohne Pforte');
  await assert.rejects(r.signInCall('PUT', 'gateway/wish/9/pickup', { pickup_hint: 'x' }), (e) => e.status === 404);
  await assert.rejects(routes(db, { on: false, dir: tempFolder() }).signInCall('PUT', 'gateway/wish/1/pickup', { pickup_hint: 'x' }), (e) => e.status === 404, 'Funktion aus: 404');
  assert.equal((await r.signInCall('GET', 'gateway/guests')).handled, false, 'fremder Weg bleibt unberührt');
});

test('Foto: Daten-URL wird ohne Metadaten gespeichert, nur JPEG oder PNG; gesendet wird einmal, bei Änderung neu, beim Entfernen gelöscht; Ablehnung im Protokoll',
  async () => {
  const dir = tempFolder();
  const db = await withWish();
  const r = routes(db, { dir });
  await assert.rejects(r.signInCall('PUT', 'gateway/wish/1/photo', { photo: 'data:image/svg+xml;base64,PHN2Zy8+' }), (e) => e.status === 400);
  await assert.rejects(r.signInCall('PUT', 'gateway/wish/1/photo', {}), (e) => e.status === 400);
  const a = await r.signInCall('PUT', 'gateway/wish/1/photo', { photo: pngUrl() });
  assert.equal(a.b.photo, true);
  const file = fs.readFileSync(path.join(dir, 'wish-photos', '1-done.png'));
  assert.doesNotMatch(file.toString('latin1'), /GPS|tEXt/, 'Metadaten sind weg');
  const g = await r.signInCall('GET', 'gateway/wish/1/photo');
  assert.equal(g.head['Content-Type'], 'image/png');
  assert.equal(g.head['X-Content-Type-Options'], 'nosniff');
});

test('Foto senden: einmal, bei neuem Bild wieder, beim Entfernen wird gelöscht; Gegenproben: keine Wiederholung', async () => {
  const dir = tempFolder();
  const db = await withWish();
  const r = routes(db, { dir });
  await r.signInCall('PUT', 'gateway/wish/1/photo', { photo: pngUrl() });
  const m = module(db, { dataDir: dir });
  await m.w.dispatch();
  assert.equal(m.callLog.filter((x) => x[0] === 'photo').length, 1);
  await m.w.dispatch();
  assert.equal(m.callLog.filter((x) => x[0] === 'photo').length, 1, 'Gegenprobe: unverändert, nicht noch einmal');
  await r.signInCall('PUT', 'gateway/wish/1/photo', { photo: pngUrl(9) });
  await m.w.dispatch();
  assert.equal(m.callLog.filter((x) => x[0] === 'photo').length, 2, 'neues Bild geht hinaus');
  await r.signInCall('DELETE', 'gateway/wish/1/photo');
  await m.w.dispatch();
  assert.deepEqual(m.callLog.filter((x) => x[0] === 'photo-delete'), [['photo-delete', REF]]);
  assert.equal(fs.existsSync(path.join(dir, 'wish-photos', '1-done.png')), false);
  await m.w.dispatch();
  assert.equal(m.callLog.filter((x) => x[0] === 'photo-delete').length, 1, 'Gegenprobe: das Löschen wird nicht wiederholt');
});

test('Foto: eine Ablehnung der Pforte steht im Protokoll und wird nicht jeden Takt wiederholt; Funktion aus: kein Foto hinaus', async () => {
  const dir2 = tempFolder();
  const db2 = await withWish();
  await routes(db2, { dir: dir2 }).signInCall('PUT', 'gateway/wish/1/photo', { photo: pngUrl() });
  const rejected = module(db2, { dataDir: dir2, foto400: true });
  await rejected.w.dispatch();
  await rejected.w.dispatch();
  assert.equal(rejected.callLog.filter((x) => x[0] === 'photo').length, 1, 'abgelehnt: nicht jeden Takt neu versucht');
  assert.ok(rejected.logs.some((l) => /Foto zu Wunsch .* abgelehnt/.test(l)));
  const out = module(db2, { dataDir: dir2, on: false });
  db2.exec('UPDATE wishes SET finished_photo_sent = NULL');
  await out.w.dispatch();
  assert.equal(out.callLog.filter((x) => x[0] === 'photo').length, 0, 'Funktion aus: kein Foto hinaus');
});

test('Foto geht mit dem Wunsch: das Löschen des Wunschs räumt auch das Foto vom fertigen Druck weg (E9); Gegenprobe: ein anderer Wunsch behält seins', async () => {
  const { photoRemove } = await import('../../layerholm/lib/guests/wish-photo.js');
  const dir = tempFolder();
  const db = await withWish();
  db.exec("INSERT INTO wishes (id, user_id, title, status, gateway_ref) VALUES (2, 7, 'Dose', 'printed', 'bbbbbbbbbbbb')");
  const r = routes(db, { dir });
  await r.signInCall('PUT', 'gateway/wish/1/photo', { photo: pngUrl() });
  await r.signInCall('PUT', 'gateway/wish/2/photo', { photo: pngUrl() });
  photoRemove(dir, 1);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'wish-photos')), ['2-done.png']);
});

test('Katalog: Version steigt bei jedem Speichern, ungültige Kataloge sind ein 400 und ändern nichts, Zurücksetzen speichert die Vorgabe mit neuer Version', async () => {
  const db = database();
  assert.deepEqual([readCatalog(db).custom, readCatalog(db).catalog.version], [false, 1]);
  const fresh = { questions: [{ id: 'purpose', text: 'Wofür?', answers: [{ id: 'deko', text: 'Deko', points: { PLA: 5 } }, { id: 'outside', text: 'Draußen',
    points: { ASA: 5 }, exclusions: ['PLA'] }] }] };
  assert.equal(saveCatalog(db, { ...fresh, version: 99 }).version, 2, 'die Version bestimmt die App, nicht der Editor');
  assert.equal(saveCatalog(db, fresh).version, 3);
  assert.equal(readCatalog(db).custom, true);
});

/** Catalog with one question, as the storage knows it (German names). */
const FRESH = { questions: [{ id: 'purpose', text: 'Wofür?', answers: [{ id: 'deko', text: 'Deko', points: { PLA: 5 } }, { id: 'outside', text: 'Draußen',
  points: { ASA: 5 }, exclusions: ['PLA'] }] }] };
/** The same catalog with the English names of the page. */
const FRESH_EN = { questions: [{ id: 'purpose', text: 'Wofür?', answers: [{ id: 'deko', text: 'Deko', points: { PLA: 5 } }, { id: 'outside', text: 'Draußen',
  points: { ASA: 5 }, exclude: ['PLA'] }] }] };
/** Invalid catalogs of the page: empty, too few answers, wrong type, foreign field, large identifier, too many points. */
const BAD_CATALOGS = [{ questions: [] }, { questions: [{ id: 'x', text: 'a', answers: [{ id: 'a', text: 'A' }] }] }, { questions: 'x' },
  { questions: FRESH_EN.questions, extra: 1 },
  { questions: [{ id: 'X', text: 'a', answers: FRESH_EN.questions[0].answers }] },
  { questions: [{ id: 'x', text: 'a', answers: [{ id: 'a', text: 'A', points: { PLA: 10 } }, { id: 'b', text: 'B' }] }] }];

test('Katalog-Routen: ungültige Kataloge sind ein 400 und ändern nichts, Zurücksetzen und Vorschau gehen, Funktion aus: 404', async () => {
  const db = database();
  saveCatalog(db, FRESH);
  const k = createGatewayCatalog({ db, HttpError, featOn: (/** @type {string} */ f) => f === 'guest_gateway_catalog', send, readBody });
  /** Request to the catalog routes. @param {string} m @param {string} p @param {any} [body] @returns {Promise<any>} */
  function signInCall(m, p, body) { return request(k, m, p, body); }
  for (const bad of BAD_CATALOGS) await assert.rejects(signInCall('PUT', 'gateway/catalog', { catalog: bad }), (e) => e.status === 400, JSON.stringify(bad).slice(0, 60));
  assert.equal(readCatalog(db).catalog.version, 2, 'abgelehnt: der Katalog bleibt');
  assert.equal((await signInCall('DELETE', 'gateway/catalog')).b.catalog.version, 3);
  assert.deepEqual(readCatalog(db).catalog.questions, CATALOG_DEFAULT.questions, 'zurückgesetzt: die Fragen der Vorgabe');
  const v = await signInCall('POST', 'gateway/catalog/preview', { catalog: FRESH_EN, answers: { purpose: 'outside' } });
  assert.equal(v.b.suggestion, 'ASA');
  await assert.rejects(signInCall('POST', 'gateway/catalog/preview', { answers: { does_not_exist: 'x' } }), (e) => e.status === 400);
  const out = createGatewayCatalog({ db, HttpError, featOn: () => false, send, readBody });
  await assert.rejects(request(out, 'GET', 'gateway/catalog'), (e) => e.status === 404, 'Funktion aus: 404');
});

test('Katalog-Ansicht: die Antwort trägt nur englische Namen', async () => {
  const db = database();
  saveCatalog(db, FRESH);
  const k = createGatewayCatalog({ db, HttpError, featOn: () => true, send, readBody });
  const view = (await request(k, 'GET', 'gateway/catalog')).b;
  assert.deepEqual(Object.keys(view).sort(), ['catalog', 'custom', 'default', 'kinds', 'limits']);
  assert.deepEqual(Object.keys(view.catalog.questions[0].answers[1]).sort(), ['exclude', 'id', 'points', 'query', 'short', 'text']);
});

test('Katalog senden: nur bei Änderung, nach dem Abgleich noch einmal, Ablehnung der Pforte steht im Protokoll; Funktion aus: nichts', async () => {
  const db = await withWish();
  const m = module(db);
  assert.equal(await m.w.sendCatalog(), true);
  assert.equal(await m.w.sendCatalog(), false, 'unverändert: nicht noch einmal');
  const first = m.callLog.find((a) => a[0] === 'catalog_set');
  assert.equal(first[1].catalog.version, 1);
  saveCatalog(db, { questions: CATALOG_DEFAULT.questions });
  assert.equal(await m.w.sendCatalog(), true);
  assert.equal(m.callLog.filter((a) => a[0] === 'catalog_set')[1][1].catalog.version, 2);
  await m.w.reconcile();
  assert.equal(m.callLog.filter((a) => a[0] === 'catalog_set').length, 3, 'eine neue Pforte kennt den Katalog nicht: nach dem Abgleich noch einmal');
  const out = module(db, { catalogOn: false });
  assert.equal(await out.w.sendCatalog(), false);
  await out.w.afterPass();
  assert.equal(out.callLog.filter((a) => a[0] === 'catalog_set').length, 0);
});

/**
 * Compute every answer combination through the gateway and through the app and compare.
 * @param {any} catalog
 * @param {any} gateway
 * @param {string[]} materials
 * @returns {number} Number of combinations compared
 */
function compare(catalog, gateway, materials) {
  const combos = ['indoors', 'outside', 'unclear'].flatMap((place) => ['yes', 'no', undefined].map((flexible) => ({ place, ...(flexible ? { flexible } : {}) })));
  for (const answers of combos) {
    const p = gateway.advise(answers);
    const a = chooseMaterial(catalog, answers, materials);
    assert.deepEqual([p.suggestion, p.alternatives, p.justification, p.follow_up], [a.suggestion, a.alternatives, a.justification, a.follow_up], JSON.stringify(answers));
    assert.equal(p.catalog_version, catalog.version);
  }
  return combos.length;
}

test('App und Pforte rechnen mit demselben Katalog gleich: Vorschlag, Alternativen und Begründung stimmen für alle Antworten überein', () => {
  const db = database();
  db.exec("INSERT INTO spools (material, color, status) VALUES ('PLA','Rot','new'),('PETG','Green','new'),('ASA','Gray','new'),('TPU','Yellow','new')");
  const catalog = saveCatalog(db, { questions: [
    { id: 'place', text: 'Wo?', answers: [{ id: 'indoors', text: 'Drinnen', points: { PLA: 5, PETG: 3 }, short: 'Drinnen' },
      { id: 'outside', text: 'Draußen', points: { ASA: 6, PETG: 4 }, exclusions: ['PLA'], short: 'Draußen' }, { id: 'unclear', text: 'Weiß nicht', follow_up: true }] },
    { id: 'flexible', text: 'Biegsam?', answers: [{ id: 'yes', text: 'Ja', points: { TPU: 7 }, short: 'biegsam' }, { id: 'no', text: 'Nein', points: { PLA: 1, ASA: 1 } }] }] });
  const gatewayDb = openDb(':memory:');
  const commands = createCommands({ db: gatewayDb, nowSec: () => 1_800_000_000 });
  commands.runCommand({ command_id: 'features-abcdef', kind: 'features_set', pickup: true, catalog: true });
  commands.runCommand({ command_id: 'offer-abcdefgh', kind: 'offer_set', materials: ['PLA', 'PETG', 'ASA', 'TPU'], colors: [] });
  commands.runCommand({ command_id: 'catalog-abcdefgh', kind: 'catalog_set', catalog });
  const gateway = createWishes({ db: gatewayDb, nowSec: () => 1_800_000_000 });
  const materials = ['ASA', 'PETG', 'PLA', 'TPU'];
  assert.equal(compare(catalog, gateway, materials), 9);
  assert.notEqual(chooseMaterial(catalog, { place: 'outside' }, materials).suggestion, chooseMaterial(CATALOG_DEFAULT, { place: 'indoor' }, materials).suggestion,
    'Gegenprobe: der Katalog zählt');
});

test('Funktionen melden: die App sagt der Pforte, was an ist, nur bei Änderung; nach dem Einschalten der Abholung geht alles noch einmal hinaus', async () => {
  const db = await withWish({ ready_for_pickup: 1 });
  const z = /** @type {{ an?: boolean, catalogOn?: boolean }} */ ({ on: false, catalogOn: false });
  const m = module(db, z);
  /** The messages of the functions to the gateway. */
  const messages = () => m.callLog.filter((a) => a[0] === 'features_set').map((a) => a[1]);
  await m.w.afterPass();
  assert.deepEqual(messages(), [{ pickup: false, catalog: false, wishes: true }]);
  await m.w.afterPass();
  assert.equal(messages().length, 1, 'Gegenprobe: unverändert, nicht noch einmal');
  const stateBefore = states(m.callLog).length;
  z.on = true;
  await m.w.afterPass();
  assert.deepEqual(messages()[1], { pickup: true, catalog: false, wishes: true });
  assert.equal(states(m.callLog).length, stateBefore + 1, 'nach dem Einschalten wird der Stand mit Abholung noch einmal gesendet');
  assert.equal(states(m.callLog).at(-1).state, 'ready_for_pickup');
  await m.w.reconcile();
  assert.equal(messages().length, 3, 'eine neue Pforte wird neu informiert');
});

/** Number of calls of one kind. @param {any[]} calls @param {string} kind @returns {number} */
const number = (callLog, kind) => callLog.filter((a) => a[0] === kind).length;

test('Foto-Fehler (Netz, 500) hält Stand und Nachrichten nicht auf; das Foto kommt beim nächsten Takt wieder', async () => {
  const dir = tempFolder();
  const db = await withWish({ ready_for_pickup: 1 });
  await routes(db, { dir }).signInCall('PUT', 'gateway/wish/1/photo', { photo: pngUrl() });
  db.exec("INSERT INTO wish_messages (wish_id, sender, text, created_at) VALUES (1, 'workshop', 'Hello', 'x')");
  const m = module(db, { dataDir: dir, foto500: true });
  assert.equal(await m.w.dispatch(), 1, 'der Wunsch ging hinaus');
  assert.equal(states(m.callLog).length >= 2, true, 'Stand und Nachricht wurden gesendet trotz Foto-Fehler');
  assert.ok(m.logs.some((l) => /Foto zu Wunsch .* nicht gesendet/.test(l)));
  assert.equal(db.prepare('SELECT finished_photo_sent AS g FROM wishes').get().g, null, 'nicht als gesendet gemerkt');
  m.z.foto500 = false;
  await m.w.dispatch();
  assert.equal(number(m.callLog, 'photo'), 2, 'zweiter Versuch (erster 500, zweiter ok)');
  assert.notEqual(db.prepare('SELECT finished_photo_sent AS g FROM wishes').get().g, null);
});

test('Foto abgelehnt (400): nicht als gesendet gemerkt, nicht wiederholt, dem Inhaber angezeigt; ein neues Bild wird wieder versucht', async () => {
  const dir = tempFolder();
  const db = await withWish();
  const r = routes(db, { dir });
  await r.signInCall('PUT', 'gateway/wish/1/photo', { photo: pngUrl() });
  const m = module(db, { dataDir: dir, foto400: true });
  await m.w.dispatch();
  await m.w.dispatch();
  assert.equal(number(m.callLog, 'photo'), 1, 'nicht jeden Takt neu');
  const g = db.prepare('SELECT finished_photo_sent AS g FROM wishes').get().g;
  assert.match(g, /^rejected:/, 'als abgelehnt gemerkt, nicht als gesendet');
  assert.equal((await r.signInCall('GET', 'gateway/wish/1/pickup')).b.photo_rejected, true, 'der Inhaber sieht es');
  await r.signInCall('PUT', 'gateway/wish/1/photo', { photo: pngUrl(9) });
  await m.w.dispatch();
  assert.equal(number(m.callLog, 'photo'), 2, 'neues Bild: neuer Versuch');
  m.z.foto400 = false;
  await r.signInCall('PUT', 'gateway/wish/1/photo', { photo: pngUrl(11) });
  await m.w.dispatch();
  assert.equal((await r.signInCall('GET', 'gateway/wish/1/pickup')).b.photo_rejected, false, 'Gegenprobe: angenommen, kein Hinweis mehr');
});

test('Termin: der 31. Februar ist ein 400 in der App wie in der Pforte, und ein kaputter Termin in der Zeile nimmt den Stand nicht mit', async () => {
  const db = await withWish();
  const r = routes(db, { dir: tempFolder() });
  await assert.rejects(r.signInCall('PUT', 'gateway/wish/1/pickup', { appointment: { day: '2026-12-31'.replace('12', '02') } }), (e) => e.status === 400);
  db.exec("UPDATE wishes SET ready_for_pickup = 1, appointment_day = '2026-02-31', appointment_by = 'workshop', appointment_state = 'proposed'");
  const m = module(db);
  await m.w.dispatch();
  const s = states(m.callLog)[0];
  assert.equal(s.state, 'ready_for_pickup', 'der Stand geht hinaus');
  assert.equal(s.appointment_day, null, 'der ungültige Termin nicht');
});

test('Gast schlägt einen Termin vor, während die Änderung des Inhabers noch nicht gesendet ist: der Gast gilt, der Inhaber bekommt die klare Meldung', async () => {
  const db = await withWish({ gateway_rev: 3 });
  const from = raw({ appointment_day: '2026-12-14', appointment_by: 'guest', appointment_state: 'proposed', rev: 9 });
  const m = module(db, { wish: from });
  await m.w.dispatch();
  db.exec("UPDATE wishes SET appointment_day = '2026-12-20', appointment_by = 'workshop', appointment_state = 'proposed'");
  await m.w.event({ kind: 'appointment_guest', ref: REF, extId: 7, rev: 5, messageId: null });
  assert.deepEqual(m.messageLog, ['appointment_conflict']);
  assert.equal(db.prepare('SELECT appointment_day FROM wishes').get().appointment_day, '2026-12-14', 'der Gast gilt');
  const ok = await withWish({ gateway_rev: 3 });
  const m2 = module(ok, { wish: from });
  await m2.w.dispatch();
  await m2.w.event({ kind: 'appointment_guest', ref: REF, extId: 7, rev: 5, messageId: null });
  assert.deepEqual(m2.messageLog, ['appointment'], 'Gegenprobe: ohne offene Änderung die gewöhnliche Meldung');
});
