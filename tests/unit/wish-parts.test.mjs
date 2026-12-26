// Parts list of a print wish (owner's request 15.12.): rows with quantity, material, color and state; the workshop changes, splits and extends it, also after "Gedruckt".
// Units: old-wish migration, change/split/add, status rules, progress, project and placeholder, sync to the gateway (byte-identical without a list, older gateway),
// gateway (check, store, display, data export, delete), guest page (text only), data export and delete in the app. The chain with a real gateway is checked by
// tests/wish-parts-gateway-test.mjs.
// Every claim has a counter-check in the same test (without the fix it would be red).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { createGatewayWishes } from '../../layerholm/lib/gateway/gateway-wishes.js';
import { createWishSend, partsFrom } from '../../layerholm/lib/gateway/gateway-wish-send.js';
import { DELETED_NAME } from '../../layerholm/lib/gateway/gateway-guest-delete.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { guestInfo } from '../../layerholm/lib/guests/guest-info.js';
import { createStockWorkshopTables } from '../../layerholm/lib/inventory/stock-workshop-tables.js';
import { createWishMaterial } from '../../layerholm/lib/guests/wish-material.js';
import { changeLines, partsLoad, partsProgress } from '../../layerholm/lib/guests/wish-parts.js';
import { createWishState } from '../../layerholm/lib/guests/wish-state.js';
import { RequestError } from '../../layerholm/gateway/lib/sync.js';
import { T0, detail, gateway, guestPage, texts } from './wish-gateway.helpers.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
const EVIL = '<img src=x onerror=alert(1)> & "quote"';

/** Placeholder: does nothing. @returns {void} */
function noop() { /* nothing to do */ }

/**
 * In-memory app database with the real wish schema (createStockWorkshopTables), projects and prints.
 * @returns {any}
 */
function appDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE planned_prints (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, qty INTEGER DEFAULT 1,
    ticked_qty INTEGER NOT NULL DEFAULT 0, filaments TEXT, created_at TEXT, wish_id INTEGER,
      model_id INTEGER, file TEXT, done INTEGER DEFAULT 0);
    CREATE TABLE projects (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, notes TEXT, stage TEXT, closed INTEGER DEFAULT 0, handover TEXT, quote_qty INTEGER);
    CREATE TABLE prints (id INTEGER PRIMARY KEY, project_id INTEGER);`);
  createStockWorkshopTables(db);
  createGatewayWishes({ db, gateway: () => null, notify: noop, log: noop }).onDeleted('zzzzzzzzzzzz');
  return db;
}
/**
 * Accepted wish "Vase" (4x PLA white) with placeholder, as it exists after acceptance (one row, placeholder attached).
 * @param {any} db
 * @param {Record<string, any>} [f] overridden fields
 * @returns {number} Number of the wish
 */
function acceptedWish(db, f = {}) {
  const w = { status: 'accepted', qty: 4, material: 'PLA', color: 'Weiß', color_hex: '#ffffff', ...f };
  const id = Number(db.prepare(`INSERT INTO wishes (user_id, user_name, title, qty, material, color, color_hex, status, created_at, updated_at)
    VALUES (7, 'Anna', 'Vase', ?, ?, ?, ?, ?, 'x', 'x')`).run(w.qty, w.material, w.color, w.color_hex, w.status).lastInsertRowid);
  createStockWorkshopTables(db); // the list row is created as on first opening
  const row = db.prepare('SELECT id FROM wish_parts WHERE wish_id = ?').get(id);
  const entry = db.prepare("INSERT INTO planned_prints (name, qty, filaments, created_at, wish_id, wish_part_id) VALUES ('🙋 Vase', ?, '[]', 'x', ?, ?)")
    .run(w.qty, id, row.id).lastInsertRowid;
  db.prepare('UPDATE wishes SET planned_id = ? WHERE id = ?').run(entry, id);
  return id;
}
/** Services for the checks. @param {any} db @returns {{ material: ReturnType<typeof createWishMaterial>, state: ReturnType<typeof createWishState> }} */
function services(db) {
  /** Fetch wish. @param {number} id @returns {any} */
  const wishById = (id) => db.prepare('SELECT * FROM wishes WHERE id = ?').get(id);
  const transaction = (/** @type {() => any} */ fn) => fn();
  return { material: createWishMaterial({ db, HttpError, transaction, wishById, wishPublic: (w) => ({ ...w, parts: partsLoad(db, w) }) }),
    state: createWishState({ db, HttpError, transaction }) };
}
/** Rows of the list without numbers for comparing. @param {any} db @param {number} id @returns {Array<[number, string|null, string|null, number]>} */
const rowsOf = (db, id) => db.prepare('SELECT qty, material, color, done_qty FROM wish_parts WHERE wish_id = ? ORDER BY position, id').all(id)
  .map((r) => [r.qty, r.material, r.color, r.done_qty]);
/** History of a wish. @param {any} db @param {number} id @returns {Array<{ text: string, kind: string }>} */
function history(db, id) {
  return db.prepare('SELECT text, kind FROM wish_messages WHERE wish_id = ? ORDER BY id').all(id).map((m) => ({ ...m }));
}

/** State of a wish. @param {any} db @param {number} id @returns {string} */
function status(db, id) {
  return db.prepare('SELECT status FROM wishes WHERE id = ?').get(id).status;
}

/** Wishes in Anna's data export. @param {any} db @returns {any[]} */
function list(db) {
  return /** @type {any} */ (guestInfo(db, 7, 'Werkstatt')).wishes;
}

/**
 * Rows as the app sends them to the server.
 * @param {any} db
 * @param {number} id
 * @param {Array<Record<string, any>>} changes Changes per row (a row that is missing stays)
 * @returns {any[]}
 */
const send = (db, id, changes) => db.prepare('SELECT id, qty, material, color, color_hex FROM wish_parts WHERE wish_id = ? ORDER BY position, id').all(id)
  .map((r, i) => ({ ...r, ...(changes[i] || {}) }));

test('Migration: alte Wünsche bekommen eine Zeile aus Menge, Material und Farbe, der Merkposten hängt daran, ein zweiter Lauf ändert nichts (Gegenprobe: ohne Lauf keine)', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE planned_prints (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, qty INTEGER DEFAULT 1,
    ticked_qty INTEGER NOT NULL DEFAULT 0, filaments TEXT, created_at TEXT, wish_id INTEGER,
      model_id INTEGER, file TEXT, done INTEGER DEFAULT 0);
    CREATE TABLE wishes (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, user_name TEXT, title TEXT NOT NULL, color TEXT, material TEXT, qty INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'new', planned_id INTEGER, answer TEXT, guest_reply TEXT, guest_reply_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    INSERT INTO wishes (id, title, qty, material, color, status, created_at, updated_at) VALUES (1, 'Offen', 4, 'PLA', 'Weiß', 'accepted', 'x', 'x'),
      (2, 'Fertig', 2, 'PETG', 'Rot', 'printed', 'x', 'x'), (3, 'Neu', 1, NULL, NULL, 'new', 'x', 'x'), (4, 'Weg', 3, 'ASA', 'Grau', 'collected', 'x', 'x');
    INSERT INTO planned_prints (id, wish_id, qty, file, done) VALUES (1, 1, 4, NULL, 0), (2, 1, 4, 'platte.3mf', 0), (3, 2, 2, NULL, 1);`);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'wish_parts'").get().n, 0, 'vor dem Lauf gibt es die Tabelle nicht');
  createStockWorkshopTables(db);
  createStockWorkshopTables(db);
  createStockWorkshopTables(db);
  const rows = db.prepare('SELECT wish_id, qty, material, color, done_qty, position FROM wish_parts ORDER BY wish_id').all().map((r) => [r.wish_id, r.qty, r.material,
    r.color, r.done_qty, r.position]);
  assert.deepEqual(rows, [[1, 4, 'PLA', 'Weiß', 0, 0], [2, 2, 'PETG', 'Rot', 2, 0], [3, 1, null, null, 0, 0], [4, 3, 'ASA', 'Grau', 3, 0]],
    'eine Zeile je Wunsch, fertige gelten als gedruckt');
  const link = db.prepare('SELECT id, wish_part_id FROM planned_prints ORDER BY id').all().map((e) => [e.id, e.wish_part_id !== null]);
  assert.deepEqual(link, [[1, true], [2, false], [3, true]], 'der Merkposten gehört zur Zeile, die Platte mit Datei bleibt lose');
  assert.equal(db.prepare('SELECT material FROM wishes WHERE id = 1').get().material, 'PLA', 'Material und Farbe des Wunschs bleiben als Kurzfassung');
  db.prepare('DELETE FROM wishes WHERE id = 1').run();
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wish_parts WHERE wish_id = 1').get().n, 0, 'mit dem Wunsch fallen seine Zeilen weg (Löschen in jedem Weg)');
});

