// Invoices: tax rate per customer and order (precedence order > customer > setting, rate in the "issue invoice" window),
// search in the invoice ledger (partial number, customer, project) with counts per state, "new invoice" (search customer/order),
// document window with related documents and project, dunning list with filters and name of the last level in the dunning list.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client } from './helpers.mjs';

const server = await startServer();
const call = client(server.H);
/**
 * Call that must succeed (otherwise an exception with status and message).
 * @param {string} m
 * @param {string} p
 * @param {unknown} [body]
 * @returns {Promise<any>}
 */
const must = async (m, p, body) => {
  const r = await call(m, p, body);
  if (r.status >= 400) throw new Error(`${m} ${p}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
};
try {
  await must('POST', 'auth/setup', { name: 'test', password: crypto.randomBytes(9).toString('hex') });
  const st = await must('GET', 'settings');
  const ui = { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), invoicing: true, customers: true, dunning: true } };
  await must('PUT', 'settings', { ui, quote_vat_pct: 19, biz_name: 'Muster 3D', biz_owner: 'Max Muster', biz_street: 'Werkstattweg 1', biz_zip: '12345',
    biz_city: 'Musterstadt', biz_taxno: '12/345/67890', biz_email: 'rechnung@example.org', biz_phone: '01234 5678', biz_pay_days: 14 });

  // ---- Tax rate on the customer: validation as everywhere (0 or 1–100 %, not negative) ----
  const customerA = await must('POST', 'customers', { name: 'Bücherei Nord', street: 'Weg 2', zip: '54321', city: 'Nordstadt', email: 'nord@example.org', vat_pct: '7' });
  ok(customerA.vat_pct === 7, `Customer saved with tax rate 7 % (${customerA.vat_pct})`);
  const neg = await call('PUT', `customers/${customerA.id}`, { vat_pct: '-5' });
  const big = await call('PUT', `customers/${customerA.id}`, { vat_pct: '150' });
  ok(neg.status === 400 && big.status === 400, `invalid tax rate on the customer rejected (${neg.status}/${big.status})`);
  const customerB = await must('POST', 'customers', { name: 'Muster GmbH', street: 'Industriestr. 10', zip: '54321', city: 'Beispielstadt', email: 'einkauf@example.com' });
  ok(customerB.vat_pct == null, 'Customer without tax rate: empty (= setting)');

  /**
   * Create a project with customer and price.
   * @param {string} name
   * @param {number|null} customerId
   * @param {number} price
   * @param {Record<string, unknown>} [extra]
   * @returns {Promise<any>}
   */
  const project = async (name, customerId, price, extra = {}) => {
    const p = await must('POST', 'projects', { name });
    await must('PUT', `projects/${p.id}`, { name, customer_id: customerId, price_agreed: price, ...extra });
    return p;
  };
  // ---- Precedence: customer ----
  const p1 = await project('Regalschilder', customerA.id, 107);
  const tx1 = await must('GET', `invoices/tax-mode/${p1.id}`);
  ok(tx1.vat === 7 && tx1.vat_source === 'customer', `Issue invoice shows 7 % from the customer (${tx1.vat} ${tx1.vat_source})`);
  const inv1 = await must('POST', `invoices/project/${p1.id}`, { service_date: '2026-11-20' });
  ok(inv1.vat === 7 && inv1.net === 100 && inv1.tax === 7, `Invoice with the rate of the customer: ${inv1.vat} %, net ${inv1.net}, VAT ${inv1.tax}`);
  // ---- Precedence: order before customer ----
  const p2 = await project('Buchstützen', customerA.id, 119, { quote_vat: 19 });
  const tx2 = await must('GET', `invoices/tax-mode/${p2.id}`);
  ok(tx2.vat === 19 && tx2.vat_source === 'project', `own rate of the order takes precedence (${tx2.vat} ${tx2.vat_source})`);
  // ---- Setting when there is no customer/order rate ----
  const p3 = await project('Spare part', customerB.id, 238);
  const tx3 = await must('GET', `invoices/tax-mode/${p3.id}`);
  ok(tx3.vat === 19 && tx3.vat_source === 'setting', `otherwise the general setting (${tx3.vat} ${tx3.vat_source})`);
  // ---- Rate entered in the "issue invoice" window: validated, saved on the order ----
  const badVat = await call('POST', `invoices/project/${p3.id}`, { service_date: '2026-11-20', vat: '-1' });
  const zeroVat = await call('POST', `invoices/project/${p3.id}`, { service_date: '2026-11-20', vat: '0' });
  ok(badVat.status === 400 && zeroVat.status === 400, `negative rate and 0 % with VAT rejected (${badVat.status}/${zeroVat.status})`);
  const after0 = (await must('GET', `projectsummary?id=${p3.id}`))[0];
  ok(after0.quote_vat == null && !after0.invoice_no, 'rejected: order unchanged, no invoice (all or nothing)');
  const inv3 = await must('POST', `invoices/project/${p3.id}`, { service_date: '2026-11-20', vat: '7,0' });
  const after3 = (await must('GET', `projectsummary?id=${p3.id}`))[0];
  ok(inv3.vat === 7 && inv3.total === 238 && after3.quote_vat === 7, `entered rate applies and is stored on the order (${inv3.vat} %, order ${after3.quote_vat})`);

  // ---- Search in the invoice ledger ----
  const part = inv3.no.slice(-3);
  const s1 = await must('GET', `invoices/ledger?q=${encodeURIComponent(part)}`);
  ok(s1.list.length === 1 && s1.list[0].no === inv3.no, `Partial number "${part}" finds ${inv3.no}`);
  const s2 = await must('GET', 'invoices/ledger?q=b%C3%BCcherei');
  ok(s2.list.length === 1 && s2.list[0].id === inv1.id, 'Customer name (case-insensitive) finds the invoice');
  const s3 = await must('GET', 'invoices/ledger?q=spare');
  ok(s3.list.length === 1 && s3.list[0].id === inv3.id, 'Project name finds the invoice');
  const s4 = await must('GET', 'invoices/ledger?q=no-such');
  ok(!s4.list.length && s4.sums.invoiced === 345, `no match; sums remain those of the year (${s4.sums.invoiced})`);
  const all = await must('GET', 'invoices/ledger?status=open');
  ok(all.counts.alle === 2 && all.counts.open === 2 && all.list.length === 2, `Counts per state for the filter buttons (${JSON.stringify(all.counts)})`);
  const csv = await (await fetch(`${server.B}invoices/ledger.csv?q=${encodeURIComponent(inv1.no)}`, { headers: { cookie: '' } })).status;
  ok(csv === 401 || csv === 403, `CSV blocked without login (${csv})`);

  // ---- New invoice: search customer/order ----
  const a1 = await must('GET', 'invoices/selection?q=nord');
  ok(a1.customers.length === 1 && a1.customers[0].id === customerA.id, 'Customer search finds the customer');
  const a2 = await must('GET', `invoices/selection?customer=${customerA.id}`);
  const names = a2.projects.map((p) => p.name);
  ok(names.length === 2 && names[0] === 'Buchstützen' && a2.projects[1].invoice_no === inv1.no, `Orders of the customer, without invoice first (${names.join(', ')})`);
  const a3 = await must('GET', 'invoices/selection?q=st%C3%BCtzen');
  ok(a3.projects.length === 1 && a3.projects[0].price_agreed === 119 && !a3.customers.length, 'Search the order directly');

  // ---- Document window: related documents and project ----
  const gs = await must('POST', `invoices/${inv1.id}/credit-note`, { amount: 7, reason: 'Nachlass' });
  const d1 = await must('GET', `invoices/${inv1.id}`);
  ok(d1.project_id === p1.id && d1.related.length === 1 && d1.related[0].id === gs.id && d1.related[0].type === 'credit_note', 'Invoice shows credit note and project');
  const dg = await must('GET', `invoices/${gs.id}`);
  ok(dg.related.length === 1 && dg.related[0].id === inv1.id, 'Credit note shows its invoice');

  // ---- Reminders: name of the last level, list with filters ----
  const db = new DatabaseSync(path.join(server.data, 'layerholm.db'));
  db.prepare("UPDATE invoices SET due_date = date('now', '-20 days') WHERE id IN (?, ?)").run(inv1.id, inv3.id);
  db.close();
  await must('POST', `invoices/${inv1.id}/reminder`, {});
  await must('POST', `invoices/${inv3.id}/reminder`, {});
  await must('POST', `invoices/${inv3.id}/reminder`, { level: 2, fee: 5 });
  const ml = await must('GET', 'invoices/reminder-list');
  const it1 = ml.items.find((x) => x.id === inv1.id);
  ok(it1 && it1.last && it1.last.title === 'Zahlungserinnerung', `last level with name (hint "since … (${it1 && it1.last && it1.last.title})")`);
  const m0 = await must('GET', 'invoices/reminders');
  ok(m0.length === 3 && m0.every((m) => m.status === 'open'), `all reminders, state open (${m0.length})`);
  const m1 = await must('GET', 'invoices/reminders?level=2');
  ok(m1.length === 1 && m1[0].title === '1. Mahnung' && m1[0].no === inv3.no, 'Filter level');
  const m2 = await must('GET', `invoices/reminders?q=${encodeURIComponent('bücherei')}`);
  ok(m2.length === 1 && m2[0].invoice_id === inv1.id, 'Search by customer');
  const m3 = await must('GET', `invoices/reminders?q=${encodeURIComponent(inv3.no.slice(-3))}&year=${new Date().getFullYear()}`);
  ok(m3.length === 2, 'Search by partial number in the current year');
  const m4 = await must('GET', 'invoices/reminders?year=2001');
  ok(m4.length === 0, 'Filter year');
  await must('POST', `invoices/${inv1.id}/payment`, { amount: 100 });
  const m5 = await must('GET', 'invoices/reminders?status=paid');
  const m6 = await must('GET', 'invoices/reminders?status=open');
  ok(m5.length === 1 && m5[0].invoice_id === inv1.id && m6.length === 2, `Filter state paid/open (${m5.length}/${m6.length})`);

  // ---- Features off: customers not searchable, dunning list blocked ----
  await must('PUT', 'settings', { ui: { ...ui, features: { ...ui.features, customers: false, dunning: false } } });
  const a4 = await must('GET', 'invoices/selection?q=nord');
  ok(!a4.customers.length && !a4.projects.length, 'without the customers feature: no customers in the selection, no search by customer name');
  const a5 = await must('GET', 'invoices/selection?q=regal');
  ok(a5.projects.length === 1 && a5.projects[0].customer == null, 'without the customers feature: order without customer name');
  const off = await call('GET', 'invoices/reminders');
  ok(off.status === 404, `Dunning off → dunning list blocked (${off.status})`);
} catch (e) {
  ok(false, e.stack);
}
const errs = server.log().split('\n').filter((x) => /TypeError|ReferenceError|SyntaxError/.test(x));
ok(!errs.length, `no program errors in the log${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
server.stop();
