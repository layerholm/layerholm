// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// F3: the stored document types of receipts are English (invoice, credit_note, cancellation, quote): invoices.type, the field `type` inside the frozen
// receipt (invoices.data) and the `kind` of the mail templates (setting mail_templates). NAMES_VERSION 3 (lib/db/values-migration.js, values-json.js).
// What this file proves:
//  - the app writes the English words;
//  - the move changes nothing else in a receipt: every byte of invoices.data stays, the PDF (archive hash: stableHash) and the XML of an old database
//    equal those made after the move; receipt_archive_files (name, size, hash) is not touched;
//  - a second run changes nothing, an abort at any step leaves the database as it was;
//  - the way back to NAMES_VERSION 2 turns back only the document types (the E1b3 words stay English), to version 1 everything;
//  - old trash entries and packages (German words) are read as English, the information for the customer keeps the German words.
// Run: node --test tests/unit/invoice-types-legacy.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tempDir } from '../../tools/temp-run.mjs';
const SRC = new URL('../../layerholm/lib/', import.meta.url).href;
const { setupSchema } = await import(`${SRC}db/schema.js`);
const { HttpError } = await import(`${SRC}http/http-error.js`);
const blocksModule = await import(`${SRC}billing/invoice-blocks.js`);
const creationModule = await import(`${SRC}billing/invoice-issue.js`);
const { createReceiptOutput } = await import(`${SRC}billing/invoice-output.js`);
const { stableHash } = await import(`${SRC}billing/receipt-archive-receipts.js`);
const { docType, docTypeGerman } = await import(`${SRC}billing/invoice-basics.js`);
const { infoReceipts } = await import(`${SRC}guests/customer-info.js`);
const { namesMigrate, namesMigrationNeeded, NAMES_VERSION } = await import(`${SRC}db/names-migration.js`);
const { valuesMigrationNeeded, newValue, oldValue } = await import(`${SRC}db/values-migration.js`);
const { valuesBackRun } = await import(`${SRC}db/names-rollback.js`);


const WORDS = { invoice: 'rechnung', credit_note: 'gutschrift', cancellation: 'storno', quote: 'angebot' };
const GERMAN = ['rechnung', 'rechnung', 'rechnung', 'gutschrift', 'storno'];
const FULL = { biz_name: 'Werkstatt Müller', biz_street: 'Weg 1', biz_zip: '12345', biz_city: 'Ort', biz_taxno: '1/2/3', quote_vat_pct: 19,
  biz_pay_days: 14, biz_email: 'a@example.org', biz_phone: '0123', biz_iban: 'DE02120300000000202051', biz_bic: 'BYLADEM1001', biz_vatid: 'DE123456789' };
