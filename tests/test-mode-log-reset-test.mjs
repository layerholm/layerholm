// Test mode for selling: the log entry of going live names how many records of each kind were deleted (no names), and "reset everything"
// with "keep settings" in the middle of a test removes the test data, leaves the switch on and allows a new test invoice right away.
import { ok, startServer, client, lineRead } from './helpers.mjs';
import { ADDRESS, mustCall, setUpSeller } from './test-mode-setup.mjs';

const app = await startServer();
const call = client(app.H);
const must = mustCall(call);
const password = 'test-mode-log-password';
const CUSTOMER = 'Testfrau Sonderbar';

/** One test order with a test invoice; returns the invoice. @param {number} customerId @param {number} price */
async function invoiced(customerId, price) {
  const p = await must('POST', 'projects', { name: `Auftrag ${price}` });
  await must('PUT', `projects/${p.id}`, { name: `Auftrag ${price}`, customer_id: customerId, price_agreed: price });
  return must('POST', `invoices/project/${p.id}`, {});
}
/** Rows of the test tables. */
const left = () => lineRead(app.data, `SELECT (SELECT COUNT(*) FROM invoices) AS invoices, (SELECT COUNT(*) FROM payments) AS payments,
  (SELECT COUNT(*) FROM dunnings) AS dunnings, (SELECT COUNT(*) FROM customers) AS customers, (SELECT COUNT(*) FROM test_project_state) AS states`);

try {
  await setUpSeller(must, password);
  await must('POST', 'invoices/test-mode', { action: 'start' });
  const a = await must('POST', 'customers', { name: CUSTOMER, ...ADDRESS });
  await must('POST', 'customers', { name: 'Zweite Testperson', ...ADDRESS });
  // 3 invoices, 1 cancellation (a correction), 2 payments; 2 customers
  const one = await invoiced(a.id, 100), two = await invoiced(a.id, 200), three = await invoiced(a.id, 300);
  await must('POST', `invoices/${one.id}/payment`, { amount: 40 });
  await must('POST', `invoices/${two.id}/payment`, { amount: 50 });
  await must('POST', `invoices/${three.id}/cancel`, { reason: 'x' });
  await must('POST', 'invoices/test-mode', { action: 'finish', confirm: true });
  const entry = lineRead(app.data,
    "SELECT COUNT(*) AS n, MAX(text) AS message, group_concat(text) AS everything FROM app_log WHERE text LIKE ?", 'Testmodus beendet%');
  const want = 'Testmodus beendet, Testdaten gelöscht (Rechnungen: 3, Korrekturen: 1, Zahlungen: 2, Mahnungen: 0, Kunden: 2)';
  ok(entry.n === 1 && entry.message === want, `log names the counts: ${entry.message}`);
  ok(!entry.everything.includes('Sonderbar') && !entry.everything.includes('Zweite'), 'and no customer names');

  // ---- reset everything, keep settings, in the middle of a test ----
  await must('POST', 'invoices/test-mode', { action: 'start' });
  const b = await must('POST', 'customers', { name: CUSTOMER, ...ADDRESS });
  const inv = await invoiced(b.id, 80);
  await must('POST', `invoices/${inv.id}/payment`, { amount: 10 });
  const reset = await call('POST', 'demo/reset', { password, confirm: 'ZURÜCKSETZEN', keep_settings: true });
  ok(reset.status === 200 && reset.body.keep_settings === true,
    `reset works without the tick for invoices: test invoices need no retention (${reset.status} ${reset.body?.error || ''})`);
  const rows = left();
  ok(Object.values(rows).every((n) => n === 0), `test data is gone: ${JSON.stringify(rows)}`);
  const state = await must('GET', 'invoices/test-mode');
  ok(state.on && !state.reason && Object.values(state.counts).every((n) => n === 0), `the switch stays on: ${JSON.stringify(state)}`);
  const c = await must('POST', 'customers', { name: 'Danach', ...ADDRESS });
  const after = await invoiced(c.id, 25);
  ok(after.no.startsWith('TEST-') && after.test && after.no !== inv.no, `a new test invoice with a new test number (${after.no}, before ${inv.no})`);
  await must('POST', 'invoices/test-mode', { action: 'finish', confirm: true });
  const first = await invoiced((await must('POST', 'customers', { name: 'Echt', ...ADDRESS })).id, 25);
  ok(/^\d{4}-001$/.test(first.no), `going live still starts the real numbers at 001 (${first.no})`);
} catch (e) {
  ok(false, `${e.stack || e}`);
} finally {
  await app.stop();
}
