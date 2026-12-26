// "Richtig starten" keeps what a person changed themselves (f13e2): stage, "paid" and "closed" set by hand on a project with a test customer,
// before, after and around a test invoice with payment. The same must hold after restoring a backup during the test and after going live.
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client } from './helpers.mjs';
import { ADDRESS, mustCall, setUpSeller } from './test-mode-setup.mjs';

const password = crypto.randomBytes(9).toString('hex');
const NAMES = ['hand only', 'test then hand', 'hand then test', 'both ways', 'test only'];
/** What must be left after going live: stage, paid, closed. */
const EXPECTED = { 'hand only': ['delivered', 1, 1], 'test then hand': ['delivered', 0, 1], 'hand then test': ['delivered', 0, 0],
  'both ways': ['requested', 1, 0], 'test only': ['requested', 0, 0] };

const s = await startServer({});
const call = client(s.H);
const must = mustCall(call);
const ids = {};
/** Stage, paid, closed and customer of every project. */
function rows() {
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'), { readOnly: true });
  try {
    return Object.fromEntries(db.prepare('SELECT name, stage, paid, paid_at, closed, customer_id FROM projects').all()
      .map((p) => [p.name, [p.stage || 'requested', p.paid, p.closed, p.customer_id, !!p.paid_at]]));
  } finally { db.close(); }
}
let customer = 0;
/** Save the project like the project window does: with the customer every time. */
const save = (name, fields) => must('PUT', `projects/${ids[name]}`, { name, customer_id: customer, price_agreed: 10, ...fields });
/** Test invoice with full payment. */
async function testPaid(name) {
  const inv = await must('POST', `invoices/project/${ids[name]}`, {});
  await must('POST', `invoices/${inv.id}/payment`, { amount: 10 });
}
/** Compare the projects with what has to be left. */
function check(label) {
  const is = rows();
  for (const name of NAMES) {
    const [stage, paid, closed, customerId, paidAt] = is[name];
    ok(JSON.stringify([stage, paid, closed]) === JSON.stringify(EXPECTED[name]) && customerId === null && paidAt === !!paid,
      `${label}, ${name}: ${stage}, paid ${paid}, closed ${closed} (expected ${EXPECTED[name]})`);
  }
}
try {
  await setUpSeller(must, password);
  for (const name of NAMES) {
    ids[name] = (await must('POST', 'projects', { name })).id;
    await must('PUT', `projects/${ids[name]}`, { name, price_agreed: 10, stage: 'requested' });
  }
  await must('POST', 'invoices/test-mode', { action: 'start' });
  customer = (await must('POST', 'customers', { name: 'Probekunde', ...ADDRESS })).id;
  for (const name of NAMES) await save(name, {});
  await save('hand only', { stage: 'delivered', paid: true, closed: true });
  await testPaid('test then hand');
  await save('test then hand', { stage: 'delivered', paid: true, closed: true });
  await save('hand then test', { stage: 'delivered' });
  await testPaid('hand then test');
  // "paid" is locked while there is an invoice: by hand only again after the test cancellation, then off and on once more
  const cancelled = await must('POST', `invoices/project/${ids['both ways']}`, {});
  await must('POST', `invoices/${cancelled.id}/cancel`, { reason: 'Probe' });
  for (const paid of [true, false, true]) await save('both ways', { paid });
  await testPaid('test only');
  const during = (await must('POST', 'backups', {}))[0].name;
  await must('POST', `backups/${during}/restore`, {});
  await must('POST', 'auth/login', { name: 'chef', password });
  await must('POST', 'invoices/test-mode', { action: 'finish', confirm: true });
  check('going live after a restore during the test');
  await must('POST', `backups/${during}/restore`, {});
  await must('POST', 'auth/login', { name: 'chef', password });
  check('restoring the test backup after going live');
} catch (e) {
  ok(false, `${e.stack || e}`);
  console.log(s.log().slice(-2000));
} finally {
  await s.stop();
}
process.exit(process.exitCode || 0);
