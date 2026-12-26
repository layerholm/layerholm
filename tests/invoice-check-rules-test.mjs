// Invoices and dunning: input limits and special cases – tax rate outside 0/1–100 %, negative project price,
// dunning before due date, messages for a cancelled invoice, dunning fees after cancellation.
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client } from './helpers.mjs';

const app = await startServer();
const call = client(app.H);
/**
 * Status and error message of a call as text (for checks on 400/409).
 * @param {{ status: number, body: any }} r
 * @returns {string}
 */
const error = (r) => `${r.status} ${typeof r.body === 'object' ? r.body.error : r.body}`;

try {
  await call('POST', 'auth/setup', { name: 'test', password: crypto.randomBytes(9).toString('hex') });
  const st = (await call('GET', 'settings')).body;
  await call('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), invoicing: true, customers: true, board: true } }, quote_vat_pct: 19 });
  await call('PUT', 'settings', { biz_name: 'Muster 3D', biz_owner: 'Max Muster', biz_street: 'Werkstattweg 1', biz_zip: '12345', biz_city: 'Musterstadt',
    biz_taxno: '12/345/67890', biz_email: 'rechnung@example.org', biz_iban: 'DE89 3704 0044 0532 0130 00', biz_pay_days: 14 });
  const customer = (await call('POST', 'customers', { name: 'Muster GmbH', street: 'Industriestr. 10', zip: '54321', city: 'Beispielstadt', email: 'a@example.com',
    customer_type: 'company' })).body;
  /**
   * Create a project with customer and price.
   * @param {Record<string, any>} fields
   * @returns {Promise<number>} project ID
   */
  const project = async (fields) => {
    const p = (await call('POST', 'projects', { name: 'Halter' })).body;
    const r = await call('PUT', `projects/${p.id}`, { name: 'Halter', customer_id: customer.id, price_agreed: 119, ...fields });
    if (r.status !== 200) throw new Error(`Projekt: ${error(r)}`);
    return p.id;
  };

  // ---- Tax rate: calculation, setting, invoice ----
  const p1 = await project({});
  for (const rate of [-19, 1000, 0.001]) {
    const r = await call('PUT', `projects/${p1}`, { name: 'Halter', quote_vat: rate });
    ok(r.status === 400 && /Steuersatz/.test(r.body.error), `Calculation with ${rate} % rejected: ${error(r)}`);
  }
  ok((await call('PUT', `projects/${p1}`, { name: 'Halter', quote_vat: 7 })).status === 200, 'Calculation with 7 % accepted');
  ok((await call('PUT', `projects/${p1}`, { name: 'Halter', quote_vat: '' })).status === 200, 'empty rate (= setting) accepted');
  const neg = await call('PUT', 'settings', { quote_vat_pct: -5 });
  ok(neg.status === 400 && /Steuersatz/.test(neg.body.error), `Setting −5 % rejected: ${error(neg)}`);
  ok((await call('PUT', 'settings', { quote_vat_pct: 0 })).status === 200 && (await call('PUT', 'settings', { quote_vat_pct: 19 })).status === 200,
    'Setting 0 % and 19 % accepted');
  // Legacy data (saved before the check) must still not result in an invoice
  const db = new DatabaseSync(`${app.data}/layerholm.db`);
  db.prepare('UPDATE projects SET quote_vat = -19 WHERE id = ?').run(p1);
  db.close();
  const re = await call('POST', `invoices/project/${p1}`, { service_date: '2026-11-20' });
  ok(re.status === 400 && /Steuersatz ungültig/.test(re.body.error), `Invoice with stored −19 % rejected: ${error(re)}`);
  const an = await call('POST', `invoices/quote/${p1}`, { vat: 250 });
  ok(an.status === 400 && /Steuersatz ungültig/.test(an.body.error), `Quote with 250 % rejected: ${error(an)}`);

  // ---- negative project price ----
  const pr = await call('PUT', `projects/${p1}`, { name: 'Halter', price_agreed: -50 });
  ok(pr.status === 400 && /negativ/.test(pr.body.error), `negative price rejected: ${error(pr)}`);

  // ---- Dunning only after the due date; dunning fees after cancellation ----
  await call('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), invoicing: true, customers: true, dunning: true } } });
  /**
   * Issue an invoice for 119 €, make it due, dun it twice (0 € + 5 € – first level free; the test customer is a company: flat fee once per invoice) and pay 19 € + 103 € (= 122 €).
   * @returns {Promise<number>} invoice ID
   */
  const dunnedInvoice = async () => {
    const inv = (await call('POST', `invoices/project/${await project({})}`, { service_date: '2026-11-20' })).body;
    const early = await call('POST', `invoices/${inv.id}/reminder`, {});
    ok(early.status === 400 && /noch nicht fällig/.test(early.body.error), `Dunning before the due date rejected: ${error(early)}`);
    const db2 = new DatabaseSync(`${app.data}/layerholm.db`);
    db2.prepare("UPDATE invoices SET due_date = '2026-01-10' WHERE id = ?").run(inv.id);
    db2.close();
    ok((await call('POST', `invoices/${inv.id}/reminder`, { fee: 2.5 })).status === 400, 'Payment reminder with fee rejected (first level free)');
    // levels given: the steps follow each other directly; without a level the double-click block (F9c-10) would apply
    ok((await call('POST', `invoices/${inv.id}/reminder`, {})).status === 201, 'overdue: payment reminder without fee');
    ok((await call('POST', `invoices/${inv.id}/reminder`, { level: 2, fee: 5 })).status === 201, 'First dunning notice with 5 € (flat fee)');
    const m3 = await call('POST', `invoices/${inv.id}/reminder`, { level: 3, fee: 2.5 });
    ok(m3.status === 400 && /schon berechnet/.test(m3.body.error), `no second flat fee per invoice: ${error(m3)}`);
    await call('POST', `invoices/${inv.id}/payment`, { amount: 19 });
    await call('POST', `invoices/${inv.id}/payment`, { amount: 103 });
    return inv.id;
  };
  const r1 = await dunnedInvoice();
  await call('POST', `invoices/${r1}/cancel`, { reason: 'Auftrag zurückgegeben' });
  const s1 = (await call('GET', `invoices/${r1}`)).body.state;
  ok(Math.abs(s1.refund_due - 122) < 0.001 && s1.fees === 0, `Cancellation: dunning fees dropped, full refund ${s1.refund_due} € (fees ${s1.fees})`);
  // the full refund (invoice 119 € + paid fees 3 €) can also be booked on the cancellation document
  const cancelId = (await call('GET', `invoices/${r1}`)).body.cancelled_by;
  const erst = await call('POST', `invoices/${cancelId}/payment`, { amount: 122 });
  ok(erst.status === 201 || erst.status === 200, `Refund of 122 € booked on the cancellation document: ${error(erst)}`);
  const s1b = (await call('GET', `invoices/${r1}`)).body.state;
  ok(s1b.status === 'cancelled' && s1b.refund_due === 0, `afterwards "${s1b.label}" instead of the refund-open label`);
  ok((await call('POST', `invoices/${cancelId}/payment`, { amount: 0.5 })).status === 400, 'more than the refund is still not possible');
  await call('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), dunning: true, yearly_list: true } } });
  const year = String((await call('GET', `sales/year.csv?year=${new Date().getFullYear()}`)).body);
  const erstLine = year.split('\r\n').find((z) => /Einnahme \(Erstattung\)/.test(z) && /;-122,00;/.test(z)) || '';
  ok(/;-122,00;-19,00$/.test(erstLine),`Yearly list: refund −122 € with exactly −19 € VAT (fee without VAT): ${erstLine}`);
  const r2 = await dunnedInvoice();
  await call('POST', `invoices/${r2}/cancel`, { reason: 'Kunde im Verzug', keep_fees: true });
  const s2 = (await call('GET', `invoices/${r2}`)).body.state;
  ok(Math.abs(s2.refund_due - 117) < 0.001, `Cancellation with dunning fees kept: refund ${s2.refund_due} €`);
  // F3-3: new invoice for the same project – the kept flat fee counts, no second flat fee for the same claim
  const db3 = new DatabaseSync(`${app.data}/layerholm.db`);
  const projectId = Number(db3.prepare('SELECT project_id FROM invoices WHERE id = ?').get(r2).project_id);
  db3.close();
  const fresh = await call('POST', `invoices/project/${projectId}`, { service_date: '2026-11-20' });
  ok(fresh.status === 201 || fresh.status === 200, `new invoice after cancellation for the same project: ${error(fresh)}`);
  const db4 = new DatabaseSync(`${app.data}/layerholm.db`);
  db4.prepare("UPDATE invoices SET due_date = '2026-01-10' WHERE id = ?").run(fresh.body.id);
  db4.close();
  ok((await call('POST', `invoices/${fresh.body.id}/reminder`, {})).status === 201, 'new invoice: payment reminder');
  const second = await call('POST', `invoices/${fresh.body.id}/reminder`, { level: 2, fee: 5 });
  ok(second.status === 400 && /schon berechnet/.test(second.body.error), `no second flat fee after cancellation with kept fees: ${error(second)}`);

  // ---- Messages for a cancelled invoice ----
  const m = await call('POST', `invoices/${r1}/reminder`, {});
  ok(m.status === 400 && /storniert/.test(m.body.error), `Dunning on a cancelled invoice: ${error(m)}`);
  const z = await call('POST', `invoices/${r1}/payment`, { amount: 1 });
  ok(z.status === 400 && /storniert/.test(z.body.error), `Payment on a cancelled invoice: ${error(z)}`);
} catch (err) {
  ok(false, `Aborted: ${err.message}`);
} finally {
  app.stop();
}
