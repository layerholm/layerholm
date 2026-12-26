// Test mode for selling: the owner plays through customers, offers, invoices, payments and reminders before going live. Records created meanwhile carry
// is_test (customers, invoices; payments and reminders belong to their invoice), test numbers start with "TEST-" and never touch the real number ranges.
// What a test invoice changes on an existing project is remembered (test_project_state) and put back when the test data is deleted.
// Only database functions here: the app, the reports and lib/db/names-rollback.js (step back to an older version) use them.
import { settingSet, settingDelete } from '../core/setting-save.js';

/** Setting "test mode is on" (written only here, never by PUT settings). */
export const TEST_SETTING = 'invoice_test';
/** Start of every test number. */
export const TEST_PREFIX = 'TEST-';
/** One sentence after a restore that had to clean up (user text, German). */
export const TEST_CLEARED = 'Die App hat die Testdaten wie bei „Richtig starten“ gelöscht und den Testmodus ausgeschaltet.';
/** Mark on test documents (user text, German). */
export const TEST_MARK = 'TEST, keine gültige Rechnung';
/** Project columns a test document can change. */
const PROJECT_COLUMNS = ['invoice_no', 'invoice_date', 'paid', 'paid_at', 'stage', 'closed', 'quote_vat', 'customer_id'];
/** Digits of the running number: documents as in the real range (001), customers K0001. */
const INVOICE_DIGITS = 3;
const CUSTOMER_DIGITS = 4;
/** Invoices of the test (subquery). */
const TEST_INVOICES = 'SELECT id FROM invoices WHERE is_test = 1';

/**
 * Does the table exist?
 * @param {import('../core/types.js').Db} db
 * @param {string} table
 * @returns {boolean}
 */
const hasTable = (db, table) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
/**
 * Does this database know test records at all (older databases do not)?
 * @param {import('../core/types.js').Db} db
 * @param {string} table
 * @returns {boolean}
 */
const hasMarker = (db, table) => db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === 'is_test');

/**
 * Is test mode switched on?
 * @param {import('../core/types.js').Db} db
 * @returns {boolean}
 */
export const testActive = (db) => db.prepare('SELECT value FROM settings WHERE key = ?').get(TEST_SETTING)?.value === 'true';
/**
 * Switch test mode on or off.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} on
 * @returns {void}
 */
export function testSwitch(db, on) {
  if (on) settingSet(db, TEST_SETTING, true);
  else settingDelete(db, TEST_SETTING);
}

/**
 * Was a real document number ever issued here? Then testing is no longer possible.
 * @param {import('../core/types.js').Db} db
 * @returns {boolean}
 */
export function hasRealReceipts(db) {
  return !!db.prepare(`SELECT 1 FROM invoices WHERE is_test IS NOT 1
    UNION ALL SELECT 1 FROM invoice_numbers_issued WHERE no NOT LIKE '${TEST_PREFIX}%'
    UNION ALL SELECT 1 FROM projects WHERE COALESCE(invoice_no, '') <> '' AND invoice_no NOT LIKE '${TEST_PREFIX}%'
    UNION ALL SELECT 1 FROM settings WHERE key GLOB 'invoice_seq_[0-9]*' AND CAST(value AS INTEGER) > 0
    LIMIT 1`).get();
}

/**
 * Next number of a test counter: highest of counter and existing numbers + 1.
 * @param {import('../core/types.js').Db} db
 * @param {string} key counter in settings
 * @param {string[]} used existing test numbers
 * @returns {number}
 */
function testCounterNext(db, key, used) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  const next = Math.max(row ? Number(JSON.parse(String(row.value))) || 0 : 0, ...used.map((no) => Number(/(\d+)$/.exec(no)?.[1]) || 0), 0) + 1;
  settingSet(db, key, next);
  return next;
}
/**
 * Next test document number TEST-YYYY-NNN.
 * @param {import('../core/types.js').Db} db
 * @param {string} year
 * @returns {string}
 */
