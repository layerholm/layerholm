// Deleting a person: every column of lib/util/name-fields.js that holds a name as its own value is handled, live and in the trash. A new column
// in one of the lists turns this red until the deletion covers it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createStockWorkshopTables } from '../../layerholm/lib/inventory/stock-workshop-tables.js';
import { createProductTables } from '../../layerholm/lib/inventory/product-tables.js';
import { createRepair } from '../../layerholm/lib/core/repair.js';
import { createAuth } from '../../layerholm/lib/auth/auth.js';
import { DELETED_ACCOUNT } from '../../layerholm/lib/auth/account-name.js';
import { customerAnonymizeDb } from '../../layerholm/lib/billing/sales.js';
import { guestDataRemove } from '../../layerholm/lib/guests/guest-data.js';
import { DELETED_NAME } from '../../layerholm/lib/gateway/gateway-guest-delete.js';
import { ACCOUNT_NAME_COLUMNS, ACCOUNT_NAME_KEPT, PERSON_NAME_COLUMNS } from '../../layerholm/lib/util/name-fields.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { HttpError } from './http-fakes.mjs';

/** Stands in for the answer and request helpers. */
const NOTHING = () => {};
/** The app database with every table the deletions touch. @returns {DatabaseSync} */
function database() {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  createStockWorkshopTables(db);
  createProductTables(db);
  createRepair(/** @type {any} */ ({ db, HttpError, send: NOTHING, readBody: NOTHING, today: NOTHING, transaction: NOTHING, featOn: () => true }));
  createAuth({ db, HttpError, send: NOTHING, readBody: async () => ({}) }); // creates the account tables
  db.exec(`CREATE TABLE IF NOT EXISTS app_log (id INTEGER PRIMARY KEY, ts TEXT, user TEXT, text TEXT);
    CREATE TABLE IF NOT EXISTS invoices (id INTEGER PRIMARY KEY, no TEXT, type TEXT, customer_id INTEGER, date TEXT, total REAL, data TEXT);
    CREATE TABLE IF NOT EXISTS payments (id INTEGER PRIMARY KEY, invoice_id INTEGER, date TEXT, amount REAL, note TEXT);
    CREATE TABLE IF NOT EXISTS dunnings (id INTEGER PRIMARY KEY, created_by TEXT);
    CREATE TABLE IF NOT EXISTS gateway_reset_links (user_id INTEGER PRIMARY KEY, created_by TEXT);
    CREATE TABLE IF NOT EXISTS trash (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT, kind TEXT, label TEXT, data TEXT NOT NULL, restored_at TEXT)`);
  db.exec('ALTER TABLE planned_prints ADD COLUMN file TEXT; PRAGMA foreign_keys = OFF'); // the queue adds its file column itself
  return db;
}

/** Insert a row; required columns without a default get a filler. @param {DatabaseSync} db @param {string} table @param {Record<string, any>} values @returns {number} */
function insert(db, table, values) {
  const row = { ...values };
  for (const c of /** @type {any[]} */ (db.prepare(`PRAGMA table_info(${table})`).all())) {
    if (c.notnull && c.dflt_value === null && !c.pk && !(c.name in row)) row[c.name] = /INT|REAL/i.test(c.type) ? 1 : 'x';
  }
  const keys = Object.keys(row);
  return Number(db.prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...keys.map((k) => row[k])).lastInsertRowid);
}
/** A trash entry. @param {DatabaseSync} db @param {Record<string, any[]>} rows @returns {number} */
const trashed = (db, rows) => insert(db, 'trash', { created_at: '2026-12-01', kind: 'x', label: 'x', data: JSON.stringify({ rows }) });
/** Rows of a trash entry. @param {DatabaseSync} db @param {number} id @returns {any} */
const trashRows = (db, id) => JSON.parse(String(db.prepare('SELECT data FROM trash WHERE id = ?').get(id)?.data)).rows;
/** Values of a column. @param {DatabaseSync} db @param {string} table @param {string} column @returns {unknown[]} */
const values = (db, table, column) => db.prepare(`SELECT "${column}" AS v FROM ${table} WHERE "${column}" IS NOT NULL ORDER BY rowid`).all().map((r) => r.v);

/** Name of the account that is deleted. */
const KONRAD = 'Konrad Ebereschke';
/** Database with this account beside an admin, and the deletion of the account. @param {string} name @returns {{ db: DatabaseSync, remove: () => Promise<any> }} */
function withAccount(name) {
  const db = database(), auth = createAuth({ db, HttpError, send: NOTHING, readBody: async () => ({}) });
  const id = insert(db, 'users', { name, pass: 'x', role: 'workshop' });
  insert(db, 'users', { name: 'boss', pass: 'x', role: 'admin' });
  return { db, remove: async () => auth.handle({ method: 'DELETE', headers: {} }, {}, ['users', String(id)], { id: 999, role: 'admin' }) };
}