test('Ändern, Teilen, Hinzufügen: Summe ist die Anzahl, erste Zeile die Kurzfassung, der Verlauf nennt die Änderung (Gegenprobe: ohne Fehleingaben)', () => {
  const db = appDb(), { material } = services(db), id = acceptedWish(db);
  const split = material.handle(id, { parts: [{ ...send(db, id, [])[0], qty: 2 }, { qty: 2, material: 'PETG', color: 'Rot', color_hex: '#ff0000' }] });
  assert.deepEqual(rowsOf(db, id), [[2, 'PLA', 'Weiß', 0], [2, 'PETG', 'Rot', 0]], 'geteilt: 4× PLA weiß → 2× PLA weiß + 2× PETG rot');
  assert.equal(/** @type {any} */ (split).qty, 4, 'die Summe bleibt die Anzahl');
  assert.deepEqual(history(db, id), [{ text: '2 Teile jetzt PETG Rot statt PLA Weiß', kind: 'change' }]);
  const queue = db.prepare('SELECT qty, filaments, wish_part_id, name FROM planned_prints WHERE wish_id = ? ORDER BY id').all(id);
  assert.equal(queue.length, 2, 'die neue Zeile hat einen eigenen Merkposten');
  assert.deepEqual(queue.map((e) => e.qty), [2, 2]);
  assert.deepEqual(JSON.parse(queue[1].filaments), [{ type: 'PETG', color: null, name: 'Rot' }]);
  assert.ok(queue[1].name.startsWith('🙋 Vase') && queue[1].name.includes('PETG Rot'), queue[1].name);
  material.handle(id, { parts: [...send(db, id, []), { qty: 1, material: 'ASA', color: 'Grau' }], note: 'Nachtrag' });
  assert.equal(db.prepare('SELECT qty FROM wishes WHERE id = ?').get(id).qty, 5, 'hinzugefügt: Summe 5');
  assert.equal(history(db, id)[1].text, 'Hinzugefügt: 1× ASA Grau\nNotiz der Werkstatt: Nachtrag');
  material.handle(id, { parts: send(db, id, [{}, { material: 'TPU', color: 'Blau' }, {}]) });
  assert.equal(history(db, id)[2].text, '2 Teile jetzt TPU Blau statt PETG Rot', 'geändert');
  material.handle(id, { parts: send(db, id, []).slice(1) });
  assert.deepEqual({ ...db.prepare('SELECT material, color, qty FROM wishes WHERE id = ?').get(id) }, { material: 'TPU', color: 'Blau', qty: 3 },
    'erste Zeile weg: die nächste ist die Kurzfassung');
  assert.equal(history(db, id)[3].text, 'Entfällt: 2× PLA Weiß');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM planned_prints WHERE wish_id = ?').get(id).n, 2, 'der Merkposten der entfernten Zeile ist weg');
});

test('Fehleingaben: je 400, nichts geschrieben, kein Eintrag im Verlauf (Gegenprobe: eine gültige Liste geht durch)', () => {
  const db = appDb(), { material } = services(db), id = acceptedWish(db);
  const before = JSON.stringify(rowsOf(db, id)), count = history(db, id).length;
  const bad = [[[]], [Array.from({ length: 11 }, () => ({ qty: 1 }))], [[{ qty: 0 }]], [[{ qty: 'x' }]], [[{ qty: 60 }, { qty: 40 }]], [[{ id: 9999, qty: 1 }]],
    [[{ ...send(db, id, [])[0] }, { ...send(db, id, [])[0] }]], [send(db, id, [])]];
  for (const [list] of bad) assert.throws(() => material.handle(id, { parts: list }), (e) => e instanceof HttpError && e.status === 400, JSON.stringify(list).slice(0, 60));
  assert.equal(JSON.stringify(rowsOf(db, id)), before, 'nach den Fehlern ist nichts geändert');
  assert.equal(history(db, id).length, count, 'und es gibt keinen Eintrag mehr');
  material.handle(id, { parts: send(db, id, [{ qty: 3 }]) });
  assert.equal(history(db, id).length, count + 1, 'Gegenprobe: dieselbe Zeile mit weniger Teilen geht durch und schreibt einen Eintrag');
});

test('Verlaufszeilen: eine Zeile gab ab, eine neue nahm, das liest sich als eine Änderung', () => {
  assert.equal(changeLines([{ id: 1, qty: 4, material: 'PLA', color: 'Weiß', color_hex: null, done_qty: 0, position: 0, reprint: 0 }],
    [{ id: 1, qty: 3 }, { id: null, qty: 1, material: 'PETG', color: 'rot' }].map((r) => ({ material: 'PLA', color: 'Weiß', ...r }))).join('|'),
      '1 Teil jetzt PETG rot statt PLA Weiß');
});