export function nextTestInvoiceNo(db, year) {
  const used = db.prepare('SELECT no FROM invoices WHERE no LIKE ?').all(`${TEST_PREFIX}${year}-%`).map((r) => String(r.no));
  return `${TEST_PREFIX}${year}-${String(testCounterNext(db, `test_invoice_seq_${year}`, used)).padStart(INVOICE_DIGITS, '0')}`;
}
/**
 * Next test customer number TEST-K0001.
 * @param {import('../core/types.js').Db} db
 * @returns {string}
 */
export function nextTestCustomerNo(db) {
  const used = db.prepare('SELECT customer_no FROM customers WHERE customer_no LIKE ?').all(`${TEST_PREFIX}%`).map((r) => String(r.customer_no));
  return `${TEST_PREFIX}K${String(testCounterNext(db, 'test_customer_seq', used)).padStart(CUSTOMER_DIGITS, '0')}`;
}

/**
 * In the test mode marks a new document as test; the trigger's entry in the list of issued numbers goes again.
 * @param {import('../core/types.js').Db} db
 * @param {string} no document number
 * @param {number} id
 * @returns {number} id
 */
export function markIfTest(db, no, id) {
  if (!testActive(db)) return id;
  db.prepare('UPDATE invoices SET is_test = 1 WHERE id = ?').run(id);
  db.prepare('DELETE FROM invoice_numbers_issued WHERE no = ?').run(no);
  return id;
}
/**
 * Test documents and real ones are never mixed: a correction only for an invoice of the running kind.
 * @param {import('../core/types.js').Db} db
 * @param {number} id invoice
 * @returns {boolean}
 */
export const fitsMode = (db, id) => !testActive(db) || isTestInvoice(db, id); // without a running test there are no test invoices
/**
 * Mark for the frozen data of a new document: PDF, print view and e-invoice read it from there.
 * @param {import('../core/types.js').Db} db
 * @returns {{ test?: true }}
 */
export const testFlag = (db) => (testActive(db) ? { test: true } : {});
/**
 * Number of a new customer; in the test mode a test number and the mark.
 * @param {import('../core/types.js').Db} db
 * @param {() => string} realNo next number of the real range
 * @returns {{ customer_no: string, is_test?: number }}
 */
export const customerMarks = (db, realNo) => (testActive(db) ? { customer_no: nextTestCustomerNo(db), is_test: 1 } : { customer_no: realNo() });
/**
 * A change a person makes to a record. In the test mode only a test customer put on a project is remembered (and taken off again with the test
 * data). Whatever else the person changes on a project stays: what the test had noted for that column is forgotten.
 * @param {import('../core/types.js').Db} db
 * @param {string} table
 * @param {number} id
 * @param {() => unknown} write does the change
 * @returns {void}
 */
export function writeTracked(db, table, id, write) {
  if (table !== 'projects' || !testActive(db)) { write(); return; }
  /** The project row as it is now. @returns {Record<string, any>} */
  const read = () => db.prepare('SELECT * FROM projects WHERE id = ?').get(id) ?? {};
  const before = read();
  write();
  const after = read();
  for (const col of PROJECT_COLUMNS.filter((c) => before[c] !== after[c])) {
    if (col === 'customer_id' && isTestCustomer(db, after[col])) rememberColumn(db, id, col, before[col], after[col]);
    else db.prepare('DELETE FROM test_project_state WHERE project_id = ? AND col = ?').run(id, col);
  }
}
/**
 * Customers and their orders without the test, for the customer data in the receipt archive.
 * @param {import('../core/types.js').Db} db
 * @returns {{ customers: any[], projects: any[] }} projects with c_no and c_name
 */
export function realCustomerData(db) {
  const customers = db.prepare('SELECT * FROM customers WHERE is_test IS NOT 1 ORDER BY customer_no, id').all();
  const byId = new Map(customers.map((c) => [c.id, c]));
  const test = testActive(db); // the orders only differ from what is real while a test runs
  const projects = db.prepare('SELECT * FROM projects ORDER BY id').all().map((p) => (test ? realProject(db, p) : p)).filter((p) => byId.has(p.customer_id))
    .map((p) => ({ ...p, c_no: byId.get(p.customer_id)?.customer_no, c_name: byId.get(p.customer_id)?.name }));
  return { customers, projects };
}
/**
 * Own invoices of the test mode: they do not have to be kept, so removing everything needs no extra confirmation for them.
 * @param {import('../core/types.js').Db} db
 * @returns {number} without sample data
 */
