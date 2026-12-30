// Customers: data access, anonymizing, names in free text and former app guests

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { customerAnonymizeDb, withoutNames } from '../../layerholm/lib/billing/sales.js';
import { infoReceipts, infoPayments, infoDunnings, infoMails, customersAddresses } from '../../layerholm/lib/guests/customer-info.js';
import { OLD_NAME_SEARCH_KEYS } from '../legacy/german-data.mjs';
import { createNameSearch, nameReplace, REPLACEMENT } from '../../layerholm/lib/util/name-search.js';
import fs from 'node:fs';
import path from 'node:path';
import { appGuestsRemove, appGuestsText } from '../../layerholm/lib/guests/app-guests-remove.js';
import { guestDataRemove } from '../../layerholm/lib/guests/guest-data.js';
import { DELETED_NAME } from '../../layerholm/lib/gateway/gateway-guest-delete.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { HttpError } from './http-fakes.mjs';

// ---------- anonymize ----------
// Unit-Tests: anonymize a customer (lib/billing/sales.js customerAnonymizeDb) – name removed also from project name, project note, the "who it is for" field and
// payment notes (review run 8, K8-03); invoices stay.

test('Name replaced (case-insensitive, full names and name parts), other words stay', () => {
  assert.equal(withoutNames('Vase für ERIKA Tracename, Abholung Erika', ['erika tracename', 'tracename', 'erika']), 'Vase für [Kunde], Abholung [Kunde]');
  assert.equal(withoutNames('Kunde Kunde', ['kunde']), '[Kunde] [Kunde]', 'kein Endlos-Ersetzen, wenn der Name „Kunde“ heißt');
});

test('Anonymizing leaves words that only contain a name part, and name particles', () => {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  db.exec(`CREATE TABLE IF NOT EXISTS invoices (id INTEGER PRIMARY KEY, no TEXT, customer_id INTEGER, data TEXT);
    CREATE TABLE IF NOT EXISTS payments (invoice_id INTEGER, note TEXT)`);
  const kid = Number(db.prepare("INSERT INTO customers (name, customer_no) VALUES (?, 'K0008')").run('Kai von Ott GmbH').lastInsertRowid);
  const project = db.prepare('INSERT INTO projects (name, customer_id) VALUES (?, ?)');
  for (const name of ['Kaiser-Figur für Kai', 'Lotto-Trommel von Ott', 'Kais Halter', 'OTT_deckel, vonnöten 2']) project.run(name, kid);
  customerAnonymizeDb(/** @type {any} */ (db), (/** @type {Function} */ fn) => fn(), db.prepare('SELECT * FROM customers WHERE id = ?').get(kid));
  assert.deepEqual(db.prepare('SELECT name FROM projects ORDER BY id').all().map((r) => r.name),
    ['Kaiser-Figur für [Kunde]', 'Lotto-Trommel von [Kunde]', '[Kunde]s Halter', '[Kunde]_deckel, vonnöten 2']);
});

test('Anonymizing: project and payment note without names, invoice stays', () => {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  db.exec(`CREATE TABLE IF NOT EXISTS invoices (id INTEGER PRIMARY KEY, no TEXT, type TEXT, customer_id INTEGER, date TEXT, total REAL, data TEXT);
    CREATE TABLE IF NOT EXISTS payments (id INTEGER PRIMARY KEY, invoice_id INTEGER, date TEXT, amount REAL, note TEXT, reversed_of INTEGER)`);
  const kid = Number(db.prepare("INSERT INTO customers (name, customer_no, email) VALUES ('Erika Tracename', 'K0007', 'e@x')").run().lastInsertRowid);
  const pid = Number(db.prepare("INSERT INTO projects (name, customer_id, notes, person) VALUES ('Vase for Erika Tracename', ?, 'Pickup by Erika', 'Erika')")
    .run(kid).lastInsertRowid);
  const iid = Number(db.prepare("INSERT INTO invoices (no, type, customer_id, date, total, data) VALUES ('2026-001', 'invoice', ?, '2026-06-01', 50, '{\"to\":{\"name\":\"Erika Tracename\"}}')")
    .run(kid).lastInsertRowid);
  db.prepare("INSERT INTO payments (invoice_id, date, amount, note) VALUES (?, '2026-06-02', 20, 'Partial payment Erika')").run(iid);
  customerAnonymizeDb(/** @type {any} */ (db), (/** @type {Function} */ fn) => fn(), db.prepare('SELECT * FROM customers WHERE id = ?').get(kid));
  const p = /** @type {any} */ (db.prepare('SELECT name, notes, person FROM projects WHERE id = ?').get(pid));
  assert.deepEqual({ ...p }, { name: 'Vase for [Kunde]', notes: null, person: null });
  assert.equal(/** @type {any} */ (db.prepare('SELECT note FROM payments').get()).note, null);
  assert.match(/** @type {any} */ (db.prepare('SELECT data FROM invoices').get()).data, /Erika Tracename/, 'Rechnung bleibt unverändert (Aufbewahrungspflicht)');
});