test('Statusregeln: alle Zeilen gedruckt → gedruckt; neue offene Zeile nach „Gedruckt“ → wieder angenommen (Gegenprobe: gedruckt bleibt ohne offene Zeile)', () => {
  const db = appDb(), { material } = services(db), id = acceptedWish(db);
  material.handle(id, { parts: [{ ...send(db, id, [])[0], qty: 2 }, { qty: 2, material: 'PETG', color: 'Rot' }] });
  const rows = db.prepare('SELECT id FROM wish_parts WHERE wish_id = ? ORDER BY position').all(id);
  material.handle(id, { mark: rows[0].id });
  assert.equal(status(db, id), 'accepted', 'eine offene Zeile hält den Wunsch auf angenommen');
  assert.equal(db.prepare('SELECT done FROM planned_prints WHERE wish_part_id = ?').get(rows[0].id).done, 1, 'der Merkposten der Zeile ist abgehakt');
  assert.throws(() => material.handle(id, { mark: rows[0].id }), (e) => e instanceof HttpError && e.status === 400, 'schon gedruckt: 400');
  assert.throws(() => material.handle(id, { mark: 999 }), (e) => e instanceof HttpError && e.status === 400, 'unbekannte Zeile');
  material.handle(id, { mark: 'all' });
  assert.equal(status(db, id), 'printed', 'alle Zeilen gedruckt: der Wunsch ist gedruckt');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM planned_prints WHERE wish_id = ? AND done = 0').get(id).n, 0, 'alle Einträge der Warteschlange sind abgehakt');
  assert.throws(() => material.handle(id, { mark: 'all' }), (e) => e instanceof HttpError && e.status === 400, 'gedruckt: Markieren verweigert');
  material.handle(id, { parts: send(db, id, []).map((r) => ({ ...r, material: 'ASA' })) });
  assert.equal(status(db, id), 'printed', 'Material ändern ohne neue offene Zeile lässt „gedruckt“ stehen');
  const reprint = /** @type {any} */ (material.handle(id, { parts: [...send(db, id, []), { qty: 1, material: 'PLA', color: 'Schwarz' }] }));
  assert.equal(status(db, id), 'accepted', 'neue offene Zeile nach „Gedruckt“: wieder angenommen');
  assert.equal(reprint.parts[2].reprint, 1, 'die Zeile steht als Nachdruck da, mit einem offenen Merkposten');
  services(db).state.reconcile();
  assert.equal(status(db, id), 'accepted', 'der Abgleich der Warteschlange setzt ihn nicht gleich wieder auf gedruckt');
  const last = db.prepare('SELECT id FROM wish_parts WHERE wish_id = ? ORDER BY position DESC').get(id).id;
  material.handle(id, { mark: last });
  assert.equal(status(db, id), 'printed', 'Nachdruck gedruckt: wieder gedruckt');
});

test('Statusregeln: abgeholt, abgelehnt, zurückgezogen und neu ändern nichts (Gegenprobe: angenommen und gedruckt gehen)', () => {
  const db = appDb(), { material } = services(db), id = acceptedWish(db);
  for (const s of ['collected', 'rejected', 'withdrawn', 'new']) {
    db.prepare('UPDATE wishes SET status = ? WHERE id = ?').run(s, id);
    assert.throws(() => material.handle(id, { parts: send(db, id, [{ qty: 1 }]) }), (e) => e instanceof HttpError && e.status === 400, s);
  }
});

test('Statusregeln: ein gedruckter Projekt-Stand holt einen Wunsch mit offenem Nachdruck nicht zurück (Gegenprobe: ohne Nachdruck zieht das Projekt nach)', () => {
  const db = appDb(), { material, state } = services(db), id = acceptedWish(db);
  db.exec("INSERT INTO projects (id, name, stage) VALUES (1, 'Vase', 'finished'); UPDATE wishes SET project_id = 1");
  state.reconcile();
  assert.equal(db.prepare('SELECT status FROM wishes WHERE id = ?').get(id).status, 'printed', 'ohne Nachdruck zieht das Projekt nach');
  assert.deepEqual(rowsOf(db, id), [[4, 'PLA', 'Weiß', 4]], 'und die Zeile gilt als gedruckt');
  material.handle(id, { parts: [...send(db, id, []), { qty: 1, material: 'PETG', color: 'Rot' }] });
  state.reconcile();
  assert.equal(db.prepare('SELECT status FROM wishes WHERE id = ?').get(id).status, 'accepted', 'mit offenem Nachdruck bleibt er angenommen');
});

