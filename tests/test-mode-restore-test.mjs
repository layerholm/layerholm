// Test mode for selling and restoring a backup (during the test and after going live).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client } from './helpers.mjs';
import { ADDRESS, mustCall, setUpSeller } from './test-mode-setup.mjs';

const password = crypto.randomBytes(9).toString('hex');
const YEAR = String(new Date().getFullYear());

/** A server with invoice details, one existing customer with an order, and the calls for it. */
async function prepared(options = {}) {
  const s = await startServer(options);
  const call = client(s.H);
  const must = mustCall(call);
  await setUpSeller(must, password);
  const real = await must('POST', 'customers', { name: 'Bestand', ...ADDRESS });
  const p = await must('POST', 'projects', { name: 'Halter' });
  await must('PUT', `projects/${p.id}`, { name: 'Halter', customer_id: real.id, price_agreed: 119 });
  return { s, must, call, pid: p.id };
}
/** Run a test invoice with test customer, payment and reminder. */
async function playTest({ must, pid }) {
  await must('POST', 'invoices/test-mode', { action: 'start' });
  await must('POST', 'customers', { name: 'Probekunde', ...ADDRESS });
  const inv = await must('POST', `invoices/project/${pid}`, {});
  await must('POST', `invoices/${inv.id}/payment`, { amount: 119 });
  return inv;
}
/** Read the database of a data folder. */
function sql(data, query) {
  const db = new DatabaseSync(path.join(data, 'layerholm.db'), { readOnly: true });
  try { return db.prepare(query).all(); } finally { db.close(); }
}
/** Number of rows in a table. */
const count = (data, table, where = '1') => sql(data, `SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`)[0].n;

const a = await prepared();
try {
  await playTest(a);
  const during = (await a.must('POST', 'backups', {}))[0].name;
  await a.must('POST', `backups/${during}/restore`, {});
  await a.must('POST', 'auth/login', { name: 'chef', password });
  ok((await a.must('GET', 'invoices/test-mode')).on && count(a.s.data, 'invoices', 'is_test = 1') === 1 && count(a.s.data, 'customers', 'is_test = 1') === 1
    && count(a.s.data, 'test_project_state') > 0, 'restore while testing: the test goes on');

  await a.must('POST', 'invoices/test-mode', { action: 'finish', confirm: true });
  const first = await a.must('POST', `invoices/project/${a.pid}`, {});
  await a.must('POST', `backups/${during}/restore`, {});
  await a.must('POST', 'auth/login', { name: 'chef', password });
  const state = await a.must('GET', 'invoices/test-mode');
  const project = sql(a.s.data, `SELECT invoice_no, paid FROM projects WHERE id = ${a.pid}`)[0];
  ok(!state.on && count(a.s.data, 'customers', 'is_test = 1') === 0 && count(a.s.data, 'invoices') === 1 && count(a.s.data, 'test_project_state') === 0,
    'restoring a backup from the test after going live brings no test customer and no test mode back');
  ok(project.invoice_no === first.no && first.no === `${YEAR}-001`, `the real invoice stays on the order (${project.invoice_no})`);
} catch (e) {
  ok(false, `${e.stack || e}`);
  console.log(a.s.log().slice(-2000));
} finally {
  await a.s.stop();
}
