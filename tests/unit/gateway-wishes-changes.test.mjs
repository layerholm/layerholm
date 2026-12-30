// Wishes from the guest gateway: counting, late changes, double submits

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createGatewayWishes } from '../../layerholm/lib/gateway/gateway-wishes.js';
import { createWishImport } from '../../layerholm/lib/gateway/gateway-wish-import.js';
import { rawWish, wishDatabase } from './wishes-db.helpers.mjs';
import { checkWish } from '../../layerholm/lib/gateway/gateway-wish-form.js';
import { createWishSend, partsFrom, versionFrom } from '../../layerholm/lib/gateway/gateway-wish-send.js';
import { tempDir } from '../../tools/temp-run.mjs';
import http from 'node:http';
import { createGatewayClient } from '../../layerholm/lib/gateway/gateway-client.js';
import { apiGuestLock } from '../../layerholm/lib/printing/print-wishes.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { createWishes } from '../../layerholm/gateway/lib/wishes.js';
import { createWishSync } from '../../layerholm/gateway/lib/wish-sync.js';
import { PROTOCOL_LATEST } from '../../layerholm/gateway/lib/protocol.js';
import { createRebuild } from '../../layerholm/gateway/lib/rebuild.js';

// ---------- gateway l11 wishes ----------
// Audit run 11 (LOGIC): wishes of the guest gateway in the app - pieces instead of entries (f11-3), desired date on change (j11-1) with a guard across all fields
// (j11-3, m11-2, m11-5) and a change by the guest after acceptance (f11-5). Every case has a counter-check.

const REF = 'abcdefghijkl';
/** Discard message. @returns {void} */
function nothingL11() { /* this check does not need the message */ }
/** No gateway connected. @returns {null} */
function noGateway() { return null; }

/**
 * Valid wish of the gateway; fields can be overridden.
 * @param {Record<string, any>} [f] overridden fields of the wish
 * @returns {any}
 */
const raw = (f = {}) => rawWish(REF, f);

/** Database with the tables of the wish modules. @returns {any} */
const database = wishDatabase;

/** Import module including database. @returns {{ db: any, imp: ReturnType<typeof createWishImport> }} */
function module() {
  const db = database();
  return { db, imp: createWishImport({ db, notify: nothingL11, log: nothingL11 }) };
}

/** Take over a wish of the gateway. @param {ReturnType<typeof createWishImport>} imp @param {Record<string, any>} f @returns {void} */
const adopt = (imp, f) => imp.adopt(checkWish(raw(f), f.ref || REF));

test('f11-3: nach dem ersten von drei Stücken steht „1 von 3“, Gegenprobe: zwei Platten zu je einem Stück', () => {
  const db = database();
  db.exec("INSERT INTO wishes (id, user_id, title, qty, status) VALUES (7, 7, 'Vase', 3, 'accepted')");
  db.exec('INSERT INTO planned_prints (wish_id, qty) VALUES (7, 3)');
  assert.deepEqual(partsFrom(db, 7), { total: 3, done: 0 });
  db.exec('UPDATE planned_prints SET qty = qty - 1 WHERE wish_id = 7'); // first piece printed (queueDone)
  assert.deepEqual(partsFrom(db, 7), { total: 3, done: 1 });
  db.exec('UPDATE planned_prints SET qty = 1, done = 1 WHERE wish_id = 7'); // last piece: done = 1
  assert.deepEqual(partsFrom(db, 7), { total: 3, done: 3 });
  db.exec("INSERT INTO wishes (id, user_id, title, qty, status) VALUES (8, 7, 'Bowl', 1, 'accepted')");
  db.exec('INSERT INTO planned_prints (wish_id, qty, done) VALUES (8, 1, 1), (8, 1, 0)');
  assert.deepEqual(partsFrom(db, 8), { total: 2, done: 1 }, 'Gegenprobe: Platten zählen wie bisher');
});

test('j11-1: eine Änderung des Gasts schreibt auch den Wunschtermin (Gegenprobe: ungültiges Datum wird zu null)', () => {
  const { db, imp } = module();
  adopt(imp, { wanted_by: '2027-01-10' });
  assert.equal(db.prepare('SELECT wanted_by AS w FROM wishes').get().w, '2027-01-10');
  adopt(imp, { wanted_by: '2027-02-20', rev: 2 });
  assert.equal(db.prepare('SELECT wanted_by AS w FROM wishes').get().w, '2027-02-20');
  adopt(imp, { wanted_by: 'bald', rev: 3 });
  assert.equal(db.prepare('SELECT wanted_by AS w FROM wishes').get().w, null);
});

