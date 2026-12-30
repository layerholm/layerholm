// App side of the guest gateway: sync with the gateway

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createGatewayLink, checkCapsuleAccount } from '../../layerholm/lib/gateway/gateway-link.js';
import { createGatewayCollector, createGatewayClient, errorReason, networkReason, EVENTS_PER_ANSWER_MAX } from '../../layerholm/lib/gateway/gateway-client.js';
import { createGatewayGuestDeleter, guestNamesRemove, DELETED_NAME, DELETIONS_PER_HOUR, namesKey } from '../../layerholm/lib/gateway/gateway-guest-delete.js';
import { startGuestGateway } from '../../layerholm/lib/gateway/gateway-start.js';
import { fixedPort } from '../helpers.mjs';
import { separateStub, APP_TABLES, eventRow, account, folder, stub, clientWithCapsules, page } from './gateway-stubs.mjs';
import { PROTOCOL_LATEST } from '../../layerholm/shared/protocol.js';
import { gatewayFilesPutBack } from '../../layerholm/lib/core/package-info.js';

// ---------- gateway link ----------
// App side of the guest gateway, round 2 of audit run 10: unusable accounts do not stop the sync (f2d2-1), new gateway database (bt2d2-04),
// error text and cause of the gateway (j2d2-2/3), capsule name sanitized (a2bd2-6), guest deletes their account (c2d2-01). With stubs, no network except 127.0.0.1.

const KEY = Buffer.alloc(32, 3);

test('f2d2-1: ein Konto mit unbrauchbarer Form wird gemeldet, übersprungen und quittiert – das nächste gute Ereignis kommt durch', async () => {
  const gut = account({ account_id: 'aaaaaaaaaaaaaaaa', name: 'Gut', ext_id: 6 });
  const bad = account({ account_id: 'bbbbbbbbbbbbbbbb', totp_secret: 'ab' });
  const acknowledged = [];
  const messages = [];
  const client = {
    events: async () => ({ events: [eventRow(1, 'account_created', 'bbbbbbbbbbbbbbbb'), eventRow(2, 'account_created', 'aaaaaaaaaaaaaaaa')],
      invalid: [], until_seq: 2, open: 2, db_id: null }),
    capsule: async (id) => [id === 'aaaaaaaaaaaaaaaa' ? gut : bad],
    /** Remember the acknowledgement. */
    receipt: async (until) => { acknowledged.push(until); },
  };
  const an = createGatewayLink({ dir: folder(), client, log: (m) => messages.push(m) });
  const collector = createGatewayCollector({ client, handleEvent: an.handleEvent });
  assert.equal(await collector.once(), 2);
  assert.deepEqual(acknowledged, [2], 'trotz des schlechten Kontos bis Nummer 2 quittiert');
  assert.deepEqual(an.accounts().map((k) => k.name), ['Gut']);
  assert.equal(collector.status().skipped, 1);
  assert.ok(messages.some((m) => m.includes('Ereignis 1') && m.includes('Geheimnis')), messages.join('|'));
});

test('f2d2-1 Gegenprobe: ein Netzfehler beim Holen der Kapsel ist kein Formfehler – nicht quittieren, wiederholen', async () => {
  const acknowledged2 = [];
  const client = { events: async () => ({ events: [eventRow(1, 'account_created', 'bbbbbbbbbbbbbbbb')], invalid: [], until_seq: 1, open: 1, db_id: null }) };
  const broken = { ...client,
    /** Fetching the capsule fails. */
    capsule: async () => { throw new Error('Pforte nicht erreichbar'); },
    /** Remember the acknowledgement. */
    receipt: async (b) => { acknowledged2.push(b); } };
  const collector2 = createGatewayCollector({ client: broken, handleEvent: createGatewayLink({ dir: folder(), client: broken }).handleEvent });
  await assert.rejects(collector2.once(), /nicht erreichbar/);
  assert.deepEqual(acknowledged2, []);
});

test('Kapsel-Konto: Name ohne Steuer- und Richtungszeichen (a2bd2-6), Geheimnis nur in der Form der Pforte (f2d2-1)', () => {
  assert.equal(checkCapsuleAccount(account({ name: 'Zoe\u202Efdp.exe\u0000' })).name, 'Zoe fdp.exe');
  assert.throws(() => checkCapsuleAccount(account({ name: '\u202E\u0007' })), /ext_id\/name/);
  for (const g of ['ab', 'abcdefghijklmnop', 'A'.repeat(65), 'ABC!ABC!ABC!ABC!']) assert.throws(() => checkCapsuleAccount(account({ totp_secret: g })), /Geheimnis/, g);
  assert.equal(checkCapsuleAccount(account({ totp_secret: 'A'.repeat(32) })).secret.totp_secret, 'A'.repeat(32));
});