test('Anonymizing: captions of quote photos and names on cost contributions go (sec13b-7)', () => {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  db.exec(`CREATE TABLE IF NOT EXISTS invoices (id INTEGER PRIMARY KEY, no TEXT, type TEXT, customer_id INTEGER, date TEXT, total REAL, data TEXT);
    CREATE TABLE IF NOT EXISTS payments (id INTEGER PRIMARY KEY, invoice_id INTEGER, date TEXT, amount REAL, note TEXT, reversed_of INTEGER)`);
  const kid = Number(db.prepare("INSERT INTO customers (name, customer_no) VALUES ('Erika Tracename', 'K0007')").run().lastInsertRowid);
  const mine = Number(db.prepare("INSERT INTO projects (name, customer_id) VALUES ('Vase', ?)").run(kid).lastInsertRowid);
  const other = Number(db.prepare("INSERT INTO projects (name) VALUES ('Box')").run().lastInsertRowid);
  const caption = db.prepare("INSERT INTO quote_photos (project_id, caption, image, bytes) VALUES (?, ?, x'00', 1)");
  caption.run(mine, 'Vase for Erika'); caption.run(other, 'Box for Erika');
  db.prepare("INSERT INTO overhead_contributions (date, person, note, project_id) VALUES ('2026-06-01', 'Erika', 'thanks', ?)").run(mine);
  customerAnonymizeDb(/** @type {any} */ (db), (/** @type {Function} */ fn) => fn(), db.prepare('SELECT * FROM customers WHERE id = ?').get(kid));
  assert.deepEqual(db.prepare('SELECT caption FROM quote_photos ORDER BY id').all().map((r) => r.caption), ['', 'Box for Erika']);
  assert.deepEqual({ ...db.prepare('SELECT person, note FROM overhead_contributions').get() }, { person: null, note: 'thanks' });
});

// ---------- info customer ----------
// Data access request under Art. 15 (audit run 8, K8-04): payments, reminders, frozen document recipient and sent mails
// belong in the customer data export - other customers and other mails do not.

/**
 * Database with two customers, each with one invoice, payment, reminder and log lines.
 * @returns {DatabaseSync}
 */