const TABLES = [
  `CREATE TABLE IF NOT EXISTS invoices (id INTEGER PRIMARY KEY AUTOINCREMENT, no TEXT NOT NULL UNIQUE, type TEXT NOT NULL, project_id INTEGER,
    customer_id INTEGER, date TEXT NOT NULL, total REAL NOT NULL DEFAULT 0, ref_id INTEGER, cancelled_by INTEGER, keep_fees INTEGER, data TEXT, is_test INTEGER, due_date TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS payments (id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL, date TEXT NOT NULL, amount REAL NOT NULL,
    method TEXT, note TEXT, reversed_of INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
  'CREATE TABLE IF NOT EXISTS invoice_logos (hash TEXT PRIMARY KEY, data TEXT NOT NULL)',
  `CREATE TABLE IF NOT EXISTS receipt_archive_files (target TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL, hash TEXT NOT NULL,
    at TEXT NOT NULL, PRIMARY KEY (target, name))`,
  `CREATE TABLE IF NOT EXISTS trash (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, kind TEXT NOT NULL, label TEXT,
    data TEXT NOT NULL)`,
];

/** @returns {Record<string, any>} the business settings of the test */
function getSettings() { return FULL; }
/** @returns {string} the day of the test */
function today() { return '2026-06-01'; }
/**
 * Transaction function for the receipt core, on savepoints (the test database is a file).
 * @param {DatabaseSync} db database
 * @returns {(fn: () => any) => any}
 */
function transactionOf(db) {
  return (fn) => {
    db.exec('SAVEPOINT t');
    try { const r = fn(); db.exec('RELEASE t'); return r; } catch (e) { db.exec('ROLLBACK TO t'); throw e; }
  };
}

/**
 * A real receipt core on a database file: three invoices, one credit note, one cancellation, written by the app.
 * @returns {{ dir: string, file: string, db: DatabaseSync, output: any, places: any, ids: number[] }}
 */
function build() {
  const dir = tempDir('lh-it-');
  const file = path.join(dir, 'layerholm.db');
  const db = new DatabaseSync(file);
  setupSchema(db);
  for (const sql of TABLES) db.exec(sql);
  const transaction = transactionOf(db);
  const blocks = { ...blocksModule.createReceiptBlocks({ db, HttpError, getSettings, today }), HttpError, getSettings, functionAn: () => false }; // like lib/billing/invoice.js
  const places = creationModule.createReceiptCreation({ db, HttpError, today, transaction, blocks });
  const output = createReceiptOutput({ HttpError, getSettings, dataDir: null, blocks, offer: places.offer });
  const cust = Number(db.prepare("INSERT INTO customers (name, street, zip, city) VALUES ('Käthe Ünal 🙂', 'S 1', '20095', 'Hamburg')").run().lastInsertRowid);
  /** @param {number} price @returns {number} */
  function project(price) {
    return Number(db.prepare('INSERT INTO projects (name, price_agreed, customer_id) VALUES (?, ?, ?)').run('Gehäuse „Ä“', price, cust).lastInsertRowid);
  }
  const [a, b, c] = [119, 238, 59.5].map((price) => places.issue(project(price), {}).id);
  places.creditNote(a, { amount: '10', reason: 'Nachlass für Größe' });
  places.cancel(b, { reason: 'Falsch bestellt' });
  return { dir, file, db, output, places, ids: [a, b, c] };
}

/**
 * Step hook for the move: counts the calls and throws at call number `stop` (0: never).
 * @param {{ n: number }} counter call counter
 * @param {number} [stop] call at which to throw
 * @returns {() => void}
 */
function stepHook(counter, stop = 0) {
  return () => { if (++counter.n === stop) throw new Error('Abbruch'); };
}
/** Log sink that swallows every line. @returns {void} */
function quiet() { /* silent */ }

/**
 * Every receipt row, oldest first.
 * @param {DatabaseSync} db database
 * @returns {any[]}
 */
function receiptRows(db) { return db.prepare('SELECT * FROM invoices ORDER BY id').all(); }
/** Everything that is stored, with the user_version. @param {DatabaseSync} db @returns {string} */
function fingerprint(db) {
  const objects = db.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all();
  const rows = objects.filter((o) => o.type === 'table').map((o) => db.prepare(`SELECT * FROM "${o.name}"`).all());
  return crypto.createHash('sha256').update(JSON.stringify([objects, rows, db.prepare('PRAGMA user_version').get().user_version])).digest('hex');
}
/** The state before this change: German types in the column, the frozen receipt and the mail templates, user_version 2. @param {DatabaseSync} db @returns {void} */
function makeOld(db) {
  for (const r of receiptRows(db)) {
    const data = String(r.data).replace(`"type":"${r.type}"`, `"type":"${WORDS[r.type]}"`);
    assert.notEqual(data, r.data, 'the frozen receipt carries its type');
    db.prepare('UPDATE invoices SET type = ?, data = ? WHERE id = ?').run(WORDS[r.type], data, r.id);
  }
  const kinds = ['rechnung', 'alle', 'gutschrift', 'storno', 'angebot'];
  const templates = kinds.map((kind, i) => ({ name: `T${i}`, kind, subject: '', text: `text ${i}` }));
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('mail_templates', ?)").run(JSON.stringify(templates));
  db.exec('PRAGMA user_version = 2');
}
/** Archive record that must never change. @param {DatabaseSync} db @returns {string} the stored hash */
function archived(db) {
  const hash = 'ab'.repeat(32);
  db.prepare("INSERT OR REPLACE INTO receipt_archive_files (target, name, size, hash, at) VALUES ('t', '2026-06-01_Rechnung_2026-001.pdf', 12345, ?, '2026-06-01T10:00:00Z')")
    .run(hash);
  return hash;
}
/** One document, or the status of the error when it cannot be made. @param {() => string} make @returns {string} */
function made(make) {
  try { return make(); } catch (e) { return String(/** @type {any} */ (e).status); }
}
/** PDF and XML of every receipt as the archive would hash them. @param {any} output @param {number[]} ids @returns {string[]} */
function artifacts(output, ids) {
  return ids.flatMap((id) => [`pdf:${stableHash(output.pdf(id).pdf)}`, `cii:${made(() => output.cii(id).xml)}`, `xml:${made(() => output.xml(id).xml)}`]);
}
/**
 * The kinds of the mail templates, in order.
 * @param {DatabaseSync} db database
 * @returns {string[]}
 */
function templateKinds(db) {
  return JSON.parse(db.prepare("SELECT value FROM settings WHERE key = 'mail_templates'").get().value).map((/** @type {any} */ t) => t.kind);
}

test('the app writes the English document types (column, frozen receipt) and the quote carries its word', () => {
  const k = build();
  const rows = receiptRows(k.db);
  assert.deepEqual(rows.map((r) => r.type), ['invoice', 'invoice', 'invoice', 'credit_note', 'cancellation']);
  for (const r of rows) assert.equal(JSON.parse(r.data).type, r.type);
  assert.equal(k.places.offer(1, {}).type, 'quote');
  assert.equal(k.db.prepare("SELECT COUNT(*) AS n FROM invoices WHERE type IN ('rechnung','gutschrift','storno','angebot')").get().n, 0);
});

test('old German words are read as English; the information for the customer keeps the German words', () => {
  assert.equal(docType('rechnung'), 'invoice');
  assert.equal(docType('invoice'), 'invoice');
  assert.equal(docType('dunning'), 'dunning', 'the reminder letter is a render type, not a stored receipt type');
  assert.equal(docTypeGerman('credit_note'), 'gutschrift');
  assert.equal(docTypeGerman('storno'), 'storno');
  assert.equal(newValue('invoices', 'type', 'angebot'), 'quote');
  assert.equal(oldValue('invoices', 'type', 'quote'), 'angebot');
  assert.equal(oldValue('invoices', 'type', 'quote', NAMES_VERSION), 'quote', 'a version that knows this step keeps it');
  assert.equal(oldValue('spools', 'status', 'opened', 2), 'opened', 'a version that knows 2 keeps the E1b3 words');
  assert.equal(oldValue('spools', 'status', 'opened', 1), 'angebrochen');
  const k = build();
  assert.deepEqual(infoReceipts(k.db, 1).map((r) => r.kind), GERMAN);
  makeOld(k.db);
  assert.deepEqual(infoReceipts(k.db, 1).map((r) => r.kind), GERMAN);
});

test('the move: types, frozen receipts and templates English, every other byte stays; PDF and XML equal; archive record untouched', () => {
  const k = build();
  const newRows = receiptRows(k.db);
  const before = artifacts(k.output, k.ids);
  assert.ok(before.some((x) => x.startsWith('pdf:')));
  const hash = archived(k.db);
  makeOld(k.db);
  const archive = k.db.prepare('SELECT * FROM receipt_archive_files').all();
  assert.deepEqual(artifacts(k.output, k.ids), before, 'an old database renders the same documents (read side)');
  assert.equal(valuesMigrationNeeded(k.db) && namesMigrationNeeded(k.db), true);
  namesMigrate(k.db);
  assert.deepEqual(receiptRows(k.db), newRows, 'the receipts are exactly what the new code writes: the type word is the only difference');
  assert.deepEqual(artifacts(k.output, k.ids), before, 'PDF (stableHash of the archive) and XML are the same after the move');
  assert.deepEqual(k.db.prepare('SELECT * FROM receipt_archive_files').all(), archive, 'archive record untouched');
  assert.equal(k.db.prepare('SELECT hash FROM receipt_archive_files').get().hash, hash);
  assert.deepEqual(templateKinds(k.db), ['invoice', 'all', 'credit_note', 'cancellation', 'quote']);
  assert.equal(JSON.parse(k.db.prepare("SELECT value FROM settings WHERE key = 'mail_templates'").get().value)[3].text, 'text 3', 'texts stay');
  assert.equal(Number(k.db.prepare('PRAGMA user_version').get().user_version), NAMES_VERSION);
  assert.ok(NAMES_VERSION >= 3, 'the type step is part of version 3 and later');
});

test('a second run changes nothing; an abort at every step leaves the database as it was', () => {
  const probe = build();
  makeOld(probe.db);
  const counted = { n: 0 };
  namesMigrate(probe.db, { step: stepHook(counted) });
  const steps = counted.n;
  assert.ok(steps >= 5, `steps ${steps}`);
  const again = fingerprint(probe.db);
  assert.equal(namesMigrationNeeded(probe.db), false);
  namesMigrate(probe.db);
  assert.equal(fingerprint(probe.db), again, 'second run');
  for (let stop = 1; stop <= steps; stop++) {
    const k = build();
    makeOld(k.db);
    const state = fingerprint(k.db);
    assert.throws(() => namesMigrate(k.db, { step: stepHook({ n: 0 }, stop) }), /Abbruch/);
    assert.equal(fingerprint(k.db), state, `abort at step ${stop}`);
  }
});

/**
 * The state after the update, then the way back to a version with the given names version; checks what goes back.
 * @param {number} known names version of the previous version
 * @param {string} spoolWord what the E1b3 word must be afterwards
 * @param {number} userVersion expected user_version
 * @returns {Promise<void>}
 */
async function backCase(known, spoolWord, userVersion) {
  const k = build();
  k.db.prepare("INSERT INTO spools (manufacturer, material, status) VALUES ('M', 'PLA', 'opened')").run();
  const newRows = receiptRows(k.db);
  archived(k.db);
  makeOld(k.db);
  k.db.exec('PRAGMA user_version = 1');
  namesMigrate(k.db); // the state after the update: E1b3 words and F3 words English
  const entry = { rows: { invoices: [{ id: 7, type: 'credit_note', data: newRows[3].data }], spools: [{ id: 9, status: 'opened' }] } };
  k.db.prepare("INSERT INTO trash (created_at, kind, label, data) VALUES ('2026-12-16', 'invoice', 'x', ?)").run(JSON.stringify(entry));
  const archive = k.db.prepare('SELECT * FROM receipt_archive_files').all();
  k.db.close();
  assert.equal((await valuesBackRun({ dataDir: k.dir, namesVersion: known, log: quiet })).done, true, `version ${known}`);
  const db = new DatabaseSync(k.file);
  backChecks(db, { known, spoolWord, userVersion, newRows, archive });
  namesMigrate(db);
  assert.deepEqual(receiptRows(db), newRows, `version ${known}: forward again gives the state the new code writes`);
  db.close();
}

/**
 * What the way back must have done.
 * @param {DatabaseSync} db database after the way back
 * @param {{ known: number, spoolWord: string, userVersion: number, newRows: any[], archive: any[] }} want expectations
 * @returns {void}
 */
function backChecks(db, { known, spoolWord, userVersion, newRows, archive }) {
  assert.deepEqual(receiptRows(db).map((r) => r.type), GERMAN, `version ${known}: column`);
  for (const [i, r] of receiptRows(db).entries()) {
    assert.equal(JSON.parse(r.data).type, r.type, `version ${known}: frozen receipt`);
    assert.equal(r.data, String(newRows[i].data).replace(`"type":"${newRows[i].type}"`, `"type":"${r.type}"`), 'only the word differs');
  }
  assert.deepEqual(templateKinds(db), ['rechnung', 'alle', 'gutschrift', 'storno', 'angebot']);
  assert.equal(db.prepare('SELECT status FROM spools').get().status, spoolWord, `version ${known}: E1b3 words`);
  const back = JSON.parse(db.prepare('SELECT data FROM trash').get().data);
  assert.deepEqual([back.rows.invoices[0].type, JSON.parse(back.rows.invoices[0].data).type, back.rows.spools[0].status], ['gutschrift', 'gutschrift', spoolWord]);
  assert.equal(Number(db.prepare('PRAGMA user_version').get().user_version), userVersion);
  assert.deepEqual(db.prepare('SELECT * FROM receipt_archive_files').all(), archive, 'archive record untouched on the way back');
}

test('the way back to version 2 gets only the document types back, the move after it gives the same state', async () => {
  await backCase(2, 'opened', 2);
});

test('the way back to version 1 gets every stored word back, the move after it gives the same state', async () => {
  await backCase(1, 'angebrochen', 1);
});

test('trash entries and packages with German words are read as English (restore of an old backup)', () => {
  const data = JSON.stringify({ v: 2, type: 'gutschrift', title: 'Gutschrift', note: 'type', lines: [{ type: 'rechnung' }] });
  const moved = /** @type {string} */ (newValue('invoices', 'data', data));
  assert.equal(JSON.parse(moved).type, 'credit_note');
  assert.equal(JSON.parse(moved).lines[0].type, 'rechnung', 'only the top-level field of the receipt');
  assert.equal(newValue('invoices', 'data', moved), moved, 'already English: unchanged');
  assert.equal(newValue('invoices', 'data', 'no json'), 'no json');
  assert.equal(newValue('invoices', 'data', null), null);
  assert.equal(oldValue('invoices', 'data', moved), data);
});