/** Setup for bt2d2-04: old capsule of an earlier database, collector with a counting sync. */
async function newDatabaseLayout() {
  const queue = [], requested = [];
  const client = {
    /** Answers in order, remember the numbers asked for. */
    events: async (since) => { requested.push(since); return queue.shift(); },
    capsule: async () => [account({ account_id: 'cccccccccccccccc', name: 'Neu', ext_id: 9 })],
    /** Acknowledgement without effect. */
    receipt: async () => {},
  };
  const dir = folder();
  const an = createGatewayLink({ dir, client });
  // old capsule of an earlier database
  await an.handleEvent(eventRow(1, 'account_created', 'cccccccccccccccc'));
  an.handleEvent.afterPage();
  fs.writeFileSync(path.join(dir, 'gateway-capsules.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(dir, 'gateway-capsules.json'), 'utf8')),
    dddddddddddddddd: { ext_id: 1, name: 'Alt', capsule: 'v1.x.y.z' } }));
  const an2 = createGatewayLink({ dir, client });
  const counter = { syncs: 0 };
  /** Count the sync and run it. */
  const countingSync = async () => { counter.syncs += 1; await an2.reconcile(); };
  const collector = createGatewayCollector({ client, handleEvent: an2.handleEvent, reconcile: countingSync });
  /** Empty answer of the gateway with the database ID. */
  const empty = (db, until = 3) => ({ events: [], invalid: [], until_seq: until, open: 0, db_id: db });
  return { answers: queue, requestedCount: requested, an2, collector, counters: counter, empty: empty };
}

test('bt2d2-04: erste Antwort nach dem Start → ein Abgleich, die Kapsel einer unbekannten Datenbank bleibt (a3bd3-2); gleiche Kennung → kein weiterer', async () => {
  const { answers: queue, an2, collector, counters: counter, empty: empty } = await newDatabaseLayout();
  queue.push(empty('a'.repeat(24)));
  await collector.once();
  assert.equal(counter.syncs, 1, 'erste Antwort nach dem Start: ein Abgleich');
  assert.deepEqual(an2.accounts().map((k) => k.name).sort(), ['Alt', 'Neu'], 'die Kapsel, die die Pforte nicht kennt, bleibt erhalten (nur die App hat sie noch)');
  queue.push(empty('a'.repeat(24)));
  await collector.once();
  assert.equal(counter.syncs, 1, 'gleiche Kennung: kein Abgleich');
});

test('bt2d2-04: Pforte neu aufgebaut (andere Kennung) → Abgleich, Nummern von vorn', async () => {
  const { answers: queue, requestedCount: requested, collector, counters: counter, empty: empty } = await newDatabaseLayout();
  queue.push(empty('a'.repeat(24)));
  await collector.once();
  // gateway rebuilt: different ID, the numbers start at 1 - even if the answer with the old "seit" is empty
  queue.push(empty('b'.repeat(24), 3), { events: [eventRow(1, 'account_created', 'cccccccccccccccc')], invalid: [], until_seq: 1, open: 1, db_id: 'b'.repeat(24) });
  assert.equal(await collector.once(), 1, 'Ereignis Nr. 1 der neuen Datenbank wird geholt');
  assert.equal(counter.syncs, 2);
  assert.deepEqual(requested.slice(-2), [3, 0], 'neu gefragt ab Nummer 0');
});

test('Pforte ohne Kennung (ältere Fassung): die alte Notlösung bleibt (offene Ereignisse, aber keines hinter „seit“ → von vorn)', async () => {
  const requested = [];
  const queue = [{ events: [eventRow(1, 'x')], invalid: [], until_seq: 3, open: 0, db_id: null }, { events: [], invalid: [], until_seq: 3, open: 2, db_id: null },
    { events: [eventRow(1, 'x'), eventRow(2, 'x')], invalid: [], until_seq: 2, open: 2, db_id: null }];
  const client = {
    /** Answers in order, the last one stays. */
    events: async (s) => { requested.push(s); return queue[Math.min(requested.length - 1, 2)]; },
    /** Acknowledgement without effect. */
    receipt: async () => {} };
  /** Event without effect. */
  const nothing = async () => {};
  const collector = createGatewayCollector({ client, handleEvent: nothing });
  await collector.once();
  await collector.once();
  assert.equal(await collector.once(), 2);
  assert.deepEqual(requested, [0, 3, 0]);
});