function environment() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE invoices (id INTEGER PRIMARY KEY, no TEXT, type TEXT, customer_id INTEGER, date TEXT, total REAL, due_date TEXT, data TEXT);
    CREATE TABLE payments (id INTEGER PRIMARY KEY, invoice_id INTEGER, date TEXT, amount REAL, method TEXT, note TEXT);
    CREATE TABLE dunnings (id INTEGER PRIMARY KEY, invoice_id INTEGER, level INTEGER, date TEXT, pay_until TEXT, fee REAL, open_amount REAL, text TEXT);
    CREATE TABLE app_log (id INTEGER PRIMARY KEY, ts TEXT, level TEXT, area TEXT, text TEXT, user TEXT);`);
  const receipt = (to) => JSON.stringify({ to: { customer_id: 1, name: to.name, street: to.street, email: to.email, zip: '', extra: { x: 1 } } });
  db.prepare('INSERT INTO invoices VALUES (1, ?, ?, 1, ?, 119, ?, ?)').run('2026-001', 'invoice', '2026-11-01', '2026-11-15',
    receipt({ name: 'Erika Alt', street: 'Altweg 1', email: 'erika.alt@example.org' }));
  db.prepare('INSERT INTO invoices VALUES (2, ?, ?, 2, ?, 50, NULL, ?)').run('2026-002', 'invoice', '2026-11-02', receipt({ name: 'Fremd', email: 'f@example.org' }));
  db.exec(`INSERT INTO payments VALUES (1, 1, '2026-11-10', 50, 'Überweisung', 'Teil'), (2, 2, '2026-11-11', 50, NULL, NULL);
    INSERT INTO dunnings VALUES (1, 1, 1, '2026-11-20', '2026-11-27', 5, 69, NULL), (2, 2, 1, '2026-11-20', '2026-11-27', 0, 50, 'x');
    INSERT INTO app_log VALUES (1, '2026-11-01T10:00', 'info', 'E-Mail', 'Rechnung 2026-001 an Erika.Alt@example.org', 'chef'),
      (2, '2026-11-02T10:00', 'info', 'E-Mail', 'Rechnung 2026-002 an f@example.org', 'chef'),
      (3, '2026-11-03T10:00', 'info', 'Lager', 'erika@example.org taucht hier nur zufällig auf', 'chef'),
      (4, '2026-11-04T10:00', 'info', 'E-Mail', 'Angebot an erika@example.org', NULL);`);
  db.exec('ALTER TABLE invoices ADD COLUMN is_test INTEGER'); // added by the app at start (lib/billing/invoice.js)
  return db;
}

test('Belege mit eingefrorenem Empfänger, nur ausgefüllte einfache Angaben, ohne interne Kunden-ID', () => {
  const receipts = infoReceipts(environment(), 1);
  assert.equal(receipts.length, 1);
  assert.deepEqual(receipts[0].recipient, { name: 'Erika Alt', street: 'Altweg 1', email: 'erika.alt@example.org' });
  assert.equal(receipts[0].number, '2026-001');
});

test('Zahlungen und Mahnungen nur zu den Belegen dieses Kunden', () => {
  const db = environment();
  assert.deepEqual(infoPayments(db, 1), [{ receipt: '2026-001', date: '2026-11-10', amount: 50, kind: 'Überweisung', note: 'Teil' }]);
  const m = infoDunnings(db, 1);
  assert.equal(m.length, 1);
  assert.equal(m[0].receipt, '2026-001');
  assert.equal(m[0].fee, 5);
});

test('ohne Mahnungstabelle (Mahnungen nie eingeschaltet): leere Liste statt Fehler', () => {
  const db = environment();
  db.exec('DROP TABLE dunnings');
  assert.deepEqual(infoDunnings(db, 1), []);
});

test('Mails an die Adressen der Kundenkarte und der Belege, Groß-/Kleinschreibung egal, nur Bereich „E-Mail“', () => {
  const db = environment();
  const addresses = customersAddresses({ email: 'erika@example.org' }, infoReceipts(db, 1));
  assert.deepEqual(addresses, ['erika@example.org', 'erika.alt@example.org']);
  const mails = infoMails(db, addresses);
  assert.deepEqual(mails.map((m) => m.text), ['Rechnung 2026-001 an Erika.Alt@example.org', 'Angebot an erika@example.org']);
  assert.equal(mails[1].sender, null);
});

test('ohne Mailadresse keine Mails; Platzhalter wie % oder _ sind keine Suchmuster', () => {
  const db = environment();
  assert.deepEqual(infoMails(db, []), []);
  assert.deepEqual(infoMails(db, ['%@%']), []);
  assert.deepEqual(infoMails(db, ['_@example.org']), []);
});

// ---------- name search ----------
// Names in free texts (audit run 8, K8-04): finding across prints, projects, expenses and roles, case-insensitive and with umlauts;
// removal only with 'ENTFERNEN', empties pure name fields, replaces within text, keeps required fields filled and leaves other names alone.

/**
 * Database with free texts in which a name with umlauts appears.
 * @returns {{ db: DatabaseSync, search: ReturnType<typeof createNameSearch> }}
 */
function environmentNameSearch() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE prints (id INTEGER PRIMARY KEY, name TEXT, person TEXT, notes TEXT);
    CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT NOT NULL, person TEXT, notes TEXT);
    CREATE TABLE spools (id INTEGER PRIMARY KEY, color TEXT, lent_to TEXT, notes TEXT);
    INSERT INTO prints VALUES (1, 'Halter', 'Jürgen Bär', NULL), (2, 'Vase', 'Anna', 'für JÜRGEN BÄR zum Geburtstag'), (3, 'Clip', 'Anna', NULL);
    INSERT INTO projects VALUES (1, 'Schild für Jürgen Bär', NULL, NULL);
    INSERT INTO spools VALUES (1, 'Rot', 'jürgen bär', NULL);`);
  const transaction = (fn) => { db.exec('BEGIN'); try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } };
  return { db, search: createNameSearch({ db, HttpError, transaction, readBody: async () => ({}), send: () => {} }) };
}