export const ownTestInvoices = (db) => (hasTable(db, 'invoices')
  ? Number(db.prepare("SELECT COUNT(*) AS n FROM invoices WHERE is_test = 1 AND rowid NOT IN (SELECT rid FROM demo_rows WHERE tbl = 'invoices')").get()?.n) : 0);
/**
 * Is this a test invoice (also cancellation, credit note)?
 * @param {import('../core/types.js').Db} db
 * @param {number} id
 * @returns {boolean}
 */
export const isTestInvoice = (db, id) => !!db.prepare('SELECT 1 FROM invoices WHERE id = ? AND is_test = 1').get(id);
/**
 * Is this a test customer?
 * @param {import('../core/types.js').Db} db
 * @param {unknown} id
 * @returns {boolean}
 */
export const isTestCustomer = (db, id) => id != null && !!db.prepare('SELECT 1 FROM customers WHERE id = ? AND is_test = 1').get(Number(id));

/**
 * Remembers one changed project column: the value from before the test stays; if a person changed it in between, theirs becomes the old one.
 * @param {import('../core/types.js').Db} db
 * @param {number} projectId
 * @param {string} column
 * @param {unknown} before
 * @param {unknown} after
 * @returns {void}
 */
function rememberColumn(db, projectId, column, before, after) {
  const row = db.prepare('SELECT old_value, new_value FROM test_project_state WHERE project_id = ? AND col = ?').get(projectId, column);
  const old = row && row.new_value === JSON.stringify(before) ? row.old_value : JSON.stringify(before);
  db.prepare('INSERT OR REPLACE INTO test_project_state (project_id, col, old_value, new_value) VALUES (?, ?, ?, ?)')
    .run(projectId, column, old, JSON.stringify(after));
}
/**
 * Runs a change and, in test mode, remembers what it did to the project. Call inside a transaction.
 * @template T
 * @param {import('../core/types.js').Db} db
 * @param {number|null|undefined} projectId
 * @param {() => T} change
 * @returns {T}
 */
export function trackProject(db, projectId, change) {
  if (!projectId || !testActive(db)) return change();
  /** The project row as it is now. @returns {Record<string, any>|undefined} */
  const read = () => db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  const before = read();
  const result = change();
  const after = read();
  if (!before || !after) return result;
  for (const col of PROJECT_COLUMNS) if (before[col] !== after[col]) rememberColumn(db, projectId, col, before[col], after[col]);
  return result;
}
/**
 * The project without what the test did to it (for annual list, archive and other real reports, and for the clean-up).
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} project row with id
 * @returns {Record<string, any>} copy
 */
export function realProject(db, project) {
  const real = { ...project };
  const rows = db.prepare('SELECT col, old_value, new_value FROM test_project_state WHERE project_id = ?').all(project.id);
  for (const r of rows) {
    const col = String(r.col);
    if (col in real && JSON.stringify(real[col]) === r.new_value) real[col] = JSON.parse(String(r.old_value));
  }
  // a test invoice on the project whose history is unknown (restored backup): without invoice, not paid
  if (String(real.invoice_no || '').startsWith(TEST_PREFIX)) Object.assign(real, { invoice_no: null, invoice_date: null, paid: 0, paid_at: null });
  if (isTestCustomer(db, real.customer_id)) {
    const before = rows.find((r) => r.col === 'customer_id');
    const old = before ? JSON.parse(String(before.old_value)) : null;
    real.customer_id = isTestCustomer(db, old) ? null : old;
  }
  return real;
}
/**
 * Puts one project back to the state without the test.
 * @param {import('../core/types.js').Db} db
 * @param {number} id
 * @returns {void}
 */