test('j2d2-2/3: Fehlertext und Ursache der Pforte kommen in der Meldung an', async () => {
  assert.equal(errorReason('{"fehler":"Feld konto_laeuft_ab_am ungültig."}'), ': Feld konto_laeuft_ab_am ungültig.');
  assert.equal(errorReason('kein json'), '');
  assert.equal(errorReason('{"fehler":5}'), '');
  assert.equal(errorReason('{"fehler":"a\\u0007b"}'), ': a b', 'Steuerzeichen raus');
  assert.equal(networkReason(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })), 'ECONNREFUSED');
  assert.equal(networkReason(Object.assign(new Error('x'), { name: 'TimeoutError' })), 'Zeitüberschreitung');
  /** Client with a stub for fetch. */
  const withValue = (fetchFn) => createGatewayClient({ address: 'http://127.0.0.1:3101', key: KEY, fetchFn });
  /** Answer of the stub with status and text. */
  const answer = (status, text) => async () => new Response(text, { status, headers: { 'content-type': 'application/json' } });
  await assert.rejects(withValue(answer(400, '{"error":"Feld konto_laeuft_ab_am ungültig."}')).runCommand('account_block', {}),
    /Gast-Zugang antwortet mit 400: Feld konto_laeuft_ab_am ungültig\./);
  await assert.rejects(withValue(answer(500, '<html>')).receipt(1), /Gast-Zugang antwortet mit 500$/);
  await assert.rejects(withValue(async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); }).receipt(1),
    /Adresse http:\/\/127\.0\.0\.1:3101 nicht erreichbar \(ECONNREFUSED\)/);
});

test('c2d2-01: Selbstlöschung in der Pforte ruft die App-Löschung mit dem Namen aus der Kapsel; sonst nicht ohne Spur', async () => {
  const client = { capsule: async () => [account({ account_id: 'eeeeeeeeeeeeeeee', name: 'Mia', ext_id: 12 })] };
  const callLog = [];
  const messages = [];
  const an = createGatewayLink({ dir: folder(), client, onSelfDelete: (g) => callLog.push(g), log: (m) => messages.push(m) });
  await an.handleEvent(eventRow(1, 'account_created', 'eeeeeeeeeeeeeeee'));
  an.handleEvent.afterPage();
  await an.handleEvent(eventRow(2, 'account_deleted', null, { ext_id: 12, self: false, expired: true }));
  assert.deepEqual(callLog, [{ extId: 12, name: 'Mia', kind: 'expired', counters: undefined }], 'abgelaufen und von der Pforte gelöscht: die App räumt ihren Teil mit (l11 E4)');
  callLog.length = 0;
  assert.equal(an.accounts().length, 0, 'die Kapsel ist trotzdem weg');
  await an.handleEvent(eventRow(3, 'account_deleted', null, { ext_id: 12, self: true }));
  assert.deepEqual(callLog, [], 'keine Kapsel mehr, kein Name: nichts anfassen');
  assert.ok(messages.some((m) => m.includes('Konto 12') && m.includes('nicht angefasst')));
  // with capsule
  await an.handleEvent(eventRow(4, 'account_created', 'eeeeeeeeeeeeeeee'));
  an.handleEvent.afterPage();
  await an.handleEvent(eventRow(5, 'account_deleted', null, { ext_id: 12, self: true }));
  assert.deepEqual(callLog, [{ extId: 12, name: 'Mia', kind: 'self', counters: undefined }]);
  assert.equal(an.accounts().length, 0);
});

test('c2d2-01: wirft die App-Löschung, bleibt die Kapsel (das Ereignis kommt wieder)', async () => {
  const client = { capsule: async () => [account({ account_id: 'eeeeeeeeeeeeeeee', name: 'Mia', ext_id: 12 })] };
  /** App deletion fails. */
  const plateFull = () => { throw new Error('Platte voll'); };
  const an2 = createGatewayLink({ dir: folder(), client, onSelfDelete: plateFull });
  await an2.handleEvent(eventRow(1, 'account_created', 'eeeeeeeeeeeeeeee'));
  an2.handleEvent.afterPage();
  await assert.rejects(an2.handleEvent(eventRow(2, 'account_deleted', null, { ext_id: 12, self: true })), /Platte voll/);
  assert.equal(an2.accounts().length, 1);
});