test('findet den Namen in allen Feldern, ohne Groß/klein, mit Umlauten; fehlende Tabellen stören nicht', () => {
  const { search } = environmentNameSearch();
  const r = search.search('jürgen bär');
  assert.equal(r.count, 4);
  assert.deepEqual(r.fields.map((f) => f.title), ['Druck: für wen', 'Druck: Notiz', 'Projekt: Name', 'Rolle: verliehen an']);
});

test('zu kurzer Suchbegriff abgelehnt', () => {
  const { search } = environmentNameSearch();
  assert.throws(() => search.search('ab'), /Mindestens 3/);
});

test('Entfernen nur mit ENTFERNEN; danach leer bzw. ersetzt, Pflichtfeld bleibt gefüllt, andere Namen bleiben', () => {
  const { db, search } = environmentNameSearch();
  assert.throws(() => search.remove({ q: 'Jürgen Bär', confirmation: 'yes' }), /ENTFERNEN/);
  assert.equal(search.remove({ q: 'Jürgen Bär', confirmation: 'entfernen' }).changed, 4);
  assert.equal(db.prepare('SELECT person FROM prints WHERE id = 1').get().person, null);
  assert.equal(db.prepare('SELECT notes FROM prints WHERE id = 2').get().notes, 'für [entfernt] zum Geburtstag');
  assert.equal(db.prepare('SELECT person FROM prints WHERE id = 2').get().person, 'Anna');
  assert.equal(db.prepare('SELECT name FROM projects WHERE id = 1').get().name, 'Schild für [entfernt]');
  assert.equal(db.prepare('SELECT lent_to FROM spools WHERE id = 1').get().lent_to, null);
  assert.equal(search.search('Jürgen Bär').count, 0);
});

test('nameReplace: mehrfach, ohne Endlosschleife, wenn der Ersatz den Namen enthält', () => {
  assert.equal(nameReplace('Max und max', 'max'), '[entfernt] und [entfernt]');
  const inside = REPLACEMENT.replace(/[[\]]/g, ''); // a name that the replacement itself contains
  assert.ok(inside !== REPLACEMENT);
  assert.equal(nameReplace(inside, inside), REPLACEMENT);
});

