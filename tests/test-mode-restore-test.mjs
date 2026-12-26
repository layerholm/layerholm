// Test mode for selling and going back: restoring a backup (during the test and after going live) and the step back to an older version
// (lib/db/names-rollback.js --values-back), which does not know test records and would show them as real ones.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { APP, ok, startServer, client } from './helpers.mjs';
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

const b = await prepared({ keepData: true });
try {
  const inv = await playTest(b);
  await b.must('POST', `invoices/${inv.id}/reminder`, { level: 1 }).catch(() => {}); // paid: no reminder
  await b.s.stop();
} catch (e) {
  ok(false, `${e.stack || e}`);
}
// the server of b is stopped, its data stays for the step back
const data = b.s.data;
/** The command install.sh runs; returns its exit code and output. */
function rollback(...args) {
  try { return { code: 0, out: String(execFileSync(process.execPath, ['lib/db/names-rollback.js', '--data', data, '--values-back', ...args], { cwd: APP, timeout: 300000 })) }; }
  catch (e) { return { code: e.status, out: `${e.stdout}${e.stderr}` }; }
}
if (!fs.existsSync(path.join(data, 'layerholm.db'))) ok(false, 'data of the second server is gone');
ok(rollback('--names-version', '23', '--check').code === 3 && count(data, 'invoices') === 1, 'a version that knows the test mode: nothing to do');
ok(rollback('--names-version', '22', '--check').code === 0 && count(data, 'invoices') === 1, 'an older version: the step back is needed, --check changes nothing');
const done = rollback('--names-version', '22');
ok(done.code === 0 && /Testrechnungen/.test(done.out), `step back says that test data was deleted (${done.code})`);
ok(count(data, 'invoices') === 0 && count(data, 'payments') === 0 && count(data, 'customers') === 1 && count(data, 'invoice_numbers_issued') === 0
  && !sql(data, `SELECT invoice_no FROM projects WHERE id = ${b.pid}`)[0].invoice_no, 'the older version gets no test records');
ok(sql(data, 'PRAGMA user_version')[0].user_version === 22, 'database marked with the older version');
ok(fs.readdirSync(path.join(data, 'backups')).some((n) => /rueckweg|rollback/.test(n)), 'the state from before is set aside');
fs.rmSync(data, { recursive: true, force: true });
process.exit(process.exitCode || 0);