/** Database with the tables that the deletion touches. */
function appDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`${APP_TABLES}
    INSERT INTO users VALUES (3, 'Mia', 'guest'), (1, 'Admin', 'admin'), (4, 'Ben', 'guest');
    INSERT INTO sessions VALUES ('t', 3);
    INSERT INTO projects VALUES (1, 'Halter', 'Bitte in Rot, Tel 0151 123\nhttps://x.example/modell\nWerkstatt: PETG, Mia holt ab', 'Mia'), (2, 'Fremd', 'Notiz von Ben', 'Ben');
    INSERT INTO wishes VALUES (1, 3, 'Mia', 'Bitte in Rot, Tel 0151 123', 'https://x.example/modell', 1),
    (2, 3, 'Mia', 'noch offen', NULL, NULL), (3, 4, 'Ben', 'Notiz von Ben', NULL, 2);`);
  return db;
}

test('c2d2-01: Name, Nachricht und Link des Gasts verschwinden aus Wünschen und Projektnotizen, andere Gäste und Zeilen des Admins bleiben', () => {
  const db = appDb();
  const z = guestNamesRemove(db, 3, 'Mia');
  assert.deepEqual(z, { wishes: 2, projects: 1 });
  assert.deepEqual(db.prepare('SELECT user_name FROM wishes ORDER BY id').all().map((r) => r.user_name), [DELETED_NAME, DELETED_NAME, 'Ben']);
  const p = db.prepare('SELECT notes, person FROM projects WHERE id = 1').get();
  assert.equal(p.person, DELETED_NAME);
  assert.equal(p.notes, 'Werkstatt: PETG, Mia holt ab', 'Freitext des Admins bleibt, auch mit dem Namen darin (kein Teilstring, f3d3-01)');
  assert.deepEqual({ ...db.prepare('SELECT notes, person FROM projects WHERE id = 2').get() }, { notes: 'Notiz von Ben', person: 'Ben' });
});

/** Deleter with a record of the calls. */
const deleterBuild = (settings = {}) => {
  const db = appDb();
  const deleted = [];
  const log = [];
  const f = createGatewayGuestDeleter({ db, getSettings: () => settings, transaction: (fn) => fn(), log: (m) => log.push(m),
    guestRemove: separateStub(db, guestNamesRemove) });
  return { db, f, deletedIds: deleted, log };
};

test('c2d2-01: Löscher – Rolle und Name müssen passen', () => {
  const build = deleterBuild;
  const a = build();
  assert.equal(a.f({ extId: 3, name: 'mia' }), 'deleted', 'Groß-/Kleinschreibung des Namens zählt nicht');
  assert.equal(a.db.prepare('SELECT COUNT(*) n FROM wishes WHERE user_id = 3').get().n, 0, 'Wünsche sind vom Konto getrennt');
  assert.equal(a.db.prepare('SELECT COUNT(*) n FROM wishes').get().n, 3, 'aber nicht gelöscht (a3bd3-3)');
  assert.ok(a.log.some((m) => /Konto 3|App-Konto 3/.test(m)), 'jede Löschung steht im Protokoll');
  assert.equal(a.db.prepare('SELECT COUNT(*) n FROM users WHERE id = 3').get().n, 0);
  assert.equal(a.db.prepare('SELECT COUNT(*) n FROM sessions WHERE user_id = 3').get().n, 0);
  assert.equal(a.db.prepare('SELECT user_name FROM wishes WHERE id = 1').get().user_name, DELETED_NAME);
  const b = build();
  assert.equal(b.f({ extId: 1, name: 'Admin' }), 'skipped', 'ein Admin wird nie gelöscht');
  assert.equal(b.f({ extId: 3, name: 'Ben' }), 'skipped', 'falscher Name für diese Nummer');
  assert.equal(b.f({ extId: 99, name: 'Niemand' }), 'skipped');
  assert.equal(b.log.length, 3);
  assert.equal(b.db.prepare('SELECT COUNT(*) n FROM users').get().n, 3);
});

test('c2d2-01: Schalter gateway_guest_delete=0 lässt die App-Daten stehen; scheitert die Löschung, bleibt alles', () => {
  const build = deleterBuild;
  const c = build({ gateway_guest_delete: 0 });
  assert.equal(c.f({ extId: 3, name: 'Mia' }), 'off');
  assert.equal(c.db.prepare('SELECT COUNT(*) n FROM users WHERE id = 3').get().n, 1, 'Schalter aus: nichts verändert');
  assert.equal(build({ gateway_guest_delete: 1 }).f({ extId: 3, name: 'Mia' }), 'deleted');
  // if one step fails, everything stays (transaction): here the sessions table is missing
  const db = appDb();
  db.exec('DROP TABLE sessions');
  /** Real transaction with rollback. */
  const transaction = (fn) => { db.exec('BEGIN'); try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } };
  const f = createGatewayGuestDeleter({ db, getSettings: () => ({}), transaction,
    guestRemove: separateStub(db, guestNamesRemove) });
  assert.throws(() => f({ extId: 3, name: 'Mia' }), /sessions/);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM users WHERE id = 3').get().n, 1);
  assert.equal(db.prepare('SELECT user_name FROM wishes WHERE id = 1').get().user_name, 'Mia', 'auch die Namen sind nicht verändert');
});

