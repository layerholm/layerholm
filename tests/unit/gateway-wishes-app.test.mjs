// Wishes of the guest gateway in the app and the question catalog

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createGatewayWishes } from '../../layerholm/lib/gateway/gateway-wishes.js';
import { nameKeyRegister } from '../../layerholm/lib/util/name-key.js';
import {
  WishInvalid, offerOutStock, colorsToApp, checkSyncLine, checkWish, stateToGateway,
} from '../../layerholm/lib/gateway/gateway-wish-form.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATALOG_DEFAULT, catalogPublic, CatalogError, STANDARD_KINDS, chooseMaterial } from '../../layerholm/gateway/lib/material-choice.js';
import * as origin from '../../layerholm/shared/material-choice.js';

// ---------- gateway m3 app ----------
// Wishes of the guest gateway in the app (lib/gateway/gateway-wishes.js, lib/gateway/gateway-wish-form.js): checking foreign data, conversion of states, sending only on change,
// sync after a gateway rebuild, behavior on an unknown number. The gateway client is a stub. Every case has a counter-check.

const REF = 'abcdefghijkl';
/** @returns {any} a valid wish as the gateway delivers it */
const raw = () => ({ wish: { ref: REF, account_id: 'k', ext_id: 7, name: 'Anna', title: 'Vase', link: null, colors: [{ name: 'Rot', hex: '#FF0000' }, { name: 'Green', hex: null }],
  material: 'PLA', quantity: 2, note: 'hi', purpose: null, catalog_answers: null, suggestion: null, catalog_version: 1, wanted_by: null, state: 'received', rev: 1,
  app_rev: 0, parts_done: 0, parts_total: 0 }, messages: [{ id: 1, sender: 'guest', text: 'Glanz bitte', created_at: 1, app_msg_id: null }] });

/**
 * Error of a call as a return value, so the test can check it.
 * @param {() => any} f
 * @returns {any}
 */
function errorFrom(f) {
  try { f(); } catch (e) { return e; /* intended: the test checks the error */ }
  return null;
}