test('Wächter (j11-3, m11-2, m11-5): jedes Feld, das der Gast ändern kann, kommt bei der Änderung in der App an', () => {
  const { db, imp } = module();
  adopt(imp, {});
  const before = db.prepare('SELECT title, link, color, color_hex, material, qty, note, purpose, more_colors, wanted_by FROM wishes').get();
  adopt(imp, { title: 'Dose', link: 'https://example.org/x', colors: [{ name: 'Blau', hex: '#0000FF' }, { name: 'Grün', hex: null }], material: 'PETG', quantity: 5,
    note: 'new', purpose: 'deko', wanted_by: '2027-03-03', rev: 2 });
  const after = db.prepare('SELECT title, link, color, color_hex, material, qty, note, purpose, more_colors, wanted_by FROM wishes').get();
  const same = Object.keys(before).filter((k) => String(before[k]) === String(after[k]));
  assert.deepEqual(same, [], 'diese Spalten blieben bei einer Änderung des Gasts unverändert');
});

test('f11-5: Änderung nach der Annahme – die Werkstatt gilt, der Gast bekommt eine Nachricht (Gegenprobe: offener Wunsch, keine Änderung)', () => {
  const { db, imp } = module();
  adopt(imp, {});
  db.exec("UPDATE wishes SET status = 'accepted'");
  adopt(imp, { title: 'Vase blau', quantity: 5, rev: 2 });
  const w = db.prepare('SELECT title, qty, status FROM wishes').get();
  assert.deepEqual({ ...w }, { title: 'Vase', qty: 2, status: 'accepted' }, 'die App bleibt, wie sie ist');
  const m = db.prepare("SELECT text FROM wish_messages WHERE sender = 'workshop'").all();
  assert.equal(m.length, 1);
  assert.match(String(m[0].text), /Titel, Anzahl.*zu spät/);
  assert.ok(!String(m[0].text).includes('blau'), 'der Text des Gasts wird nicht wiederholt');
  adopt(imp, { title: 'Vase blau', quantity: 5, rev: 2 });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM wish_messages WHERE sender = 'workshop'").get().n, 1, 'dieselbe Änderung meldet nichts zweimal');
  const { db: db2, imp: imp2 } = module();
  adopt(imp2, {});
  adopt(imp2, { title: 'Vase blau', rev: 2 });
  assert.equal(db2.prepare('SELECT COUNT(*) AS n FROM wish_messages').get().n, 0, 'Gegenprobe: im offenen Wunsch gibt es keine „zu spät“-Nachricht');
});

/**
 * Sender with a gateway stub that accepts the state or rejects it with 400, depending on the switch.
 * @returns {Promise<{ db: any, s: any, logs: string[], switchBox: { answer: string, callLog: number } }>}
 */
async function senderWithRejection() {
  const db = database();
  db.exec(`INSERT INTO wishes (id, user_id, title, qty, status, gateway_ref) VALUES (1, 7, 'Vase', 1, 'accepted', '${REF}')`);
  const logs = /** @type {string[]} */ ([]), toggle = { answer: 'reject', callLog: 0 };
  /** Accept the state or reject it with 400 (gateway stub). @returns {Promise<{ ok: boolean, rev: number }>} */
  async function state() {
    toggle.callLog += 1;
    if (toggle.answer === 'reject') throw Object.assign(new Error('Feld ungültig'), { status: 400 });
    return { ok: true, rev: 2 };
  }
  /** Nothing to catchUp. @returns {Promise<void>} */
  async function fetchWish() { /* the wish is authoritative in the app */ }
  /** Remember the log line. @param {string} m @returns {void} */
  const log = (m) => { logs.push(m); };
  /** Client of the gateway (stub). @returns {any} */
  const client = () => ({ state: state });
  return { db, s: createWishSend({ db, client, retrieve: fetchWish, log }), logs, switchBox: toggle };
}