/** Gateway stub that answers everything valid and empty. @param {number} port */
async function startStub(port) {
  const srv = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    const empty = JSON.stringify({ protocol: PROTOCOL_LATEST, events: [], until_seq: 0, open: 0, db_id: 'abcdef0123456789' });
    res.end(/^\/sync\/(konten-kapsel|accounts-capsule)/.test(req.url || '') ? (/accounts-capsule/.test(req.url || '') ? '{"accounts":[]}' : '{"konten":[]}') : empty);
  });
  await new Promise((r) => { srv.listen(port, '127.0.0.1', r); });
  return srv;
}

/** Waits up to five seconds for a condition. @param {() => boolean} bed */
/** Generous upper bound (60 s): under load 5 s were not enough; a passing test returns as soon as the condition holds. @param {() => any} bed */
async function wait(bed) { for (let i = 0; i < 2400 && !bed(); i++) await new Promise((r) => { setTimeout(r, 25); }); }

test('j2d2-3: Störung mit Ursache im Protokoll, Wiederholung höchstens einmal je Zeitraum, „wieder verbunden“ bei Rückkehr', async () => {
  const dir = folder();
  const key = path.join(dir, 'k.json');
  fs.writeFileSync(key, JSON.stringify({ key: KEY.toString('hex') }));
  const port = await fixedPort(); // outside the range of outgoing connections: first nobody listens (ECONNREFUSED), later the stub
  const messages = [], events = [];
  const p = startGuestGateway({ env: { GATEWAY_URL: `http://127.0.0.1:${port}`, GATEWAY_KEY_FILE: key }, dataDir: dir, featOn: () => true, intervalMs: 25,
    log: (m) => messages.push(m), event: (level, text) => events.push([level, text]) });
  assert.ok(p);
  await wait(() => events.length > 0);
  assert.match(events[0][1], new RegExp(`^Gast-Zugang: Adresse http://127\\.0\\.0\\.1:${port} nicht erreichbar \\(ECONNREFUSED\\)$`));
  assert.equal(events[0][0], 'warn');
  await wait(() => p.status().errors >= 6);
  assert.ok(p.status().errors >= 6, 'weitere Versuche sind gescheitert');
  assert.equal(events.filter((e) => e[0] === 'warn').length, 1, 'dieselbe Meldung nicht alle 25 ms');
  assert.equal(p.status().connected, false); assert.match(p.status().lastError, /ECONNREFUSED/);
  const srv = await startStub(port); // gateway comes back
  await wait(() => events.some((e) => e[0] === 'info'));
  await wait(() => p.status().connected); // the collector only sets "zuletzt" after the message - otherwise a race under load
  p.stop();
  await new Promise((r) => { srv.close(r); });
  assert.deepEqual(events.at(-1), ['info', 'Gast-Zugang: wieder verbunden']);
  assert.deepEqual([p.status().connected, p.status().dbId], [true, 'abcdef0123456789']);
  assert.ok(messages.length >= 2);
});

test('a2bd2-5: der Schlüssel der Kapseln kann an einem anderen Ort liegen als die Kapseln', async () => {
  const dir = folder();
  const separate = path.join(folder(), 'capsule.key');
  const an = createGatewayLink({ dir, client: { capsule: async () => [account()] }, keyFile: separate });
  await an.handleEvent(eventRow(1, 'account_created'));
  an.handleEvent.afterPage();
  assert.ok(fs.existsSync(separate) && fs.existsSync(path.join(dir, 'gateway-capsules.json')));
  assert.equal(fs.existsSync(path.join(dir, 'gateway-capsule.key')), false, 'neben den Kapseln liegt kein Schlüssel');
  assert.equal(an.capsuleFor('0123456789abcdef').status, 'active');
});

// ---------- gateway link d3 ----------
// App side of the guest gateway, round 3 of audit run 10: sync deletes no capsules (a3bd3-2), replace names only as whole fields (f3d3-01),
// self-deletion from the gateway limited and without hard deletion (a3bd3-3), event flood (a3bd3-5), pointer after an older gateway database (f3d3-03),
// account created and deleted between two collections (f3d3-04), names with joiners and NFC (f3d3-05), damaged capsule file (bt3d3-06),
// several pages per pass (bt3d3-08), clock drift (f3d3-09), empty capsule file in the backup (a3bd3-2). With stubs, without network.