test('deleting an account replaces its name in every column, live and in the trash; another name, receipts and log stay', async () => {
  const other = `${KONRAD} Junior`, name = KONRAD, { db, remove } = withAccount(name);
  const entries = [...ACCOUNT_NAME_COLUMNS, ...ACCOUNT_NAME_KEPT].map(([table, column], i) => {
    for (const [n, value] of [name, other].entries()) insert(db, table, { [column]: value, ...(table === 'gateway_reset_links' ? { user_id: 100 * (i + 1) + n } : {}) });
    return { table, column, trash: trashed(db, { [table]: [{ id: 1, [column]: name }, { id: 2, [column]: other }] }) };
  });
  await remove();
  for (const { table, column, trash } of entries) {
    const kept = ACCOUNT_NAME_KEPT.some(([t, c]) => t === table && c === column), now = kept ? name : DELETED_ACCOUNT;
    assert.deepEqual(values(db, table, column), [now, other], `${table}.${column}`);
    assert.deepEqual(trashRows(db, trash)[table].map((r) => r[column]), [now, other], `${table}.${column} in the trash`);
  }
});

const PERSON = 'Gisela Wacholder';
/** Columns as [table, column] that deleting this kind of person empties. @param {'guest'|'customer'} who */
const cleared = (who) => Object.entries(PERSON_NAME_COLUMNS).filter(([, how]) => how[who] === 'cleared').map(([key]) => key.split('.'));

/** A project with the name in every column of the list, a booking note, an own step, and the same in the trash. */
function projectWith(db, who, more = {}) {
  const project = insert(db, 'projects', { name: 'Vase', ...more });
  const at = { project_id: project };
  const rows = cleared(who).filter(([table]) => table !== 'projects').map(([table, column]) => ({ table, column, id: insert(db, table, { ...at, [column]: PERSON }) }));
  for (const [table, column] of cleared(who).filter(([table]) => table === 'projects')) db.prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ?`).run(PERSON, project);
  insert(db, 'product_moves', { ...at, note: PERSON });
  insert(db, 'overhead_contributions', { ...at, person: 'Miete', note: PERSON });
  insert(db, 'slip_steps', { ...at, position: 1, kind: 'own', name: `${PERSON} anrufen` });
  const trash = trashed(db, { product_moves: [{ id: 50, ...at, note: PERSON }, { id: 51, project_id: project + 1, note: PERSON }] });
  return { project, rows, trash };
}

/** Nothing of the name in the columns of the list, the booking notes and the steps; other projects keep theirs. */
function gone(db, who, { project, trash }) {
  for (const [table, column] of cleared(who)) {
    const key = table === 'projects' ? 'id' : 'project_id';
    const left = db.prepare(`SELECT ${column} AS v FROM ${table} WHERE ${key} = ?`).all(project).filter((r) => String(r.v).includes('Gisela'));
    assert.deepEqual(left, [], `${table}.${column}`);
  }
  assert.deepEqual(values(db, 'product_moves', 'note'), []);
  assert.doesNotMatch(JSON.stringify(db.prepare('SELECT note FROM overhead_contributions').all()), /Gisela/);
  assert.deepEqual(trashRows(db, trash).product_moves.map((r) => r.note), [null, PERSON], 'trash: only the own project');
}

test('deleting a guest: every column of the list is empty, the name in a step of the job slip is replaced', () => {
  const db = database();
  const id = insert(db, 'users', { name: PERSON, pass: 'x', role: 'guest' });
  const made = projectWith(db, 'guest');
  insert(db, 'wishes', { user_id: id, user_name: PERSON, title: 'Vase', project_id: made.project });
  guestDataRemove(db, tempDir('lh-person-'), id);
  gone(db, 'guest', made);
  assert.deepEqual(values(db, 'slip_steps', 'name'), [`${DELETED_NAME} anrufen`]);
  for (const [key, how] of Object.entries(PERSON_NAME_COLUMNS).filter(([, h]) => h.guest === 'row')) {
    assert.deepEqual(values(db, key.split('.')[0], key.split('.')[1]), [], `${key} ${how.guest}`);
  }
});

test('anonymizing a customer: every column of the list and the booking notes are empty, live and in the trash', () => {
  const db = database();
  const customer = insert(db, 'customers', { name: PERSON, customer_no: 'K0001' });
  const made = projectWith(db, 'customer', { customer_id: customer });
  customerAnonymizeDb(/** @type {any} */ (db), (/** @type {Function} */ fn) => fn(), db.prepare('SELECT * FROM customers WHERE id = ?').get(customer));
  gone(db, 'customer', made);
});

test('deleting an account also takes its name out of the wish texts per piece, in the queue and in the trash', async () => {
  const name = 'Kim', other = 'Kimberly', { db, remove } = withAccount(name);
  const pieces = JSON.stringify([{ t: 'Mia', done_at: '2027-01-02', done_by: name }, { t: name, done_at: null, done_by: null },
    { t: 'Ole', done_at: '2027-01-02', done_by: other }]);
  insert(db, 'planned_prints', { piece_texts: pieces });
  const trash = trashed(db, { planned_prints: [{ id: 1, piece_texts: pieces }] });
  await remove();
  for (const stored of [values(db, 'planned_prints', 'piece_texts')[0], trashRows(db, trash).planned_prints[0].piece_texts]) {
    const now = JSON.parse(String(stored));
    assert.deepEqual(now.map((/** @type {any} */ p) => p.done_by), [DELETED_ACCOUNT, null, other]);
    assert.deepEqual(now.map((/** @type {any} */ p) => p.t), ['Mia', name, 'Ole'], 'the text itself stays');
  }
});