test('Fortschritt: teile_fertig und teile_gesamt kommen aus den Zeilen, die Warteschlange zählt mit (Gegenprobe: vor der Annahme wie bisher aus den Einträgen)', () => {
  const db = appDb(), { material } = services(db), id = acceptedWish(db);
  assert.deepEqual(partsFrom(db, id), { total: 4, done: 0 });
  material.handle(id, { parts: [{ ...send(db, id, [])[0], qty: 3 }, { qty: 2, material: 'PETG', color: 'Rot' }] });
  assert.deepEqual(partsFrom(db, id), { total: 5, done: 0 }, 'Summe der Zeilen');
  const first = db.prepare('SELECT id FROM wish_parts WHERE wish_id = ? ORDER BY position').get(id).id;
  db.prepare('UPDATE planned_prints SET qty = 1 WHERE wish_part_id = ?').run(first); // two of three finished printing (the entry counts down)
  assert.deepEqual(partsProgress(db, id), { total: 5, done: 2 }, 'die Warteschlange zählt für die Zeile mit');
  material.handle(id, { mark: db.prepare('SELECT id FROM wish_parts WHERE wish_id = ? ORDER BY position DESC').get(id).id });
  assert.deepEqual(partsFrom(db, id), { total: 5, done: 4 }, 'markierte Zeile zählt voll');
  services(db).state.reconcile();
  assert.equal(db.prepare('SELECT done_qty FROM wish_parts WHERE id = ?').get(first).done_qty, 2, 'der Abgleich schreibt den Stand der Warteschlange in die Zeile');
  db.prepare("INSERT INTO wishes (id, user_name, title, qty, status, created_at, updated_at) VALUES (50, 'Anna', 'Fresh', 3, 'new', 'x', 'x')").run();
  db.prepare("INSERT INTO planned_prints (wish_id, qty, done) VALUES (50, 3, 0)").run();
  assert.deepEqual(partsFrom(db, 50), { total: 3, done: 0 }, 'vor der Annahme zählen die Einträge wie bisher');
});

test('Projekt: Farbzeile je Zeile, Merkposten je Zeile, solange nichts gedruckt ist; sonst nur Hinweis (Gegenprobe: gedruckt lässt die Notizen)', () => {
  const db = appDb(), { material } = services(db), id = acceptedWish(db);
  db.prepare('INSERT INTO projects (id, name, notes, quote_qty) VALUES (1, ?, ?, 4)').run('Vase', 'Für Mama\nFarbe: PLA Weiß\nBis Freitag');
  db.exec('UPDATE wishes SET project_id = 1');
  const r = /** @type {any} */ (material.handle(id, { parts: [{ ...send(db, id, [])[0], qty: 2 }, { qty: 2, material: 'PETG', color: 'Rot' }] }));
  assert.equal(r.project_material, 'updated');
  assert.equal(db.prepare('SELECT notes FROM projects WHERE id = 1').get().notes, 'Für Mama\nFarbe: 2× PLA Weiß\nFarbe: 2× PETG Rot\nBis Freitag',
    'je Zeile eine Farbzeile an der alten Stelle');
  assert.equal(db.prepare('SELECT quote_qty FROM projects WHERE id = 1').get().quote_qty, 4);
  material.handle(id, { parts: send(db, id, []).slice(1) });
  assert.equal(db.prepare('SELECT notes FROM projects WHERE id = 1').get().notes, 'Für Mama\nFarbe: PETG Rot\nBis Freitag', 'eine Zeile: wieder die gewohnte Form');
  assert.equal(db.prepare('SELECT quote_qty FROM projects WHERE id = 1').get().quote_qty, 2, 'die Menge im Projekt folgt');
  db.exec('INSERT INTO prints VALUES (1, 1)');
  const before = db.prepare('SELECT notes FROM projects WHERE id = 1').get().notes;
  const late = /** @type {any} */ (material.handle(id, { parts: [...send(db, id, []), { qty: 1, material: 'ASA', color: 'Grau' }] }));
  assert.equal(late.project_material, 'already_printed');
  assert.equal(db.prepare('SELECT notes FROM projects WHERE id = 1').get().notes, before, 'gedruckt: Notizen bleiben');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM planned_prints WHERE wish_id = ?').get(id).n, 2, 'der neue Merkposten entsteht trotzdem');
});