test('a3bd3-2: eine neue, leere Pforte löscht keine Kapsel der App – es gibt nur eine Meldung', async () => {
  const dir = folder();
  const messages = [];
  const erst = createGatewayLink({ dir, client: clientWithCapsules([account()]) });
  await erst.reconcile();
  assert.equal(erst.accounts().length, 1);
  const empty = createGatewayLink({ dir, client: clientWithCapsules([]), log: (m) => messages.push(m) });
  await empty.reconcile();
  assert.equal(empty.accounts().length, 1, 'die Kapsel ist die einzige Kopie und bleibt');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'gateway-capsules.json'), 'utf8')).hasOwnProperty('0123456789abcdef'), true, 'auch in der Datei');
  assert.ok(messages.some((m) => /1 Konto kennt nur noch die App/.test(m)), messages.join('|'));
});

test('a3bd3-2: die Sicherung legt Kapseln auch zurück, wenn lokal nur eine leere Kapseldatei liegt', () => {
  const stage = folder(), data = folder();
  fs.mkdirSync(path.join(stage, '_files'));
  fs.writeFileSync(path.join(stage, '_files', 'gateway-capsules.json'), '{"k":{"ext_id":1,"name":"G","kapsel":"x"}}');
  fs.writeFileSync(path.join(stage, '_files', 'gateway-capsule.key'), 'ab'.repeat(32));
  fs.writeFileSync(path.join(data, 'gateway-capsules.json'), '{}');
  fs.writeFileSync(path.join(data, 'gateway-capsule.key'), 'cd'.repeat(32));
  gatewayFilesPutBack(stage, data, (from, to) => fs.renameSync(from, to), () => {});
  assert.match(fs.readFileSync(path.join(data, 'gateway-capsules.json'), 'utf8'), /"G"/, 'leere Datei zählt nicht als vorhanden');
  // counter-check: a capsule file with content is never overwritten
  fs.writeFileSync(path.join(data, 'gateway-capsules.json'), '{"neu":{"ext_id":2,"name":"N","kapsel":"y"}}');
  fs.mkdirSync(path.join(stage, '_files'), { recursive: true });
  fs.writeFileSync(path.join(stage, '_files', 'gateway-capsules.json'), '{"alt":1}');
  fs.writeFileSync(path.join(stage, '_files', 'gateway-capsule.key'), 'ef'.repeat(32));
  gatewayFilesPutBack(stage, data, (from, to) => fs.renameSync(from, to), () => {});
  assert.match(fs.readFileSync(path.join(data, 'gateway-capsules.json'), 'utf8'), /"neu"/);
});

test('bt3d3-06: eine beschädigte Kapseldatei blockiert den Abholer nicht: beiseitegelegt, gemeldet, Konten kommen neu aus der Pforte', async () => {
  const dir = folder();
  fs.writeFileSync(path.join(dir, 'gateway-capsules.json'), '{"abgeschnitten":{"ext_id":1,"na');
  const messages = [];
  const client = clientWithCapsules([account()]);
  const an = createGatewayLink({ dir, client, log: (m) => messages.push(m) });
  await an.reconcile();
  assert.equal(an.accounts().length, 1);
  assert.ok(fs.readdirSync(dir).some((n) => n.startsWith('gateway-capsules.json.broken-')), 'die kaputte Datei liegt daneben');
  assert.ok(messages.some((m) => /unlesbar/.test(m)));
  assert.ok(!fs.existsSync(path.join(dir, 'gateway-capsules.json.tmp')), 'keine Nebendatei bleibt liegen');
  // only the three newest set-aside files remain
  for (let i = 0; i < 5; i++) {
    fs.writeFileSync(path.join(dir, 'gateway-capsules.json'), 'broken');
    /** Remember message. */
    await createGatewayLink({ dir, client, log: () => {} }).reconcile();
    await new Promise((r) => { setTimeout(r, 3); });
  }
  assert.equal(fs.readdirSync(dir).filter((n) => n.startsWith('gateway-capsules.json.broken-')).length, 3);
});