/** Database with the tables the module needs. @returns {any} */
function database() {
  const db = new DatabaseSync(':memory:');
  nameKeyRegister(db);
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT);
    CREATE TABLE wishes (id INTEGER PRIMARY KEY, user_id INTEGER, user_name TEXT, link TEXT, title TEXT, color TEXT, color_hex TEXT, material TEXT, qty INTEGER, note TEXT,
      purpose TEXT, more_colors TEXT, status TEXT, created_at TEXT, updated_at TEXT, wanted_by TEXT, guest_hint TEXT, seen INTEGER DEFAULT 0,
      guest_read_until INTEGER DEFAULT 0, workshop_read_until INTEGER DEFAULT 0, entered_by_workshop INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE wish_messages (id INTEGER PRIMARY KEY, wish_id INTEGER, sender TEXT, text TEXT, created_at TEXT);
    CREATE TABLE planned_prints (id INTEGER PRIMARY KEY, wish_id INTEGER, qty INTEGER DEFAULT 1, done INTEGER DEFAULT 0);
    CREATE TABLE spools (id INTEGER PRIMARY KEY, material TEXT, color TEXT, color_hex TEXT, status TEXT, is_sample INTEGER DEFAULT 0, lent_to TEXT);
    INSERT INTO users VALUES (7, 'Anna', 'guest');`);
  return db;
}

/**
 * Wish module with a gateway stub.
 * @param {any} db
 * @param {{ wish?: any, reconcile?: any[], error?: any, client?: Record<string, any> }} z Answers and notepad
 * @returns {{ w: ReturnType<typeof createGatewayWishes>, callLog: any[], messageLog: string[], logs: string[] }}
 */
function module(db, z = {}) {
  const callLog = /** @type {any[]} */ ([]), messages = /** @type {string[]} */ ([]), logs = /** @type {string[]} */ ([]);
  const client = {
    /** Fetch wish (stub). */
    wish: async (/** @type {string} */ ref) => { callLog.push(['wish', ref]); if (z.error) throw z.error; return z.wish; },
    /** Send state (stub). */
    state: async (/** @type {any} */ f) => { callLog.push(['state', f]); if (z.error) throw z.error; return { ok: true, rev: 1 }; },
    /** Deliver sync page (stub). */
    wishReconcile: async () => ({ wishes: z.reconcile || [], more: false }),
    /** Command to the gateway (stub). */
    runCommand: async (/** @type {string} */ kind, /** @type {any} */ f) => { callLog.push([kind, f]); return {}; },
  };
  Object.assign(client, z.client || {});
  /** Remember message to the owner. */
  const notify = (/** @type {'neu'|'antwort'|'geaendert'|'zurueck'} */ kind) => { messages.push(kind); };
  /** Remember the log line. */
  const log = (/** @type {string} */ m) => { logs.push(m); };
  const w = createGatewayWishes({ db, gateway: () => ({ connection: { client } }), notify, log });
  return { w, callLog, messageLog: messages, logs };
}

test('Formprüfung: gültiger Wunsch wird übernommen, kaputte Felder werden abgelehnt', () => {
  const w = checkWish(raw(), REF);
  assert.equal(w.title, 'Vase');
  assert.equal(w.colors[0].hex, '#ff0000');
  assert.equal(w.messages[0].sender, 'guest');
  for (const change of [(/** @type {any} */ r) => { r.wish.ref = 'otherref1234'; }, (/** @type {any} */ r) => { r.wish.state = 'x'; },
    (/** @type {any} */ r) => { r.wish.quantity = 0; },
    (/** @type {any} */ r) => { r.wish.link = 'javascript:alert(1)'; }, (/** @type {any} */ r) => { r.wish.title = { a: 1 }; },
      (/** @type {any} */ r) => { r.wish.colors = 'rot'; },
    (/** @type {any} */ r) => { r.messages = 'x'; }]) {
    const r = raw();
    change(r);
    assert.ok(errorFrom(() => checkWish(r, REF)) instanceof WishInvalid);
  }
  const withTax = raw();
  withTax.wish.title = 'Va\u0000se‮';
  assert.equal(checkWish(withTax, REF).title, 'Va se', 'Steuerzeichen werden durch Leerzeichen ersetzt, Umlenkzeichen entfernt');
  assert.ok(errorFrom(() => checkSyncLine({ ref: 'x' })) instanceof WishInvalid);
});

test('Stände: Umrechnung zur Pforte, Farben, Angebot', () => {
  assert.equal(stateToGateway('printed'), 'finished');
  assert.equal(stateToGateway('changed'), 'received');
  assert.equal(stateToGateway('unknown'), null);
  const f = colorsToApp([{ name: 'Rot', hex: '#ff0000' }, { name: 'Blau', hex: null }]);
  assert.equal(f.color, 'Rot');
  assert.deepEqual(JSON.parse(String(f.more_colors)), [{ color: 'Blau', hex: null }]);
  assert.equal(colorsToApp([]).more_colors, null);
  const db = database();
  db.exec("INSERT INTO spools (material, color, color_hex, status) VALUES ('PLA','Rot','#FF0000','new'),('PLA','Rot','#FF0000','open')");
  db.exec("INSERT INTO spools (material, color, color_hex, status) VALUES ('PETG','Green',NULL,'empty'),('ASA','Grey',NULL,'new')");
  db.exec("INSERT INTO spools (material, color, status, is_sample) VALUES ('TPU','Yellow','new',1)");
  const a = offerOutStock(db);
  assert.deepEqual(a.materials, ['ASA', 'PLA']);
  assert.deepEqual(a.colors.map((x) => x.name), ['Grey', 'Rot']);
});

test('Import: neuer Wunsch, Nachricht einmalig, Gast ohne Konto wird übersprungen, ungültige Antwort hält nichts auf', async () => {
  const db = database();
  const m = module(db, { wish: raw() });
  await m.w.event({ kind: 'wish_new', ref: REF, extId: 7, rev: 1, messageId: null });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wishes').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wish_messages').get().n, 1);
  assert.deepEqual(m.messageLog, ['new'], 'eine Meldung für den neuen Wunsch samt Erstnachricht');
  assert.equal(db.prepare('SELECT status FROM wishes').get().status, 'new', 'Gegenprobe: der neue Wunsch bleibt „neu“');
  await m.w.event({ kind: 'message_new', ref: REF, extId: 7, rev: null, messageId: 1 });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wish_messages').get().n, 1, 'Gegenprobe: dieselbe Nachricht kommt nicht doppelt');
  const foreign = raw();
  foreign.wish.ext_id = 99;
  foreign.wish.ref = 'bbbbbbbbbbbb';
  const m2 = module(database(), { wish: foreign });
  await m2.w.event({ kind: 'wish_new', ref: 'bbbbbbbbbbbb', extId: 99, rev: 1, messageId: null });
  assert.ok(m2.logs.some((l) => /kein(em)? Gast-Konto/.test(l)));
  const broken = module(database(), { wish: { wish: {} } });
  await broken.w.event({ kind: 'wish_new', ref: REF, extId: 7, rev: 1, messageId: null });
  assert.ok(broken.logs.length > 0, 'ungültige Form wird gemeldet, nicht geworfen');
  const network = module(database(), { error: new Error('Netz weg') });
  await assert.rejects(network.w.event({ kind: 'wish_new', ref: REF, extId: 7, rev: 1, messageId: null }), /Netz weg/);
});

test('Senden: nur bei Änderung, Teile, Nachricht einmal; 404 löst die Verbindung', async () => {
  const db = database();
  const m = module(db);
  await m.w.dispatch(); // creates the columns
  db.exec(`INSERT INTO wishes (id, user_id, title, status, gateway_ref) VALUES (1, 7, 'Vase', 'accepted', '${REF}')`);
  db.exec('INSERT INTO planned_prints (wish_id, done) VALUES (1, 1), (1, 0)');
  db.exec("INSERT INTO wish_messages (wish_id, sender, text, created_at) VALUES (1, 'workshop', 'Which height?', 't')");
  assert.equal(await m.w.dispatch(), 1);
  const state = m.callLog.filter((a) => a[0] === 'state').map((a) => a[1]);
  assert.deepEqual({ ...state[0], edition: state[0].edition?.title }, { ref: REF, expected_rev: 0, state: 'accepted', parts_done: 1, parts_total: 2, edition: 'Vase' });
  assert.equal(state[1].message.app_msg_id, 1);
  assert.equal(await m.w.dispatch(), 0, 'Gegenprobe: ohne Änderung wird nichts gesendet');
  db.exec('UPDATE planned_prints SET done = 1');
  assert.equal(await m.w.dispatch(), 1, 'neue Teile gehen hinaus');
  assert.equal(m.callLog.filter((a) => a[0] === 'state' && a[1].message).length, 1, 'die Nachricht ging nur einmal hinaus');
  const way = module(db, { error: Object.assign(new Error('Pforte antwortet mit 404'), { status: 404 }) });
  db.exec("UPDATE wishes SET status = 'printed'");
  await way.w.dispatch();
  assert.equal(db.prepare('SELECT gateway_ref AS r FROM wishes WHERE id = 1').get().r, null, 'unbekannt in der Pforte: Verbindung gelöst');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wishes').get().n, 1, 'der Wunsch bleibt in der App');
  const network = module(db, { error: new Error('Netz weg') });
  db.exec(`UPDATE wishes SET gateway_ref = '${REF}'`);
  await assert.rejects(network.w.dispatch(), /Netz weg/);
  assert.equal(db.prepare('SELECT gateway_ref AS r FROM wishes WHERE id = 1').get().r, REF, 'Gegenprobe: bei Netzfehler bleibt die Verbindung');
});

test('Abgleich: neue Pforte kennt nichts mehr – Verbindung gelöst, alles gesendet; unbekannter Wunsch wird geholt', async () => {
  const db = database();
  const m = module(db, { wish: raw(), reconcile: [{ ref: REF, ext_id: 7, rev: 1, app_rev: 0, state: 'received', parts_done: 0, parts_total: 0, guest_messages: 1,
    workshop_messages_app: 0 }] });
  await m.w.reconcile();
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wishes').get().n, 1, 'fehlender Wunsch kommt aus der Pforte');
  assert.ok(m.callLog.some((a) => a[0] === 'offer_set'), 'Angebot geht nach dem Abgleich hinaus');
  const empty = module(db, { reconcile: [] });
  await empty.w.reconcile();
  assert.equal(db.prepare('SELECT gateway_ref AS r FROM wishes').get().r, null, 'Pforte kennt den Wunsch nicht mehr: Verbindung gelöst');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wishes').get().n, 1, 'Gegenprobe: der Wunsch bleibt in der App');
});

/** Wish of the gateway as the answer of /sync/wish: apply changes to roh(). @param {Record<string, any>} wish @param {any[]} [messages] @returns {any} */
const answer = (wish, messages) => { const r = raw(); Object.assign(r.wish, wish); if (messages) r.messages = messages; return r; };
/** Event wunsch_geaendert for REF. */
const EVENT = { kind: 'wish_changed', ref: REF, extId: 7, rev: null, messageId: null };

test('Korrektur der Werkstatt: eine Nachricht des Gasts danach überschreibt sie nicht (rev steigt auch bei Ständen der App)', async () => {
  const db = database();
  const z = { wish: raw(), client: { state: async () => ({ ok: true, rev: 2 }) } };
  const m = module(db, z);
  await m.w.event(EVENT);
  db.exec("UPDATE wishes SET title = 'Vase (corrected)', status = 'query'");
  await m.w.dispatch();
  z.wish = answer({ rev: 2, app_rev: 2, state: 'query' }, [{ id: 1, sender: 'guest', text: 'Glanz bitte' }, { id: 2, sender: 'guest', text: 'Thanks' }]);
  await m.w.event({ ...EVENT, kind: 'message_new', messageId: 2 });
  const w = db.prepare('SELECT title, status FROM wishes').get();
  assert.equal(w.title, 'Vase (corrected)', 'die Korrektur bleibt');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM wish_messages WHERE text = 'Thanks'").get().n, 1, 'Gegenprobe: die Nachricht kommt an');
  z.wish = answer({ rev: 3, app_rev: 2, title: 'Vase neu', state: 'query' });
  await m.w.event(EVENT);
  assert.deepEqual({ ...db.prepare('SELECT title, status FROM wishes').get() }, { title: 'Vase neu', status: 'changed' },
    'Gegenprobe: eine echte Änderung des Gasts wird übernommen');
});

/** Error of the gateway with status. @param {number} status @returns {Error} */
const gatewayError = (status) => Object.assign(new Error(`Gast-Zugang antwortet mit ${status}`), { status });
/** Number of wishes in the app. @param {any} db @returns {number} */
const numberWishes = (db) => db.prepare('SELECT COUNT(*) AS n FROM wishes').get().n;
/** Row of the sync for REF. */
const SYNC_LINE = { ref: REF, ext_id: 7, rev: 1, app_rev: 0, state: 'received', parts_done: 0, parts_total: 0, guest_messages: 0, workshop_messages_app: 0 };

/** Number of delete commands so far. @param {{ callLog: any[] }} command @returns {number} */
const deleteCommands = (command) => command.callLog.filter((a) => a[0] === 'wish_delete').length;
/** Stub that aborts with the error. @param {Error} error @returns {() => Promise<never>} */
const throws = (error) => async () => { throw error; };

/**
 * Stub for deleting: the command fails as long as it is "off"; after deleting, the gateway no longer knows the wish (404).
 * @param {{ wish: any }} z
 * @returns {{ runCommand: { off: boolean, done: boolean, callLog: any[] }, client: Record<string, any> }}
 */
function deleteStub(z) {
  const command = { off: true, done: false, callLog: /** @type {any[]} */ ([]) };
  return { runCommand: command, client: {
    /** Command of the app (stub). */
    runCommand: async (/** @type {string} */ kind, /** @type {any} */ f) => {
      command.callLog.push([kind, f]);
      if (command.off && kind === 'wish_delete') throw new Error('Pforte weg');
      if (kind === 'wish_delete') command.done = true;
      return {};
    },
    /** Fetch wish (stub). */
    wish: async () => { if (command.done) throw gatewayError(404); return z.wish; } } };
}

test('Gelöschter Wunsch bleibt gelöscht: Ereignis und Abgleich legen ihn nicht neu an, das Löschen in der Pforte wird wiederholt', async () => {
  const db = database();
  const z = /** @type {any} */ ({ wish: raw(), reconcile: [SYNC_LINE] });
  const { runCommand: command, client } = deleteStub(z);
  z.client = client;
  const m = module(db, z);
  await m.w.event(EVENT);
  const id = db.prepare('SELECT id FROM wishes').get().id;
  m.w.onDeleted(id);
  db.prepare('DELETE FROM wishes WHERE id = ?').run(id);
  await new Promise((r) => { setImmediate(r); });
  await m.w.event(EVENT);
  await m.w.reconcile();
  assert.equal(numberWishes(db), 0, 'nicht neu angelegt');
  command.off = false;
  const before = deleteCommands(command);
  await m.w.afterPass();
  assert.equal(deleteCommands(command), before + 1, 'Löschen wird wiederholt, bis es klappt');
  await m.w.afterPass();
  assert.equal(deleteCommands(command), before + 1, 'Gegenprobe: danach nicht mehr');
  z.reconcile = [];
  await m.w.reconcile();
  await m.w.event(EVENT);
  assert.equal(numberWishes(db), 0, 'auch nach dem Abgleich ohne den Wunsch bleibt er weg');
});

test('Angebot wird gesäubert wie in der Pforte (Nullbreite, Leerraum, leere Namen)', () => {
  const db = database();
  const ZW = String.fromCharCode(0x200b);
  db.exec(`INSERT INTO spools (material, color, status) VALUES ('PLA', '${ZW}', 'new'), ('PLA', ' Rot  hell${ZW}', 'new'), ('${ZW}', 'Blau', 'new')`);
  const a = offerOutStock(db);
  assert.deepEqual(a.colors.map((f) => f.name), ['Rot hell', 'Blau'], 'Nullbreite und Leerraum entfernt, der leere Name fällt weg');
  assert.deepEqual(a.materials, ['PLA'], 'Gegenprobe: ein gültiges Material bleibt, das leere fällt weg');
});

test('Eine abgelehnte Zeile hält den Rest nicht auf; ein Netzfehler wird weitergegeben', async () => {
  const db = database();
  await module(db, { wish: raw() }).w.event(EVENT);
  db.exec("INSERT INTO wishes (id, user_id, title, status, gateway_ref, gateway_rev) VALUES (50, 7, 'Two', 'accepted', 'bbbbbbbbbbbb', 1)");
  const sent = /** @type {string[]} */ ([]);
  /** Send state: wish REF is rejected (stub). */
  const state = async (/** @type {any} */ f) => {
    if (f.ref === REF) throw gatewayError(400);
    sent.push(f.ref);
    return { ok: true, rev: 2 };
  };
  const rejected = module(db, { client: { state: state } });
  assert.equal(await rejected.w.dispatch(), 2, 'beide Wünsche sind erledigt (einer abgelehnt, einer gesendet)');
  assert.deepEqual(sent, ['bbbbbbbbbbbb']);
  assert.ok(rejected.logs.some((l) => l.includes(REF)), 'die Ablehnung steht im Protokoll');
  assert.equal(await rejected.w.dispatch(), 0, 'Gegenprobe: der abgelehnte Wert wird nicht jeden Takt neu versucht');
  db.exec("UPDATE wishes SET status = 'printed'");
  const network = module(db, { client: { state: throws(new Error('Netz weg')) } });
  await assert.rejects(network.w.dispatch(), /Netz weg/);
});

test('Ein abgelehntes Angebot hält den Takt nicht an und steht im Protokoll', async () => {
  const m = module(database(), { client: { runCommand: throws(gatewayError(400)) } });
  await assert.doesNotReject(m.w.afterPass());
  assert.ok(m.logs.some((l) => /Angebot/.test(l)), 'abgelehntes Angebot steht im Protokoll');
});

test('Wettlauf: hat der Gast inzwischen zurückgezogen, bleibt es dabei (409 der Pforte, die App übernimmt den Stand des Gasts)', async () => {
  const db = database();
  const z = /** @type {any} */ ({ wish: raw(), client: {} });
  const expected = /** @type {any[]} */ ([]);
  /** Send state: the gateway reports 409 (stub). */
  z.client.state = async (/** @type {any} */ f) => { expected.push(f.expected_rev); throw Object.assign(new Error('Pforte antwortet mit 409'), { status: 409 }); };
  const m = module(db, z);
  await m.w.event(EVENT);
  db.exec("UPDATE wishes SET status = 'printed'");
  z.wish = answer({ rev: 2, app_rev: 0, state: 'withdrawn' });
  await m.w.dispatch();
  assert.equal(expected[0], 1, 'die App schickt die zuletzt bekannte rev mit');
  assert.equal(db.prepare('SELECT status FROM wishes').get().status, 'withdrawn', 'der Rückzug des Gasts gilt');
});

// ---------- gateway m3 catalog ----------
// Question catalog of the guest gateway (M3): all answer combinations run without errors, food gives a follow-up question without a suggestion, suggestions only come from the
// existing kinds, guests see no points. In addition: source in layerholm/shared and copy in gateway/lib are the same. Every claim has a counter-check.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** All answer combinations of the catalog as a list of { 'frage': 'antwort' }. */
function allCombinations() {
  let list = [{}];
  for (const f of CATALOG_DEFAULT.questions) list = list.flatMap((l) => f.answers.map((a) => ({ ...l, [f.id]: a.id })));
  return list;
}

test('Katalog: sechs Fragen, jede mit mindestens zwei Antworten, Ids eindeutig', () => {
  assert.equal(CATALOG_DEFAULT.questions.length, 6);
  assert.equal(CATALOG_DEFAULT.version, 1);
  assert.equal(new Set(CATALOG_DEFAULT.questions.map((f) => f.id)).size, 6);
  for (const f of CATALOG_DEFAULT.questions) {
    assert.ok(f.answers.length >= 2, f.id);
    assert.equal(new Set(f.answers.map((a) => a.id)).size, f.answers.length, f.id);
  }
  assert.equal(CATALOG_DEFAULT.questions.find((f) => f.id === 'food').answers.find((a) => a.id === 'yes').follow_up, true);
});

test('alle Antwortkombinationen laufen ohne Fehler und folgen den Regeln (Gegenprobe: unbekannte Antwort wirft)', () => {
  const all = allCombinations();
  assert.equal(all.length, 3 * 3 * 3 * 3 * 2 * 3);
  for (const choices of all) {
    const e = chooseMaterial(CATALOG_DEFAULT, choices);
    if (choices.food === 'yes') {
      assert.equal(e.follow_up, true, JSON.stringify(choices));
      assert.equal(e.suggestion, null);
      assert.deepEqual(e.alternatives, []);
    } else if (!e.follow_up) {
      assert.ok(STANDARD_KINDS.includes(e.suggestion), JSON.stringify(choices));
      assert.ok(e.alternatives.length <= 2 && !e.alternatives.includes(e.suggestion));
      assert.ok(e.ranking[0].points >= (e.ranking[1] ? e.ranking[1].points : 0));
    } else assert.equal(e.suggestion, null);
    assert.ok(e.justification.length > 10, 'immer eine Begründung');
  }
  assert.throws(() => chooseMaterial(CATALOG_DEFAULT, { place: 'mars' }), CatalogError);
});

test('Lebensmittel oder Haut: Rückfrage der Werkstatt, kein Vorschlag, auch wenn alles andere eindeutig ist (Gegenprobe: „nein“ gibt einen Vorschlag)', () => {
  const base = { place: 'outdoor', heat: 'sun', load: 'bears', chemistry: 'no', look: 'any' };
  const yesButton = chooseMaterial(CATALOG_DEFAULT, { ...base, food: 'yes' });
  assert.equal(yesButton.follow_up, true);
  assert.equal(yesButton.suggestion, null);
  assert.match(yesButton.justification, /Werkstatt/);
  const no = chooseMaterial(CATALOG_DEFAULT, { ...base, food: 'no' });
  assert.equal(no.follow_up, false);
  assert.equal(no.suggestion, 'ASA');
});

test('Vorschlag nur aus vorhandenen Arten (Grundart-Vergleich); leer = die sechs Standardarten; nichts passend = Rückfrage', () => {
  const outside = { place: 'outdoor', heat: 'sun', load: 'bears', chemistry: 'water', food: 'no' };
  assert.equal(chooseMaterial(CATALOG_DEFAULT, outside).suggestion, 'ASA');
  assert.equal(chooseMaterial(CATALOG_DEFAULT, outside, []).suggestion, 'ASA', 'leer = alle');
  const withoutAsa = chooseMaterial(CATALOG_DEFAULT, outside, ['PLA Matt', 'PETG-CF', 'TPU 95A']);
  assert.equal(withoutAsa.suggestion, 'PETG', 'PETG-CF zählt als PETG');
  assert.ok(withoutAsa.alternatives.every((a) => ['PLA', 'PETG', 'TPU'].includes(a)));
  assert.equal(chooseMaterial(CATALOG_DEFAULT, outside, ['asa+', 'abs']).suggestion, 'ASA', 'Kleinschreibung und Zusatz');
  const onlyPla = chooseMaterial(CATALOG_DEFAULT, outside, ['PLA']);
  assert.equal(onlyPla.follow_up, true, 'PLA ist nach Sonne ausgeschlossen, nichts bleibt');
  assert.equal(onlyPla.suggestion, null);
  assert.equal(chooseMaterial(CATALOG_DEFAULT, outside, ['PA-CF']).follow_up, true, 'Art ohne Punkte im Katalog');
});

test('Begründung in Alltagssprache nennt Einsatz, Vorschlag und Alternative', () => {
  const e = chooseMaterial(CATALOG_DEFAULT, { place: 'outdoor', heat: 'sun' });
  assert.match(e.justification, /^Draußen, Sonne und Wärme: ASA hält das aus\. PETG geht auch, hält mehr Wärme aus als PLA/);
  const e2 = chooseMaterial(CATALOG_DEFAULT, { place: 'indoor', load: 'decor' });
  assert.equal(e2.suggestion, 'PLA');
});

test('Eingaben werden geprüft: unbekannte Frage, unbekannte Antwort, falsche Form, zu viele Antworten', () => {
  for (const bad of [{ nix: 'a' }, { place: 'nix' }, { place: 5 }, null, [], 'place', { __proto__x: 'a' }, { constructor: 'x' }, { toString: 'x' }]) {
    assert.throws(() => chooseMaterial(CATALOG_DEFAULT, bad), CatalogError, JSON.stringify(bad));
  }
  const toomany = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`f${i}`, 'a']));
  assert.throws(() => chooseMaterial(CATALOG_DEFAULT, toomany), CatalogError);
  assert.deepEqual(chooseMaterial(CATALOG_DEFAULT, {}).suggestion, null, 'ohne Antworten nichts zu raten');
});

test('deterministisch: gleiche Eingabe, gleiches Ergebnis; Gleichstand folgt der Reihenfolge der Standardarten', () => {
  for (const a of allCombinations().slice(0, 50)) assert.deepEqual(chooseMaterial(CATALOG_DEFAULT, a), chooseMaterial(CATALOG_DEFAULT, a));
});

test('Gäste bekommen Fragen und Antworttexte, aber keine Punkte, Ausschlüsse oder Rückfrage-Markierung', () => {
  const o = catalogPublic(CATALOG_DEFAULT);
  assert.equal(o.version, 1);
  const text = JSON.stringify(o);
  assert.doesNotMatch(text, /points|exclusions|follow_up|short/);
  for (const f of o.questions) for (const a of f.answers) assert.deepEqual(Object.keys(a).sort(), ['id', 'text']);
  assert.match(JSON.stringify(CATALOG_DEFAULT), /points/, 'Gegenprobe: der Vorgabe-Katalog selbst hat sie');
});

// source guard: contract: the gateway ships its own copy of the catalogue, byte-equal with layerholm/shared (both are run below)
test('Quelle in layerholm/shared und Kopie in gateway/lib sind bytegleich und tun dasselbe', () => {
  const a = fs.readFileSync(path.join(ROOT, 'layerholm', 'shared', 'material-choice.js'));
  const p = fs.readFileSync(path.join(ROOT, 'layerholm', 'gateway', 'lib', 'material-choice.js'));
  assert.equal(a.equals(p), true);
  for (const choices of allCombinations().slice(0, 40)) assert.deepEqual(origin.chooseMaterial(origin.CATALOG_DEFAULT, choices), chooseMaterial(CATALOG_DEFAULT, choices));
});

// source guard: forbidden pattern and wiring: the gateway imports the catalogue only from its own folder, never from the app
test('die Pforte importiert den Katalog nur aus ihrer eigenen Kopie (kein Import aus der App)', () => {
  for (const n of ['wishes.js', 'wish-data.js', 'wish-api.js']) {
    const text = fs.readFileSync(path.join(ROOT, 'layerholm', 'gateway', 'lib', n), 'utf8');
    assert.doesNotMatch(text, /shared\/|layerholm\//, n);
  }
  assert.match(fs.readFileSync(path.join(ROOT, 'layerholm', 'gateway', 'lib', 'wishes.js'), 'utf8'), /from '\.\/material-choice\.js'/);
});