test('Gast gelöscht: keine Nachricht, die Liste ändert sich trotzdem; ohne Textänderung (nur Haken) kein Eintrag (Gegenprobe: ein anderer Gast bekommt ihn)', () => {
  const db = appDb(), { material } = services(db), id = acceptedWish(db);
  db.prepare('UPDATE wishes SET user_name = ?, user_id = NULL WHERE id = ?').run(DELETED_NAME, id);
  material.handle(id, { parts: send(db, id, [{ material: 'PETG' }]) });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wish_messages').get().n, 0);
  assert.equal(rowsOf(db, id)[0][1], 'PETG');
  const other = appDb(), otherId = acceptedWish(other), svc = services(other).material;
  svc.handle(otherId, { parts: send(other, otherId, [{ done: true }]) });
  assert.equal(other.prepare('SELECT COUNT(*) AS n FROM wish_messages').get().n, 0, 'nur „gedruckt“ angehakt: kein Eintrag für den Gast');
  svc.handle(otherId, { parts: send(other, otherId, [{ material: 'PETG' }]) });
  assert.equal(other.prepare('SELECT COUNT(*) AS n FROM wish_messages').get().n, 1);
});

/**
 * Sender with a gateway stub: requests are collected; whoever carries "parts" can be rejected (older gateway).
 * @param {any} db
 * @param {{ refuse?: boolean }} [opt]
 * @returns {{ sender: ReturnType<typeof createWishSend>, sent: any[], logs: string[] }}
 */
function sender(db, opt = {}) {
  /** @type {any[]} */
  const sent = [], logs = [];
  /** Gateway stub. @param {any} f @returns {Promise<{ rev: number }>} */
  const post = async (f) => {
    if (opt.refuse && 'parts' in f) throw Object.assign(new Error('Ungültige Anfrage.'), { status: 400 });
    sent.push(f);
    return { rev: 2 };
  };
  return { sender: createWishSend({ db, client: /** @type {any} */ (() => ({ state: post })), retrieve: /** @type {any} */ (noop), log: (m) => logs.push(m) }), sent, logs };
}

test('Sync: ohne Liste (eine Zeile wie der Wunsch) bleibt die Nachricht byte-gleich, mit Liste steht parts da, zurück auf eine Zeile geht parts null (Gegenprobe: je Fall)',
  async () => {
  const db = appDb(), { material } = services(db), id = acceptedWish(db);
  db.prepare("UPDATE wishes SET gateway_ref = 'aaaaaaaaaaaa', gateway_rev = 1, gateway_msg_until = 0 WHERE id = ?").run(id);
  const { sender: s, sent } = sender(db);
  await s.dispatch();
  assert.deepEqual(Object.keys(sent[0]), ['ref', 'expected_rev', 'state', 'parts_done', 'parts_total', 'edition'], 'ein Wunsch ohne Liste: dieselben Felder wie vorher');
  assert.equal(JSON.stringify(s.shouldSend(db.prepare('SELECT * FROM wishes WHERE id = ?').get(id))).includes('"parts"'), false);
  sent.length = 0;
  material.handle(id, { parts: [{ ...send(db, id, [])[0], qty: 3 }, { qty: 1, material: 'PETG', color: 'Rot', color_hex: '#ff0000' }] });
  await s.dispatch();
  const withList = sent.find((x) => x.parts);
  assert.deepEqual(withList.parts, [{ qty: 3, material: 'PLA', color: 'Weiß', color_hex: '#ffffff', done_qty: 0 }, { qty: 1, material: 'PETG', color: 'Rot',
    color_hex: '#ff0000', done_qty: 0 }]);
  assert.equal(withList.parts_total, 4);
  sent.length = 0;
  await s.dispatch();
  assert.equal(sent.length, 0, 'danach wird nichts noch einmal gesendet');
  material.handle(id, { parts: send(db, id, []).slice(0, 1).map((r) => ({ ...r, qty: 4 })) });
  await s.dispatch();
  assert.equal(sent.find((x) => x.state).parts, null, 'wieder eine Zeile: die Pforte lässt ihre Liste fallen');
  sent.length = 0;
  material.handle(id, { parts: send(db, id, [{ material: 'ASA' }]) });
  await s.dispatch();
  assert.equal('parts' in sent.find((x) => x.state), false, 'und danach steht das Feld nicht mehr da');
});