/** App database with guest "Jo", project with foreign text. */
function jobDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`${APP_TABLES}
    INSERT INTO users VALUES (3, 'Jo', 'guest');
    INSERT INTO projects VALUES (1, 'Halter', 'e\nKunde Jo wünscht Rot. Joachim holt es ab. Joint-Teil bitte in rot lassen\nJo\nKunde zahlt nicht\nunchanged', 'Jo');
    INSERT INTO wishes VALUES (1, 3, 'Jo', 'e', NULL, 1);`);
  return db;
}

test('f3d3-01: nur ganze Zeilen und Felder werden ersetzt, nie Teile eines Worts oder Satzes', () => {
  const db = jobDb();
  guestNamesRemove(db, 3, 'Jo');
  const p = db.prepare('SELECT notes, person FROM projects WHERE id = 1').get();
  assert.equal(p.person, DELETED_NAME);
  assert.equal(p.notes, `Kunde Jo wünscht Rot. Joachim holt es ab. Joint-Teil bitte in rot lassen\n${DELETED_NAME}\nKunde zahlt nicht\nunchanged`,
    'Zeile „e“ (die Nachricht des Gasts) ist weg, „Joachim“ und „Joint“ heil, „zahlt nicht“ heil, die ganze Zeile „Jo“ ersetzt');
  // counter-check: a message that stands entirely as a line drops out - even if it only says "unchanged", but only this line
  const db2 = jobDb();
  db2.exec("UPDATE wishes SET note = 'unchanged'");
  guestNamesRemove(db2, 3, 'Jo');
  assert.match(db2.prepare('SELECT notes FROM projects').get().notes, /Kunde zahlt nicht/);
});

test('f3d3-05: Namen mit Joinern, Leerzeichen oder anderer Unicode-Form sind derselbe Name', () => {
  assert.equal(namesKey('می‌خواهم'), namesKey('می خواهم'));
  assert.equal(namesKey('Tom 👨‍👩‍👧'), namesKey('Tom 👨 👩 👧'));
  assert.equal(namesKey('Zoe​'), namesKey('zoe'));
  assert.equal(namesKey('René'), namesKey('René'));
  assert.notEqual(namesKey('Zoe'), namesKey('Zo'), 'Gegenprobe: verschiedene Namen bleiben verschieden');
  const db = jobDb();
  db.exec("UPDATE users SET name = 'Zoe​'");
  const f = createGatewayGuestDeleter({ db, getSettings: () => ({}), transaction: (fn) => fn(), guestRemove: separateStub(db, guestNamesRemove) });
  assert.equal(f({ extId: 3, name: 'Zoe' }), 'deleted', 'der Name aus der Pforte (ohne Joiner) trifft das App-Konto');
});

test('a3bd3-3: höchstens drei Selbstlöschungen je Stunde, weitere warten mit Meldung und werden nachgeholt (D1); Wünsche bleiben immer', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(APP_TABLES);
  for (let i = 1; i <= 5; i++) db.exec(`INSERT INTO users VALUES (${i}, 'Gast${i}', 'guest'); INSERT INTO wishes VALUES (${i}, ${i}, 'Gast${i}', 'x', NULL, NULL)`);
  const clock = { ms: 0 };
  const messages = [];
  const f = createGatewayGuestDeleter({ db, getSettings: () => ({}), transaction: (fn) => fn(), log: (m) => messages.push(m), nowMs: () => clock.ms,
    guestRemove: separateStub(db, guestNamesRemove) });
  const erg = [1, 2, 3, 4, 5].map((i) => f({ extId: i, name: `Gast${i}` }));
  assert.deepEqual(erg, ['deleted', 'deleted', 'deleted', 'waiting', 'waiting']);
  assert.equal(DELETIONS_PER_HOUR, 3);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM wishes').get().n, 5, 'kein Wunsch wird gelöscht');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM users').get().n, 2, 'zwei Konten blieben stehen');
  assert.ok(messages.some((m) => /schon 3 Selbstlöschungen/.test(m)));
  assert.equal(f.catchUp(), 0, 'in derselben Stunde bleibt es dabei');
  clock.ms = 3600001;
  assert.equal(f.catchUp(), 2, 'nach einer Stunde sind beide dran, nichts verfiel');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM users').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM gateway_delete_pending').get().n, 0);
  assert.equal(f.catchUp(), 0);
});

test('f3d3-04: legt ein Gast ein Konto an und löscht es vor der nächsten Abholung, reicht der Name aus dem Ereignis', async () => {
  const callLog = [];
  const an = createGatewayLink({ dir: folder(), client: clientWithCapsules([]), onSelfDelete: (g) => callLog.push(g) });
  await an.handleEvent(eventRow(1, 'account_created', 'aaaaaaaaaaaaaaaa'));
  await an.handleEvent(eventRow(2, 'account_deleted', null, { ext_id: 77, self: true, name: 'Kurz' }));
  assert.deepEqual(callLog, [{ extId: 77, name: 'Kurz', kind: 'self', counters: undefined }]);
});