test('j11-13: lehnt die Pforte einen Stand ab (400), steht es im Protokoll und in der Liste der abgelehnten Wünsche; ein neuer Stand versucht es erneut', async () => {
  const { db, s, logs, switchBox: toggle } = await senderWithRejection();
  await s.dispatch();
  assert.deepEqual(s.rejected(), [REF]);
  assert.match(logs.join(', '), /alten Stand/);
  await s.dispatch();
  assert.equal(toggle.callLog, 1, 'derselbe Soll-Stand wird nicht jeden Takt neu geschickt');
  toggle.answer = 'accept';
  db.exec("UPDATE wishes SET status = 'printed'");
  await s.dispatch();
  assert.deepEqual(s.rejected(), [], 'Gegenprobe: ein angenommener Stand nimmt den Wunsch aus der Liste');
});

test('f11-2: ein in der App gelöschter Wunsch wird nach dem Zurückspielen in der Pforte wieder als gelöscht gemerkt (Gegenprobe: Wunsch ohne Pforte)', async () => {
  const { createDeleteList } = await import('../../layerholm/lib/db/delete-list.js');
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const dir = tempDir('l11-list-');
  const db = database();
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  db.exec(`INSERT INTO wishes (id, user_id, title, status, gateway_ref) VALUES (1, 7, 'Vase', 'new', '${REF}'), (2, 7, 'Dose', 'new', NULL)`);
  const list = createDeleteList({ db, DATA_DIR: dir, transaction: (/** @type {Function} */ f) => f(), deleteGuestData: nothingL11 });
  list.rememberWish(1);
  list.rememberWish(2);
  // restoring an older backup: the wish is back, the deletion marker is missing
  db.exec('DROP TABLE IF EXISTS gateway_deleted');
  assert.equal(list.applyList(), 2);
  assert.deepEqual(db.prepare('SELECT ref, done FROM gateway_deleted').all().map((r) => ({ ...r })), [{ ref: REF, done: 0 }]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wishes').get().n, 0);
});

test('a11b-2: die App nimmt je Gast nicht beliebig viele Wünsche aus der Pforte an (Gegenprobe: ein anderer Gast, ein erledigter Wunsch)', () => {
  const { db, imp } = module();
  db.exec("INSERT INTO users VALUES (8, 'Bert', 'guest')");
  /** Valid gateway number for the running count. @param {number} n @returns {string} */
  const refFrom = (n) => `${String.fromCharCode(97 + (n % 26))}${String.fromCharCode(97 + Math.floor(n / 26))}cdefghijkl`;
  for (let n = 0; n < 40; n += 1) adopt(imp, { ref: refFrom(n), title: `W${n}` });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wishes WHERE user_id = 7').get().n, 20, 'höchstens 20 neue Wünsche je 24 Stunden');
  adopt(imp, { ref: refFrom(99), ext_id: 8, name: 'Bert', title: 'Berts Wunsch' });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wishes WHERE user_id = 8').get().n, 1, 'ein anderer Gast ist nicht betroffen');
});

test('a11b-2: Dateien aus der Pforte haben ein Tageslimit je Gast und insgesamt (Gegenprobe: kleine Datei, anderer Gast)', async () => {
  const { dayLimitViolated } = await import('../../layerholm/lib/gateway/gateway-files.js');
  const db = database();
  db.exec(`CREATE TABLE gateway_files (file_id TEXT PRIMARY KEY, ref TEXT, size_bytes INTEGER, created_at TEXT)`);
  db.exec(`INSERT INTO wishes (id, user_id, title, qty, status, gateway_ref) VALUES (1, 7, 'Vase', 1, 'new', '${REF}')`);
  const MB = 1024 * 1024;
  db.prepare('INSERT INTO gateway_files VALUES (?, ?, ?, ?)').run('d1', REF, 450 * MB, new Date().toISOString());
  assert.match(String(dayLimitViolated(db, 7, 60 * MB)), /dieses Gasts/);
  assert.equal(dayLimitViolated(db, 7, 10 * MB), null);
  assert.equal(dayLimitViolated(db, 8, 60 * MB), null, 'ein anderer Gast hat sein eigenes Limit');
  db.prepare('INSERT INTO gateway_files VALUES (?, ?, ?, ?)').run('d2', 'zzzzzzzzzzzz', 4900 * MB, new Date().toISOString());
  assert.match(String(dayLimitViolated(db, 8, 60 * MB)), /aus dem Gast-Zugang/);
});

// ---------- gateway l11r wishes ----------
// Audit run 11, remaining fixes (agent RL): wishes from the gateway. a11b-2/D11 (new wish always "neu"), a11c-5/D2 (API key and guest wishes).

/** Discard message. @returns {void} */
function nothing() { /* not needed */ }

/**
 * Gateway in memory with an account and a wish.
 * @returns {{ db: any, ref: string, sync: ReturnType<typeof createWishSync> }}
 */
function gatewayWithWish() {
  const db = openDb(':memory:');
  /** Fixed clock. @returns {number} */
  const nowSec = () => 1_800_000_000;
  db.prepare('INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run('k-anna', 7, 'Anna', 'anna', 'x', nowSec());
  const { ref } = createWishes({ db, nowSec }).createWish({ kid: 'k-anna', name: 'Anna' }, { title: 'Vase' });
  return { db, ref, sync: createWishSync({ db, nowSec }) };
}

/** Wish of the gateway in the given state. @param {string} state @returns {any} */
const wish = (state) => checkWish(rawWish(REF, { state }), REF);

test('a11b-2/D11: ein neuer Wunsch steht in der App auf „neu“, gleich was die Pforte als Stand meldet (Gegenprobe: eingegangen ist ebenfalls „neu“)', () => {
  for (const state of ['accepted', 'ready_for_pickup', 'collected', 'finished', 'received']) {
    const db = wishDatabase();
    createWishImport({ db, notify: nothing, log: nothing }).adopt(wish(state));
    assert.equal(db.prepare('SELECT status FROM wishes WHERE gateway_ref = ?').get(REF).status, 'new', state);
  }
});

test('a11c-5/D2: ein API-Schlüssel darf Pforten-Gästen nicht schreiben und deren Wünsche nicht löschen; sonst bleibt alles wie vorher', () => {
  const api = { api: true };
  const human = {};
  const gatewayWish = { gateway_ref: REF };
  const appWish = { gateway_ref: null };
  assert.equal(apiGuestLock(api, gatewayWish, 'question', 'POST'), true);
  assert.equal(apiGuestLock(api, gatewayWish, '', 'DELETE'), true);
  assert.equal(apiGuestLock(api, gatewayWish, '', 'GET'), false, 'lesen bleibt');
  assert.equal(apiGuestLock(api, appWish, 'question', 'POST'), false, 'Gast der App-Einladung: wie bisher');
  assert.equal(apiGuestLock(human, gatewayWish, 'question', 'POST'), false, 'ein Mensch in der App darf');
  assert.equal(apiGuestLock(human, gatewayWish, '', 'DELETE'), false);
});

test('f11-5/D12: eine zu späte Gast-Änderung setzt den Merker „spaet“ am Wunsch; ein anderer Merker bleibt, ohne Änderung kein Merker', () => {
  const db = wishDatabase();
  const imp = createWishImport({ db, notify: nothing, log: nothing });
  imp.adopt(wish('received'));
  db.exec("UPDATE wishes SET status = 'accepted'");
  imp.adopt(checkWish(rawWish(REF, { rev: 2 }), REF));
  assert.equal(db.prepare('SELECT guest_hint FROM wishes').get().guest_hint, null, 'nichts geändert: kein Merker');
  imp.adopt(checkWish(rawWish(REF, { rev: 3, title: 'Andere Vase' }), REF));
  assert.equal(db.prepare('SELECT guest_hint FROM wishes').get().guest_hint, 'late');
  db.exec("UPDATE wishes SET guest_hint = 'answer'");
  imp.adopt(checkWish(rawWish(REF, { rev: 4, title: 'Noch eine' }), REF));
  assert.equal(db.prepare('SELECT guest_hint FROM wishes').get().guest_hint, 'answer', 'ein vorhandener Merker bleibt');
});

test('a message of the guest leaves a new wish new, unread and noticed; only changed fields make it "changed"', () => {
  const db = wishDatabase(), noticed = /** @type {string[]} */ ([]);
  const imp = createWishImport({ db, notify: (kind) => noticed.push(kind), log: nothing });
  imp.adopt(wish('received'));
  const written = wish('received');
  written.messages = [{ id: 1, sender: 'guest', text: 'Bitte in Glanz', at: 0 }];
  imp.adopt(written);
  /** The only wish, as the workshop sees it. */
  const row = () => ({ ...db.prepare('SELECT status, guest_hint, seen FROM wishes').get() });
  assert.deepEqual(row(), { status: 'new', guest_hint: null, seen: 0 });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM wish_messages WHERE sender = 'guest'").get().n, 1);
  assert.deepEqual(noticed, ['new', 'message']);
  imp.adopt(checkWish(rawWish(REF, { rev: 2, title: 'Andere Vase' }), REF));
  assert.equal(row().status, 'changed', 'a changed field is a change');
});

test('f11-5/D12: die App schickt ab der Annahme ihre Fassung (nur gültige Werte), vorher nicht', () => {
  const w = { status: 'accepted', title: ' Vase ', link: 'javascript:alert(1)', material: 'PLA', qty: 3 };
  const expected = { title: 'Vase', link: null, material: 'PLA', quantity: 3, colors: [], note: null, purpose: null, wanted_by: null };
  assert.deepEqual(versionFrom(w), { edition: expected }, 'unsicherer Link fällt weg');
  assert.equal(versionFrom({ ...w, link: 'https://example.org/a' }).edition?.link, 'https://example.org/a');
  assert.deepEqual(versionFrom({ ...w, status: 'new' }), {}, 'solange der Gast ändern darf, schickt die App nichts');
  assert.deepEqual(versionFrom({ ...w, title: '  ' }), {});
});

test('f11-5/D12: die Pforte übernimmt die Fassung der App und lehnt Ungültiges ab; Protokollnummer ab 7', () => {
  const u = gatewayWithWish();
  u.sync.state({ ref: u.ref, edition: { title: 'Vase blau', link: null, material: 'PETG', quantity: 4 } });
  const z = u.db.prepare('SELECT title, material, quantity, rev FROM wishes WHERE ref = ?').get(u.ref);
  assert.deepEqual({ ...z }, { title: 'Vase blau', material: 'PETG', quantity: 4, rev: 2 });
  assert.throws(() => u.sync.state({ ref: u.ref, edition: { title: '', link: null, material: null, quantity: 1 } }), /Titel/);
  assert.throws(() => u.sync.state({ ref: u.ref, edition: { title: 'x', quantity: 1, evilInput: 1 } }), /edition/);
  assert.ok(PROTOCOL_LATEST >= 7);
});

test('f11-x1: the gateway number of a wish is unique per wish, an old index is replaced', () => {
  const db = wishDatabase();
  db.prepare("INSERT INTO wishes (user_id, user_name, title, qty, status, gateway_ref) VALUES (7, 'Anna', 'Vase', 1, 'new', ?)").run(REF);
  assert.throws(() => db.prepare("INSERT INTO wishes (user_id, user_name, title, qty, status, gateway_ref) VALUES (7, 'Anna', 'Vase', 1, 'new', ?)").run(REF), /UNIQUE/);
  db.prepare("INSERT INTO wishes (user_id, user_name, title, qty, status) VALUES (7, 'Anna', 'without gateway 1', 1, 'new')").run();
  db.prepare("INSERT INTO wishes (user_id, user_name, title, qty, status) VALUES (7, 'Anna', 'without gateway 2', 1, 'new')").run();
  // legacy data: index without UNIQUE and no duplicate -> becomes unique
  db.exec('DROP INDEX wishes_gateway_ref; CREATE INDEX wishes_gateway_ref ON wishes(gateway_ref)');
  databaseNewStart(db);
  assert.match(String(db.prepare("SELECT sql FROM sqlite_master WHERE name = 'wishes_gateway_ref'").get().sql), /UNIQUE/);
  // legacy data with a duplicate: the old index stays, nothing breaks
  db.exec('DROP INDEX wishes_gateway_ref; CREATE INDEX wishes_gateway_ref ON wishes(gateway_ref)');
  db.prepare("INSERT INTO wishes (user_id, user_name, title, qty, status, gateway_ref) VALUES (7, 'Anna', 'Double', 1, 'new', ?)").run(REF);
  databaseNewStart(db);
  assert.doesNotMatch(String(db.prepare("SELECT sql FROM sqlite_master WHERE name = 'wishes_gateway_ref'").get().sql), /UNIQUE/);
});

/**
 * Set the wish module on the database once more (like a restart of the app).
 * @param {any} db
 * @returns {void}
 */
function databaseNewStart(db) {
  createGatewayWishes({ db, gateway: () => null, notify: nothing, log: nothing }).onDeleted('zzzzzzzzzzzz');
}

test('j11-2: ein gesendeter Stand steht als Infozeile ohne Namen im Protokoll, ein abgelehnter als Warnung', async () => {
  const db = wishDatabase();
  db.exec(`INSERT INTO wishes (id, user_id, user_name, title, qty, status, gateway_ref) VALUES (1, 7, 'Anna', 'Vase', 1, 'accepted', '${REF}')`);
  const warn = /** @type {string[]} */ ([]), info = /** @type {string[]} */ ([]);
  /** Accept the state (gateway stub). @returns {Promise<{ ok: boolean, rev: number }>} */
  async function state() { return { ok: true, rev: 4 }; }
  /** Nothing to catchUp. @returns {Promise<void>} */
  async function fetchWish() { /* not needed */ }
  /** Remember the warning. @param {string} m @returns {void} */
  function warnFn(m) { warn.push(m); }
  /** Remember the info. @param {string} m @returns {void} */
  function infos(m) { info.push(m); }
  const s = createWishSend({ db, client: () => /** @type {any} */ ({ state }), retrieve: fetchWish, log: warnFn, info: infos });
  await s.dispatch();
  assert.equal(info.length, 1);
  assert.ok(info[0].includes(`Wunsch ${REF} gesendet (Stand Angenommen, Revision 4)`), info[0]);
  assert.doesNotMatch(info[0], /Anna|Vase/, 'weder Name noch Titel');
  assert.equal(warn.length, 0, 'Gegenprobe: nichts auf der Warnstufe');
});

/** Internal port of a gateway with one wish; the log calls are collected. @returns {Promise<any>} */
async function internalPort() {
  const { createHandler } = await import('../../layerholm/gateway/lib/handler.js');
  const { createNonceStorage } = await import('../../layerholm/gateway/lib/signature.js');
  const { db, ref } = gatewayWithWish();
  const key = Buffer.alloc(32, 7), lines = [];
  const config = { maxBodyBytes: 100000, windowSec: 300, files: false };
  const handler = createHandler({ db, config, key, keyVersion: 1, nonces: createNonceStorage(300), log: (kind, fields) => lines.push({ kind, ...fields }) });
  const server = http.createServer(handler.internal);
  await new Promise((done) => server.listen(0, '127.0.0.1', () => done(null)));
  const client = createGatewayClient({ address: `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`, key });
  /** End the internal port. @returns {void} */
  const close = () => { server.closeAllConnections(); server.close(); };
  return { ref, lines, client, close };
}

test('j11-2: the gateway writes one line per state with number, state and revision, and one per refused state with the status', async () => {
  const gateway = await internalPort();
  try {
    await gateway.client.state({ ref: gateway.ref, state: 'accepted' });
    await assert.rejects(gateway.client.state({ ref: 'zzzzzzzzzzzz', state: 'accepted' }));
    const lines = gateway.lines.filter((l) => l.kind.startsWith('state_'));
    assert.deepEqual(lines, [{ kind: 'state_set', ref: gateway.ref, state: 'accepted', rev: 2 }, { kind: 'state_rejected', ref: 'zzzzzzzzzzzz', status: 404 }]);
  } finally { gateway.close(); }
});

test('D12: höhere Revision aus der Pforte, die von der App stammt (nach dem Zurückspielen der App), wird ohne 409 übernommen; die App gilt', async () => {
  const db = wishDatabase();
  db.exec(`INSERT INTO wishes (id, user_id, title, qty, status, gateway_ref, gateway_rev, gateway_sent) VALUES (1, 7, 'Vase', 1, 'accepted', '${REF}', 1, '{"alt":1}')`);
  const client = {
    /** One row: gateway is at rev 5 (set by the app), state "fertig", the restored app only knows "angenommen". */
    wishReconcile: async () => ({ more: false, wishes: [{
      ref: REF, ext_id: 7, rev: 5, app_rev: 5, state: 'finished', parts_done: 0, parts_total: 0, guest_messages: 0, workshop_messages_app: 0 }] }),
    /** Send nothing further. */
    runCommand: async () => ({}), state: async () => { throw new Error('hier nicht gesendet'); },
  };
  const w = createGatewayWishes({ db, gateway: () => /** @type {any} */ ({ connection: { client } }), notify: nothing, log: nothing });
  await w.reconcile().catch(() => { /* sending afterwards is not part of the check here */ });
  const z = db.prepare('SELECT gateway_rev, gateway_sent FROM wishes WHERE id = 1').get();
  assert.equal(z.gateway_rev, 5, 'Revision nachgezogen, kein 409 nötig');
  assert.equal(z.gateway_sent, null, 'der Stand der App wird neu gesendet, weil die Pforte „fertig“ zeigt');
});

test('D12 (Gegenprobe): eine höhere Revision vom Gast (rev über app_rev) zieht die Revision nicht nach, sondern holt den Wunsch', async () => {
  const db = wishDatabase();
  db.exec(`INSERT INTO wishes (id, user_id, title, qty, status, gateway_ref, gateway_rev) VALUES (1, 7, 'Vase', 1, 'new', '${REF}', 1)`);
  const callLog = /** @type {string[]} */ ([]);
  const client = {
    /** Guest has changed: rev 3, app_rev 0. */
    wishReconcile: async () => ({ more: false, wishes: [{
      ref: REF, ext_id: 7, rev: 3, app_rev: 0, state: 'received', parts_done: 0, parts_total: 0, guest_messages: 0, workshop_messages_app: 0 }] }),
    /** Fetch wish. */
    wish: async (/** @type {string} */ ref) => { callLog.push(ref); throw Object.assign(new Error('x'), { status: 404 }); },
    runCommand: async () => ({}), state: async () => ({ ok: true, rev: 3 }),
  };
  const w = createGatewayWishes({ db, gateway: () => /** @type {any} */ ({ connection: { client } }), notify: nothing, log: nothing });
  await w.reconcile().catch(() => { /* the rest does not matter */ });
  assert.deepEqual(callLog, [REF], 'der Wunsch wird aus der Pforte geholt');
});

// ---------- gateway l11 wish create ----------
// Audit run 11 (a11b-5): a wish form submitted twice results in one wish as long as the form's ID is the same.

const T0 = 1_800_000_000;
const HASH = `scrypt$${'a'.repeat(32)}$${'b'.repeat(64)}`;

/**
 * Gateway with an account and the wish module; time can be set.
 * @returns {{ db: any, w: any, account: { kid: string }, time: { atSec: number } }}
 */
function layout() {
  const db = openDb(':memory:');
  const time = { atSec: T0 };
  /** Current time of the stub. @returns {number} */
  const nowSec = () => time.atSec;
  createRebuild({ db, nowSec }).rebuildAccounts({ accounts: [{ ext_id: 1, name: 'anna', pass_hash: HASH, password_strong: 1, totp_secret: null, totp_last: null,
    recovery_hashes: [],
    status: 'active', expires_at: null, permanent: 1 }] });
  const kid = String(db.prepare('SELECT id FROM accounts WHERE ext_id = 1').get().id);
  return { db, w: createWishes({ db, nowSec }), account: { kid }, time };
}

test('a11b-5: gleiche Kennung ergibt einen Wunsch, andere Kennung oder keine Kennung einen neuen; nach zehn Minuten zählt die Kennung nicht mehr', () => {
  const { db, w, account, time } = layout();
  const form = { title: 'Vase', quantity: 1, request_id: 'a1b2c3d4e5f60708' };
  const a = w.createWish(account, form), b = w.createWish(account, form);
  assert.equal(a.ref, b.ref);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wishes').get().n, 1);
  assert.notEqual(w.createWish(account, { ...form, request_id: 'ffffffffffffffff' }).ref, a.ref, 'andere Kennung: neuer Wunsch');
  assert.notEqual(w.createWish(account, { title: 'Vase', quantity: 1 }).ref, a.ref, 'ohne Kennung: wie bisher ein neuer Wunsch');
  time.atSec += 601;
  assert.notEqual(w.createWish(account, form).ref, a.ref, 'nach der Frist gilt die Kennung nicht mehr');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wishes').get().n, 4);
});

// ---------- gateway d2 wishes ----------
// Audit run 11, round 2 (f2-2): a too-late change by the guest is noticed for every field the guest can change, and the app sends its version back for it too.

/** Import together with a database with an accepted wish. */
function accepted() {
  const db = wishDatabase();
  const imp = createWishImport({ db, notify: nothing, log: nothing });
  /** Take over the gateway's version. */
  const adopt = (/** @type {Record<string, any>} */ f) => imp.adopt(checkWish(rawWish(REF, f), REF));
  adopt({ wanted_by: '2027-01-10', purpose: 'deko' });
  db.exec("UPDATE wishes SET status = 'accepted'");
  return { db, adoptFn: adopt };
}
/** Messages of the workshop from the app database. */
const messages = (/** @type {any} */ db) => db.prepare("SELECT text FROM wish_messages WHERE sender = 'workshop'").all().map((m) => String(m.text));

for (const [field, change, name] of /** @type {Array<[string, Record<string, any>, RegExp]>} */ ([
  ['Farben', { colors: [{ name: 'Grün', hex: '#00FF00' }] }, /Farben/],
  ['zweite Farbe', { colors: [{ name: 'Rot', hex: '#FF0000' }, { name: 'Blau', hex: null }] }, /Farben/],
  ['Notiz', { note: 'ganz anders' }, /Notiz/],
  ['Zweck', { purpose: 'outside' }, /Zweck/],
  ['Wunschtermin', { wanted_by: '2027-05-05' }, /Wunschtermin/],
])) {
  test(`f2-2: zu späte Änderung an „${field}“ wird erkannt (Merker, Nachricht), die App bleibt`, () => {
    const { db, adoptFn: adopt } = accepted();
    const before = { ...db.prepare('SELECT color, color_hex, note, purpose, more_colors, wanted_by FROM wishes').get() };
    adopt({ wanted_by: '2027-01-10', purpose: 'deko', ...change, rev: 2 });
    assert.deepEqual({ ...db.prepare('SELECT color, color_hex, note, purpose, more_colors, wanted_by FROM wishes').get() }, before);
    assert.equal(db.prepare('SELECT guest_hint AS h FROM wishes').get().h, 'late');
    const m = messages(db);
    assert.equal(m.length, 1);
    assert.match(m[0], name);
  });
}

test('f2-2: Gegenprobe – eine Änderung ohne neuen Inhalt meldet nichts, auch bei Farbe, Notiz, Zweck und Termin', () => {
  const { db, adoptFn: adopt } = accepted();
  adopt({ wanted_by: '2027-01-10', purpose: 'deko', rev: 2 });
  assert.equal(messages(db).length, 0);
  assert.equal(db.prepare('SELECT guest_hint AS h FROM wishes').get().h, null);
});

test('f2-2: die Fassung der App enthält Farben, Notiz, Zweck und Wunschtermin (ohne die Beratungszeile), erst ab der Annahme', () => {
  const w = { title: 'Vase', link: null, material: 'PLA', qty: 2, status: 'accepted', color: 'Rot', color_hex: '#ff0000', more_colors: '[{"color":"Blau","hex":"#0000ff"}]',
    note: 'hi\nBeratung in der Pforte: Vorschlag PETG (robust)', purpose: 'decor', wanted_by: '2027-01-10' };
  assert.deepEqual(versionFrom(w).edition, { title: 'Vase', link: null, material: 'PLA', quantity: 2, colors: [{ name: 'Rot', hex: '#ff0000' }, { name: 'Blau', hex: '#0000ff' }],
    note: 'hi', purpose: 'decor', wanted_by: '2027-01-10' });
  assert.deepEqual(versionFrom({ ...w, status: 'new' }), {}, 'Gegenprobe: im offenen Wunsch gibt es keine Fassung');
  const empty = versionFrom({ title: 'X', status: 'accepted', qty: 1 }).edition;
  assert.deepEqual({ ...empty }, { title: 'X', link: null, material: null, quantity: 1, colors: [], note: null, purpose: null, wanted_by: null });
});