test('Sync: lehnt eine ältere Pforte das Feld ab, ist nur dieser Wunsch betroffen (Gegenprobe: Wunsch ohne Liste geht durch)', async () => {
  const db = appDb(), { material } = services(db), one = acceptedWish(db), two = acceptedWish(db);
  db.prepare("UPDATE wishes SET gateway_ref = 'aaaaaaaaaaaa', gateway_rev = 1 WHERE id = ?").run(one);
  db.prepare("UPDATE wishes SET gateway_ref = 'bbbbbbbbbbbb', gateway_rev = 1 WHERE id = ?").run(two);
  material.handle(one, { parts: [{ ...send(db, one, [])[0], qty: 2 }, { qty: 2, material: 'PETG', color: 'Rot' }] });
  const { sender: s, sent, logs } = sender(db, { refuse: true });
  await s.dispatch();
  assert.deepEqual(sent.filter((x) => x.state).map((x) => x.ref), ['bbbbbbbbbbbb'], 'der Wunsch ohne Liste ist angekommen');
  assert.ok(sent.some((x) => x.ref === 'aaaaaaaaaaaa' && x.message), 'die Nachricht über die Änderung kommt auch bei einer älteren Pforte an');
  assert.ok(logs.some((l) => l.includes('zu Wunsch aaaaaaaaaaaa abgelehnt')), 'der Wunsch mit Liste steht im Protokoll');
  assert.ok(!logs.some((l) => l.includes('zu Wunsch bbbbbbbbbbbb abgelehnt')), 'der andere nicht');
  const count = sent.length;
  await s.dispatch();
  assert.equal(sent.length, count, 'er wird nicht jeden Takt neu versucht');
});

const LIST = [{ qty: 3, material: 'PLA', color: 'Weiß', color_hex: '#ffffff', done_qty: 3 }, { qty: 1, material: 'PETG', color: EVIL, color_hex: null, done_qty: 0 }];

test('Pforte: speichert die Liste streng geprüft, zeigt sie dem Gast, null löscht, fehlt das Feld bleibt sie (Gegenprobe: Fehleingaben 400, nichts gespeichert)', () => {
  const g = gateway({ quantity: 4 });
  assert.equal('parts' in detail(g), false, 'ohne Liste kein Feld in der Gast-Sicht');
  g.sync.state({ ref: g.ref, state: 'accepted', parts: LIST });
  assert.deepEqual(detail(g).parts, LIST);
  const rev = g.db.prepare('SELECT rev FROM wishes WHERE ref = ?').get(g.ref).rev;
  g.sync.state({ ref: g.ref, state: 'accepted', parts: LIST });
  assert.equal(g.db.prepare('SELECT rev FROM wishes WHERE ref = ?').get(g.ref).rev, rev, 'dieselbe Liste noch einmal: nichts ändert sich');
  g.sync.state({ ref: g.ref, parts_done: 3, parts_total: 4 });
  assert.deepEqual(detail(g).parts, LIST, 'ohne das Feld bleibt die Liste');
  const bad = [[], Array.from({ length: 11 }, () => LIST[0]), [{ ...LIST[0], extra: 1 }], [{ ...LIST[0], qty: 0 }], [{ ...LIST[0], qty: 100 }], [{ ...LIST[0], done_qty: 4 }],
    [{ ...LIST[0], done_qty: -1 }], [{ ...LIST[0], color_hex: 'rot' }], [{ ...LIST[0], material: 5 }], [LIST[0], 'x'], 'text', [{ ...LIST[0], qty: 60, done_qty: 0 },
      { ...LIST[0], qty: 40, done_qty: 0 }]];
  for (const list of bad) {
    assert.throws(() => g.sync.state({ ref: g.ref, parts: list }), (e) => e instanceof RequestError && e.status === 400, JSON.stringify(list).slice(0, 60));
  }
  assert.deepEqual(detail(g).parts, LIST, 'nach den Fehlern unverändert');
  g.sync.state({ ref: g.ref, parts: null });
  assert.equal('parts' in detail(g), false, 'null löscht die Liste');
});

test('Pforte: Auskunft nennt die Teile, Konto löschen entfernt sie, eine ältere Datei bekommt die Spalte ohne neue Schema-Nummer (Gegenprobe: ohne Liste kein Feld)', () => {
  const g = gateway({ quantity: 4 });
  assert.equal('parts_list' in g.info.forAccount('ext-7').wishes[0], false, 'ohne Liste steht nichts in der Auskunft');
  g.sync.state({ ref: g.ref, state: 'accepted', parts: LIST });
  const line = g.info.forAccount('ext-7').wishes[0];
  assert.deepEqual(line.parts_list[0], { quantity: 3, material: 'PLA', color_name: 'Weiß', color_code: '#ffffff', printed: 3 });
  g.commands.runCommand({ command_id: 'delete-anna-1', kind: 'account_delete', ext_id: 7 });
  assert.equal(g.db.prepare('SELECT COUNT(*) AS n FROM wishes').get().n, 0, 'mit dem Wunsch ist die Liste weg');
  const old = new DatabaseSync(':memory:');
  old.exec('CREATE TABLE wishes (ref TEXT)');
  assert.equal(old.prepare('PRAGMA table_info(wishes)').all().some((c) => c.name === 'parts'), false);
  assert.equal(g.db.prepare('PRAGMA user_version').get().user_version, 6, 'die Schema-Nummer bleibt');
  assert.ok(g.db.prepare('PRAGMA table_info(wishes)').all().some((c) => c.name === 'parts'));
});