test('bt3d3-08: wartet nach einer Seite noch mehr, holt der Abholer sofort weiter', async () => {
  const a = stub([page([eventRow(1, 'x'), eventRow(2, 'x')], { open: 5 }), page([eventRow(3, 'x'), eventRow(4, 'x')], { open: 3 }),
    page([eventRow(5, 'x')], { open: 1 })]);
  /** Process an event without effect. */
  const collector = createGatewayCollector({ client: a.client, handleEvent: async () => {} });
  assert.equal(await collector.once(), 5);
  assert.deepEqual(a.requestedCount, [0, 2, 4]);
  assert.deepEqual(a.acknowledged, [2, 4, 5]);
});

test('f3d3-03: nach dem Zurückspielen einer älteren Pforten-Datenbank (gleiche Kennung, niedrigere höchste Nummer) beginnt der Zeiger von vorn', async () => {
  const id = 'a'.repeat(24);
  const a = stub([page([eventRow(1, 'x'), eventRow(2, 'x'), eventRow(3, 'x')], { db_id: id, max_seq: 3, open: 3 }),
    page([], { db_id: id, max_seq: 2, until_seq: 3, open: 1 }), page([eventRow(3, 'fresh')], { db_id: id, max_seq: 3, open: 1 })]);
  let sync = 0;
  const seen = [];
  /** Process an event without effect. */
  const collector = createGatewayCollector({ client: a.client, handleEvent: async (e) => { seen.push(e.kind); }, reconcile: async () => { sync += 1; } });
  await collector.once();
  assert.equal(await collector.once(), 1, 'das neue Ereignis mit der alten Nummer 3 wird nicht übersehen');
  assert.deepEqual(a.requestedCount, [0, 3, 0]);
  assert.equal(sync, 2, 'erster Abgleich beim Start, zweiter nach dem Zurückspielen');
  assert.equal(seen.at(-1), 'fresh');
});

test('a3bd3-5: eine Antwort mit zu vielen Ereignissen wird ganz verworfen, nichts davon verarbeitet', async () => {
  const many = Array.from({ length: EVENTS_PER_ANSWER_MAX + 1 }, (_, i) => ({ seq: i + 1, kind: 'account_created', payload: '{}' }));
  /** Client whose gateway delivers these events. */
  const mk = (events) => createGatewayClient({ address: 'http://127.0.0.1:1', key: Buffer.alloc(32, 1),
    fetchFn: async () => new Response(JSON.stringify({ protocol: PROTOCOL_LATEST, events: events, until_seq: 1, open: events.length })) });
  await assert.rejects(mk(many).events(0), /mehr als 500 Ereignisse/);
  assert.equal((await mk(many.slice(0, EVENTS_PER_ANSWER_MAX)).events(0)).events.length, EVENTS_PER_ANSWER_MAX, 'Gegenprobe: genau 500 gehen durch');
});

test('a3bd3-5: ungültige Ereignisse einer Seite ergeben höchstens vier Meldungen, nicht eine je Ereignis', async () => {
  const invalid = Array.from({ length: 40 }, (_, i) => ({ seq: i + 1, reason: 'broken' }));
  const a = stub([{ ...page([]), invalid, until_seq: 40, open: 0 }]);
  const messages = [];
  /** Process an event without effect. */
  const collector = createGatewayCollector({ client: a.client, handleEvent: async () => {}, reportInvalid: (seq, g) => messages.push([seq, g]) });
  await collector.once();
  assert.equal(messages.length, 4);
  assert.match(messages[3][1], /und 36 weitere/);
  assert.equal(collector.status().skipped, 40, 'gezählt werden sie alle');
});

test('f3d3-09: weichen die Uhren um mehr als 20 Sekunden ab, kommt eine Meldung; bei 5 Sekunden nicht', async () => {
  const now = Math.floor(Date.now() / 1000);
  const report = [];
  /** One pass against a gateway whose clock shows this time. */
  async function run(time) {
    const a = stub([page([], { time })]);
    /** Process an event without effect. */
    await createGatewayCollector({ client: a.client, handleEvent: async () => {}, reportClock: (s) => report.push(s) }).once();
  }
  await run(now + 5);
  assert.deepEqual(report, []);
  await run(now - 60);
  assert.equal(report.length, 1);
  assert.ok(report[0] >= 59 && report[0] <= 62);
});
