// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// F3: the stored document types of receipts are English (invoice, credit_note, cancellation, quote): invoices.type and the field `type` inside the frozen receipt.
// The app writes the English words; old German words are read as English, the information for the customer keeps the German words.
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
const { docType, docTypeGerman } = await import(`${SRC}billing/invoice-basics.js`);
const { infoReceipts } = await import(`${SRC}guests/customer-info.js`);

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
  const blocks = { ...blocksModule.createReceiptBlocks({ db, HttpError, getSettings, today }), HttpError, getSettings, featOn: () => false }; // like lib/billing/invoice.js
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
 * Every receipt row, oldest first.
 * @param {DatabaseSync} db database
 * @returns {any[]}
 */
function receiptRows(db) { return db.prepare('SELECT * FROM invoices ORDER BY id').all(); }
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
  const k = build();
  assert.deepEqual(infoReceipts(k.db, 1).map((r) => r.kind), GERMAN);
  makeOld(k.db);
  assert.deepEqual(infoReceipts(k.db, 1).map((r) => r.kind), GERMAN);
});