test('Gast-Seite: die Teile-Liste steht als Text mit Anzahl, Material, Farbe und Stand (Gegenprobe: ohne Liste keine Zeile „Teile“, Sonderzeichen bleiben Text)', () => {
  const page = guestPage('guestDetails');
  const base = { day: '2026-12-15', colors: [], material: 'PLA', quantity: 4 };
  assert.equal(texts(page.guestDetails(base)).includes('Teile'), false);
  const all = texts(page.guestDetails({ ...base, parts: [...LIST, { qty: 2, material: null, color: null, color_hex: null, done_qty: 1 }] }));
  assert.ok(all.includes('Teile'));
  assert.ok(all.includes('3× PLA Weiß · gedruckt'), all.join('|'));
  assert.ok(all.includes(`1× PETG ${EVIL} · offen`), 'der Text bleibt, wie er ist, und steht als Text im Element');
  assert.ok(all.includes('2× ohne Angabe · 1 von 2 gedruckt'));
});

test('App-Auskunft und Löschen: die Teile stehen in der Auskunft, mit dem Wunsch sind sie weg (Gegenprobe: ohne Zeilen kein Feld)', () => {
  const db = appDb();
  db.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT, created_at TEXT, permanent INTEGER DEFAULT 0)');
  db.exec("INSERT INTO users VALUES (7, 'Anna', 'guest', '2026-12-01', 0)");
  const id = acceptedWish(db);
  assert.deepEqual(list(db)[0].parts, [{ quantity: 4, material: 'PLA', color_name: 'Weiß', color_code: '#ffffff', printed: 0 }]);
  db.prepare('DELETE FROM wish_parts WHERE wish_id = ?').run(id);
  assert.equal('parts' in list(db)[0], false);
  createStockWorkshopTables(db);
  db.prepare('DELETE FROM wishes WHERE id = ?').run(id);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wish_parts').get().n, 0);
});

/** Browser script of the app (wish-material.js) in node:vm with the small helpers it needs. @returns {Record<string, any>} */
function appPage() {
  /** Escape HTML. @param {unknown} t @returns {string} */
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const ctx = vm.createContext({ esc, dot: () => '', wishGuestRemove: () => false, WISH_OTHER_MATERIAL: '__other' });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', 'wish-material.js'), 'utf8'), ctx);
  return /** @type {any} */ ({ listHtml: vm.runInContext('wmListHtml', ctx), buttonHtml: vm.runInContext('wmButtonHtml', ctx) });
}

test('App-Seite: Liste ab zwei Zeilen mit „Gedruckt“ je offener Zeile, Knopf bei angenommen und gedruckt, Text maskiert (Gegenprobe: eine Zeile zeigt nichts)', () => {
  const page = appPage();
  const w = { id: 5, status: 'accepted', parts: [{ id: 1, qty: 2, material: 'PLA', color: 'Weiß', color_hex: null, done_qty: 2, reprint: false },
    { id: 2, qty: 2, material: EVIL, color: null, color_hex: null, done_qty: 0, reprint: true }] };
  const html = page.listHtml(w, true);
  assert.equal((html.match(/data-wmark/g) || []).length, 1, 'nur die offene Zeile hat „Gedruckt“');
  assert.match(html, /data-wmrow="2"/);
  assert.match(html, /2× PLA Weiß · <b>gedruckt<\/b>/);
  assert.match(html, /Nachdruck/);
  assert.ok(!html.includes('<img'), 'masked');
  assert.equal(page.listHtml({ ...w, parts: [w.parts[0]] }, true), '', 'eine Zeile: keine Liste');
  assert.equal(page.listHtml({ ...w, status: 'new' }, true), '', 'vor dem Annehmen: keine Liste');
  assert.doesNotMatch(page.listHtml(w, false), /data-wmark/, 'wer nicht verwaltet, hakt nichts ab');
  assert.doesNotMatch(page.listHtml({ ...w, status: 'printed' }, true), /data-wmark/, 'bei „gedruckt“ nur noch im Dialog');
  assert.match(page.buttonHtml({ id: 5, status: 'printed' }), /data-wmat/);
  assert.equal(page.buttonHtml({ id: 5, status: 'collected' }), '');
});