function revertProject(db, id) {
  const now = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
  if (!now) return;
  const real = realProject(db, now);
  const changed = PROJECT_COLUMNS.filter((col) => col !== 'paid_at' && col in now && real[col] !== now[col]);
  if (changed.length) db.prepare(`UPDATE projects SET ${changed.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...changed.map((c) => real[c]), id);
  // the triggers set or clear "paid on" with "paid", so it is written afterwards
  if ('paid_at' in now && (real.paid_at !== now.paid_at || changed.includes('paid'))) db.prepare('UPDATE projects SET paid_at = ? WHERE id = ?').run(real.paid_at, id);
}
/**
 * Projects the test touched or that point to test records.
 * @param {import('../core/types.js').Db} db
 * @returns {number[]}
 */
function testProjectIds(db) {
  return db.prepare(`SELECT project_id AS id FROM test_project_state
    UNION SELECT id FROM projects WHERE invoice_no LIKE '${TEST_PREFIX}%' OR customer_id IN (SELECT id FROM customers WHERE is_test = 1)`)
    .all().map((r) => Number(r.id));
}

/**
 * What the test has created so far.
 * @param {import('../core/types.js').Db} db
 * @returns {{ invoices: number, corrections: number, payments: number, dunnings: number, customers: number }}
 */
export function testCounts(db) {
  /** Rows of a test query; 0 without the table. @param {string} table @param {string} sql @returns {number} */
  const count = (table, sql) => (hasTable(db, table) ? Number(db.prepare(sql).get()?.n) : 0);
  return {
    invoices: count('invoices', "SELECT COUNT(*) AS n FROM invoices WHERE is_test = 1 AND type = 'invoice'"),
    corrections: count('invoices', "SELECT COUNT(*) AS n FROM invoices WHERE is_test = 1 AND type <> 'invoice'"),
    payments: count('payments', `SELECT COUNT(*) AS n FROM payments WHERE invoice_id IN (${TEST_INVOICES})`),
    dunnings: count('dunnings', `SELECT COUNT(*) AS n FROM dunnings WHERE invoice_id IN (${TEST_INVOICES})`),
    customers: count('customers', 'SELECT COUNT(*) AS n FROM customers WHERE is_test = 1'),
  };
}
/**
 * Is there anything of a test in this database?
 * @param {import('../core/types.js').Db} db
 * @returns {boolean}
 */
export function hasTestData(db) {
  if (!hasTable(db, 'invoices') || !hasMarker(db, 'invoices') || !hasMarker(db, 'customers')) return false;
  return testActive(db) || Object.values(testCounts(db)).some((n) => n > 0);
}

/**
 * Removes test customers and test invoice traces from trash entries, so a restore from the trash brings no test record back.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function cleanTrash(db) {
  if (!hasTable(db, 'trash')) return;
  for (const entry of db.prepare("SELECT id, data FROM trash WHERE kind IN ('customers', 'projects')").all()) {
    const data = JSON.parse(String(entry.data));
    if ((data.rows?.customers || []).some((/** @type {any} */ c) => c.is_test)) { db.prepare('DELETE FROM trash WHERE id = ?').run(entry.id); continue; }
    const rows = data.rows?.projects;
    if (!rows) continue;
    data.rows.projects = rows.map((/** @type {any} */ p) => realProject(db, p));
    db.prepare('UPDATE trash SET data = ? WHERE id = ?').run(JSON.stringify(data), entry.id);
  }
}
/**
 * Deletes everything the test created, puts the projects back and switches test mode off. Call inside a transaction.
 * Company details, logo, texts and periods stay; the real number ranges were never touched.
 * @param {import('../core/types.js').Db} db
 * @returns {ReturnType<typeof testCounts>} what was deleted
 */
export function purgeTestData(db) {
  cleanTrash(db);
  return purgeRecords(db);
}
/**
 * The clean-up of purgeTestData without the trash (after a restore the trash is current and must not be judged by the history of the backup).
 * @param {import('../core/types.js').Db} db
 * @returns {ReturnType<typeof testCounts>} what was deleted
 */
function purgeRecords(db) {
  const deleted = testCounts(db);
  for (const id of testProjectIds(db)) revertProject(db, id);
  if (hasTable(db, 'dunnings')) db.exec(`DELETE FROM dunnings WHERE invoice_id IN (${TEST_INVOICES})`);
  db.exec(`DELETE FROM payments WHERE invoice_id IN (${TEST_INVOICES});
    DELETE FROM invoices WHERE is_test = 1;
    DELETE FROM invoice_numbers_issued WHERE no LIKE '${TEST_PREFIX}%';
    DELETE FROM customers WHERE is_test = 1;
    DELETE FROM test_project_state;
    DELETE FROM settings WHERE key GLOB 'test_invoice_seq_*' OR key = 'test_customer_seq'`);
  db.exec(`DELETE FROM invoice_logos WHERE NOT EXISTS (SELECT 1 FROM invoices i WHERE instr(COALESCE(i.data, ''), 'logo:' || invoice_logos.hash) > 0)`);
  testSwitch(db, false);
  return deleted;
}

/**
 * Before a restore with accounts (invoices stay current then). A running test goes on while no real receipt exists, also when it has
 * no test invoice yet. Otherwise the current data is cleaned like "Richtig starten" first, so that no half test state survives. Call inside the restore transaction.
 * @param {import('../core/types.js').Db} db
 * @returns {{ goesOn: boolean, history: any[], cleared: boolean }}
 */
export function testBeforeRestore(db) {
  if (!hasTable(db, 'invoices') || !hasMarker(db, 'invoices')) return { goesOn: false, history: [], cleared: false };
  const goesOn = testActive(db) && !hasRealReceipts(db);
  const history = goesOn ? db.prepare('SELECT * FROM test_project_state').all() : [];
  const cleared = !goesOn && hasTestData(db);
  if (cleared) purgeTestData(db);
  return { goesOn, history, cleared };
}
/**
 * A running test goes on: restored projects that carry a test number without a test invoice go back to the state without it, so that
 * "paid" from before the test is not lost. The history of the current test counts on top of the one from the backup.
 * @param {import('../core/types.js').Db} db
 * @param {any[]} history test_project_state before the restore
 * @returns {void}
 */
function testContinue(db, history) {
  const dangling = db.prepare(`SELECT id FROM projects p WHERE invoice_no LIKE '${TEST_PREFIX}%'
    AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.project_id = p.id AND i.no = p.invoice_no)`).all().map((r) => Number(r.id));
  for (const id of dangling) {
    revertProject(db, id);
    db.prepare('DELETE FROM test_project_state WHERE project_id = ?').run(id);
  }
  db.exec('DELETE FROM test_project_state WHERE project_id IN (SELECT project_id FROM invoices WHERE project_id IS NOT NULL)'); // these stay as they are now
  const put = db.prepare('INSERT OR REPLACE INTO test_project_state (project_id, col, old_value, new_value) VALUES (?, ?, ?, ?)');
  for (const r of history) if (!dangling.includes(Number(r.project_id))) put.run(r.project_id, r.col, r.old_value, r.new_value);
  testSwitch(db, true);
}
/**
 * After the tables came from the backup, before projects with invoices are written back: the test state fits the invoices that stayed. A backup
 * from the test must not change real numbers, payments or order states, nor bring test customers or the test mode back.
 * @param {import('../core/types.js').Db} db
 * @param {ReturnType<typeof testBeforeRestore>|null} before null = a move, everything comes from the backup
 * @returns {boolean} true = test data or the test mode were removed
 */
export function testAfterRestore(db, before) {
  if (!before) return false;
  if (before.goesOn) { testContinue(db, before.history); return false; }
  const left = hasTestData(db) || (hasTable(db, 'test_project_state') && testProjectIds(db).length > 0);
  if (left) purgeRecords(db);
  return before.cleared || left;
}

/** Names version from which the app knows test records. An older one would show them as real, so the step back to it deletes them. */
export const TEST_SINCE = 23;