test('producer and reader together: the page shows what the server delivers for the search and the removal', async () => {
  const { search } = environmentNameSearch();
  const { loadScripts } = await import('./browser-source.mjs');
  const toasts = /** @type {string[]} */ ([]), target = { innerHTML: '' }, inputs = { '#usage-names-q': ' Jürgen Bär ', '#usage-names-ok': 'ENTFERNEN' };
  const answers = { found: search.search('jürgen bär'), removed: /** @type {any} */ (null) };
  const page = loadScripts(['usage-kind.js'], { esc: String, encodeURIComponent, toast: (/** @type {string} */ t) => toasts.push(t), fail: assert.fail,
    $: (/** @type {string} */ q) => (q === '#usage-names-result' ? target : null), inputValue: (/** @type {keyof inputs} */ q) => inputs[q],
    api: async (/** @type {string} */ method) => (method === 'GET' ? answers.found : answers.removed) });
  await page.usageNamesSearch();
  assert.match(target.innerHTML, /„jürgen bär“ steht 4× in Freitexten/);
  assert.match(target.innerHTML, /<li><b>Druck: für wen<\/b> \(1\): Halter: Jürgen Bär<\/li>/);
  assert.match(target.innerHTML, /Rolle: verliehen an<\/b> \(1\)/);
  answers.removed = search.remove({ q: 'Jürgen Bär', confirmation: 'ENTFERNEN' });
  await page.usageNamesRemove(target, 'Jürgen Bär');
  assert.deepEqual(toasts, ['In 4 Freitext(en) entfernt']);
  assert.match(target.innerHTML, /in 4 Freitext\(en\)/);
  const found = answers.found;
  for (const old of OLD_NAME_SEARCH_KEYS) assert.ok(!(old in found) && !(old in found.fields[0]) && !(old in answers.removed), `no old key "${old}"`);
});

// ---------- app guests remove ----------
// Migration M9 (lib/guests/app-guests-remove.js): app guests (role "gast" without a row in gateway_guests) disappear at startup with their sessions,
// all their wishes go away (also accepted ones), deletion log and message arise once, the second run changes nothing,
// guests in the gateway, admin and employees stay untouched.

/**
 * Create a database with two app guests, a gateway guest, admin and employee.
 * @returns {DatabaseSync}
 */
function testDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT);
    CREATE TABLE sessions (token TEXT PRIMARY KEY, user_id INTEGER, last_seen TEXT);
    CREATE TABLE gateway_guests (user_id INTEGER PRIMARY KEY, status TEXT);
    CREATE TABLE wishes (id INTEGER PRIMARY KEY, user_id INTEGER, user_name TEXT, title TEXT, status TEXT, project_id INTEGER, planned_id INTEGER,
      photo TEXT, file_name TEXT, file_size INTEGER, file_state TEXT, file_note TEXT, note TEXT, link TEXT, answer TEXT, purpose TEXT, guest_reply TEXT, guest_reply_at TEXT);
    CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT, notes TEXT, person TEXT);
    CREATE TABLE wish_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, wish_id INTEGER NOT NULL, sender TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL)`);
  db.exec(`INSERT INTO users VALUES (1, 'chef', 'admin'), (2, 'mia', 'workshop'), (3, 'oma', 'guest'), (4, 'opa', 'guest'), (5, 'pforten-gast', 'guest');
    INSERT INTO gateway_guests VALUES (5, 'active');
    INSERT INTO sessions VALUES ('a', 3, 'x'), ('b', 5, 'x'), ('c', 1, 'x');
    INSERT INTO wishes (id, user_id, user_name, title, status, note) VALUES (10, 3, 'oma', 'Vase', 'new', 'geheim'), (11, 4, 'opa', 'Haken', 'accepted', 'private'),
      (12, 5, 'pforten-gast', 'Clip', 'new', 'stays');`);
  return db;
}

/**
 * Prepare a migration run with stubs for deletion list, log and message.
 * @param {DatabaseSync} db
 * @returns {{ invoke: Function, lists: Record<string, any[]> }}
 */
function run(db) {
  const dir = tempDir('ag-');
  /** @type {Record<string, any[]>} */
  const lists = { list: [], protocol: [], notice: [] };
  /**
   * Run the migration once.
   * @returns {number}
   */
  const invoke = () => appGuestsRemove({ db, rememberGuest: (id, name) => lists.list.push([id, name]), deleteData: (id) => guestDataRemove(db, dir, id),
    protocol: (e) => lists.protocol.push(e), report: (t) => lists.notice.push(t) });
  return { invoke, lists };
}

test('App-Gäste weg, Pforten-Gast, Admin und Mitarbeiter bleiben', () => {
  const db = testDb();
  const { invoke, lists } = run(db);
  assert.equal(invoke(), 2);
  assert.deepEqual(db.prepare('SELECT id FROM users ORDER BY id').all().map((u) => u.id), [1, 2, 5]);
  assert.deepEqual(db.prepare('SELECT token FROM sessions ORDER BY token').all().map((s) => s.token), ['b', 'c'], 'Sitzungen der App-Gäste weg');
  assert.deepEqual(lists.list.map((l) => l[0]), [3, 4], 'beide auf der Löschliste');
});

test('alle Wünsche der App-Gäste fallen weg, auch der angenommene (nichts bleibt als „gelöschter Gast“)', () => {
  const db = testDb();
  run(db).invoke();
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wishes WHERE id IN (10, 11)').get().n, 0, 'offener und angenommener Wunsch gelöscht');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM wishes WHERE user_name = ?").get(DELETED_NAME).n, 0, 'kein Wunsch ohne Namen übrig');
  assert.equal(db.prepare('SELECT user_id, note FROM wishes WHERE id = 12').get().note, 'stays', 'Wunsch des Pforten-Gasts unberührt');
});

test('Löschprotokoll und Meldung genau einmal, zweiter Lauf ändert nichts', () => {
  const db = testDb();
  const { invoke, lists } = run(db);
  invoke();
  const text = '2 alte App-Gäste und 2 Wünsche entfernt, auch angenommene. Gäste laufen jetzt über den Gast-Zugang.';
  assert.deepEqual(lists.protocol, [{ kind: 'app_guests', accountNo: 0, notice: text }], 'Löschprotokoll nennt Gäste und gelöschte Wünsche (m9p-2)');
  assert.deepEqual(lists.notice, [text], 'die Meldung an den Admin sagt dasselbe');
  const before = JSON.stringify([db.prepare('SELECT * FROM users').all(), db.prepare('SELECT * FROM wishes').all()]);
  assert.equal(invoke(), 0);
  assert.equal(JSON.stringify([db.prepare('SELECT * FROM users').all(), db.prepare('SELECT * FROM wishes').all()]), before);
  assert.equal(lists.protocol.length, 1, 'kein zweiter Eintrag');
  assert.equal(lists.notice.length, 1);
});

test('ohne Tabelle gateway_guests (Pforte nie benutzt) sind alle Gäste App-Gäste', () => {
  const db = testDb();
  db.exec('DROP TABLE gateway_guests');
  assert.equal(run(db).invoke(), 3);
});

test('scheitert die Löschliste, bleibt das Konto für den nächsten Start', () => {
  const db = testDb();
  const r = appGuestsRemove({ db, rememberGuest: () => { throw new Error('Platte voll'); }, deleteData: () => {}, protocol: () => assert.fail('kein Eintrag'),
    report: () => assert.fail('keine Meldung'), log: () => {} });
  assert.equal(r, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'guest'").get().n, 3);
});

test('Text der Meldung: Einzahl und Mehrzahl', () => {
  assert.equal(appGuestsText(1, 1), '1 alter App-Gast und 1 Wunsch entfernt, auch angenommene. Gäste laufen jetzt über den Gast-Zugang.');
  assert.equal(appGuestsText(3, 0), '3 alte App-Gäste und 0 Wünsche entfernt, auch angenommene. Gäste laufen jetzt über den Gast-Zugang.');
});

test('m9p-1: ohne Konto (nach dem Zurückspielen) löscht guestDataRemove den Wunsch und nimmt den Namen aus Projektperson und Projektnotiz', () => {
  const db = testDb();
  db.exec("UPDATE wishes SET project_id = 1, status = 'accepted', note = 'Tel 0151-1' WHERE id = 10");
  db.exec("INSERT INTO projects (id, name, notes, person) VALUES (1, 'Vase', 'Tel 0151-1' || char(10) || 'Nothing else', 'oma')");
  db.exec('DELETE FROM users WHERE id = 3');
  guestDataRemove(db, tempDir('ag-'), 3);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wishes WHERE id = 10').get().n, 0, 'Wunsch gelöscht');
  const p = db.prepare('SELECT name, person, notes FROM projects WHERE id = 1').get();
  assert.equal(p.person, null, 'Person weg');
  assert.equal(p.notes, 'Nothing else');
  assert.equal(p.name, 'Projekt aus gelöschtem Wunsch', 'der Name war der Titel des Wunsches');
});
