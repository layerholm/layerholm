// Payments on invoices, credit notes and cancellations, and what follows from them for projects and the CSV export.
// One server for all parts, run in this order: the last part switches the small-business setting off.
import { ok, APP, invoiceSetup, guestCreate, setFeatures, lineRead, sharedServer } from './helpers.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { roundCent } from '../layerholm/lib/billing/money-rules.js';

const { s, admin, peer } = await sharedServer();
await admin('POST', 'auth/setup', { name: 'chef', password: 'billing-flow-password' });

// ---------- refund-prefill ----------
// The payment form of a document is prefilled with what can be booked: the server (producer of the state) and the form (reader) together.
// Before, a cancellation or credit note had an empty amount field and the button answered "Betrag angeben".
{
  const SOURCE = fs.readFileSync(path.join(APP, 'public', 'invoice.js'), 'utf8');
  /** Source of one function of the page script. @param {string} name @returns {string} */
  const pageFunction = (name) => new RegExp(`^function ${name}\\([\\s\\S]*?^}`, 'm').exec(SOURCE)[0];
  // dateAttrs: the date limits of public/basics.js
  const page = vm.createContext({ INVOICE_PAY_METHODS: ['Überweisung'], today: () => '2026-01-01', dateAttrs: () => '', roundCent,
    fmtEur: (v) => `${v} €` });
  vm.runInContext(/^const invoiceInputNum = .*$/m.exec(SOURCE)[0].replace('const ', 'var '), page);
  vm.runInContext(`${pageFunction('invoiceFeeSplitHtml')}\n${pageFunction('invoicePayFormHtml')}`, page);
  const shown = [89.5, 119, 0.1, ''].map((v) => page.invoiceInputNum(v)).join(' | ');
  ok(shown === '89,50 | 119 | 0,10 | ', `amounts with cents stand with two digits in the field (${shown})`);

  const call = peer({ strictMode: true });
  const raw = peer();
  try {
    await invoiceSetup(call);
    const customer = await call('POST', 'customers', { name: 'Anna Alt', street: 'A 1', zip: '11111', city: 'Ort' });
    /** Invoice over `price` €. */
    const invoice = async (name, price) => {
      const p = await call('POST', 'projects', { name });
      await call('PUT', `projects/${p.id}`, { name, customer_id: customer.id, price_agreed: price, stage: 'delivered' });
      return call('POST', `invoices/project/${p.id}`, {});
    };
    /** Amount the page puts into the form of this document. */
    const prefill = async (id) => {
      const d = await call('GET', `invoices/${id}`);
      return /name="pay_amount"[^>]*value="([^"]*)"/.exec(page.invoicePayFormHtml(d.state, d.type === 'invoice'))[1];
    };
    /** Book exactly the prefilled amount. */
    const book = async (id, expected, what) => {
      const amount = await prefill(id);
      ok(amount === expected, `${what}: prefilled "${amount}", expected "${expected}"`);
      const r = await raw('POST', `invoices/${id}/payment`, { amount });
      ok(r.status === 201, `${what}: the prefilled amount is accepted (${r.status} ${JSON.stringify(r.body).slice(0, 80)})`);
    };

    const open = await invoice('Ring', 100);
    await book(open.id, '100', 'invoice');

    const cancelled = await invoice('Kette', 50);
    await call('POST', `invoices/${cancelled.id}/payment`, { amount: 50 });
    const voidDoc = await call('POST', `invoices/${cancelled.id}/cancel`, { reason: 'Test' });
    await book(voidDoc.id, '50', 'cancellation');
    ok(await prefill(voidDoc.id) === '', 'cancellation: nothing left, the field is empty');

    const credited = await invoice('Clip', 80);
    await call('POST', `invoices/${credited.id}/payment`, { amount: 80 });
    const first = await call('POST', `invoices/${credited.id}/credit-note`, { amount: 20, reason: 'Nachlass' });
    const second = await call('POST', `invoices/${credited.id}/credit-note`, { amount: 10, reason: 'Nachlass' });
    await book(second.id, '10', 'second credit note (only its own amount, not all 30)');
    await book(first.id, '20', 'first credit note');
    ok((await call('GET', `invoices/${credited.id}`)).state.status === 'paid', 'all refunded');
  } catch (e) { ok(false, `Aborted: ${e.stack}`); }
}

// ---------- rest12-flow ----------
// Remaining findings of test run 12, round 3, that need a running app:
// - f12d3-6: a project of a picked-up wish closes when its invoice is paid later (before, it stayed open for good);
//   a project without a wish keeps its manual "closed" switch (counter-check in the same run).
// - f12d3-8: the stock CSV writes the remaining weight with a comma like every other number (704,5, not 704.5).
// Counter-check: without the change in lib/billing/invoice-payments.js and lib/util/import-export.js the checks marked ("alt rot", red with the old code) fail.
{
  const call = peer({ strictMode: true });
  try {
    await invoiceSetup(call);
    await setFeatures(call, { wishes: true });
    const k = await call('POST', 'customers', { name: 'Gerda Gast', street: 'A 1', zip: '11111', city: 'Ort' });
    /**
     * Project row as the app stores it.
     * @param {number} id
     * @returns {any}
     */
    function closed(id) { return lineRead(s.data, 'SELECT closed, paid, stage FROM projects WHERE id = ?', id); }

    // wish picked up while the invoice is open, paid afterwards
    const wishId = guestCreate(s.data, 'gerda', [{ title: 'Vase' }]).wishIds[0];
    const pid = (await call('POST', `wishes/${wishId}/project`)).project_id;
    await call('PUT', `projects/${pid}`, { name: 'Vase', customer_id: k.id, price_agreed: 100 });
    const inv = await call('POST', `invoices/project/${pid}`, {});
    await call('PUT', `wishes/${wishId}`, { status: 'collected' });
    ok(closed(pid).stage === 'delivered' && closed(pid).closed === 0, `abgeholt bei offener Rechnung: Projekt übergeben, noch offen (${JSON.stringify(closed(pid))})`);
    await call('POST', `invoices/${inv.id}/payment`, { amount: 40 });
    ok(closed(pid).closed === 0, 'Teilzahlung schließt das Projekt nicht');
    await call('POST', `invoices/${inv.id}/payment`, { amount: inv.total - 40 });
    ok(closed(pid).paid === 1 && closed(pid).closed === 1, `bezahlt nach dem Abholen: Projekt geschlossen (alt rot) ${JSON.stringify(closed(pid))}`);

    // project without a wish: paid, delivered, but the manual switch stays as it is
    const p2 = await call('POST', 'projects', { name: 'Kette' });
    await call('PUT', `projects/${p2.id}`, { name: 'Kette', customer_id: k.id, price_agreed: 50, stage: 'delivered' });
    const inv2 = await call('POST', `invoices/project/${p2.id}`, {});
    await call('POST', `invoices/${inv2.id}/payment`, { amount: inv2.total });
    ok(closed(p2.id).paid === 1 && closed(p2.id).closed === 0, `Projekt ohne Wunsch: closed bleibt der Handschalter (${JSON.stringify(closed(p2.id))})`);

    const spool = await call('POST', 'spools', { manufacturer: 'T', material: 'PLA', price: 7.5, remaining_g: 704, weight_g: 1000 });
    const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
    db.exec('PRAGMA busy_timeout = 5000');
    db.prepare('UPDATE spools SET remaining_g = 704.5 WHERE id = ?').run(spool.id); // a weighing leaves half grams
    db.close();
    const stock = await call.plain('GET', 'export/stock.csv');
    ok(/;704,5;1000;/.test(stock.text), `Lager-CSV: Restgewicht mit Komma (alt rot) (${stock.text.split('\n')[1]?.slice(0, 120)})`);
    ok(!/704\.5/.test(stock.text), 'kein Punkt als Dezimaltrenner');
  } catch (e) {
    ok(false, `Abbruch: ${e.stack}`);
  }
}

// ---------- credit-note-paid ----------
// Proposal F9b-02: partial payment + credit note = paid → the project is marked paid and the board shows no open amount – red today
{
  const call = peer({ strictMode: true });
  const PW = crypto.randomBytes(9).toString('hex');
  try {
    await invoiceSetup(call);
    const k = await call('POST', 'customers', { name: 'Anna Alt', street: 'A 1', zip: '11111', city: 'Ort' });
    const p = await call('POST', 'projects', { name: 'Ring' });
    await call('PUT', `projects/${p.id}`, { name: 'Ring', customer_id: k.id, price_agreed: 100, stage: 'delivered' });
    const r = await call('POST', `invoices/project/${p.id}`, {});
    await call('POST', `invoices/${r.id}/payment`, { amount: 80 });
    await call('POST', `invoices/${r.id}/credit-note`, { amount: 20, reason: 'Nachlass' });
    const state = (await call('GET', `invoices/${r.id}`)).state;
    const card = (await call('GET', 'sales/board')).projects.find((c) => c.id === p.id);
    ok(state.status === 'paid', `Invoice paid (${state.status})`);
    ok(card.paid === true && card.open === 0, `Board: paid, nothing open (${JSON.stringify({ paid: card.paid, open: card.open })})`);
    // F9c-04: paid in full, then a credit note → refund open; the customer has paid more than enough, the project stays paid
    const p2 = await call('POST', 'projects', { name: 'Kette' });
    await call('PUT', `projects/${p2.id}`, { name: 'Kette', customer_id: k.id, price_agreed: 200, stage: 'delivered' });
    const r2 = await call('POST', `invoices/project/${p2.id}`, {});
    await call('POST', `invoices/${r2.id}/payment`, { amount: r2.total });
    await call('POST', `invoices/${r2.id}/credit-note`, { amount: 20, reason: 'Nachlass' });
    const st2 = (await call('GET', `invoices/${r2.id}`)).state;
    const k2 = (await call('GET', 'sales/board')).projects.find((c) => c.id === p2.id);
    ok(st2.status === 'refund_due' && k2.paid === true, `F9c-04: refund open, project stays paid (${st2.status}, ${k2.paid})`);
    // F9c-05: a quote via the API reads amounts as everywhere ("1.234" = 1234 €, "1.234,56", tax rate "19,0"); only while nothing is agreed
    const open = await call('POST', 'projects', { name: 'Offen' });
    await call('PUT', `projects/${open.id}`, { name: 'Offen', customer_id: k.id });
    const an = await call('POST', `invoices/quote/${open.id}`, { total: '1.234', vat: '19,0' });
    const an2 = await call('POST', `invoices/quote/${open.id}`, { total: '1.234,56' });
    ok(an.total === 1234 && an.vat === 19 && an2.total === 1234.56, `F9c-05: quote ${an.total} € / ${an.vat} % and ${an2.total} €`);
    // F9c-12: 10 € (with 19 % VAT) and 3 × 3.33 € credit note – a cancellation of 0.01 € carries the cent as net, no tax on net 0
    await call('PUT', 'settings', { biz_small: '0' });
    const p3 = await call('POST', 'projects', { name: 'Clip' });
    await call('PUT', `projects/${p3.id}`, { name: 'Clip', customer_id: k.id, price_agreed: 10, stage: 'delivered' });
    const r3 = await call('POST', `invoices/project/${p3.id}`, {});
    for (let i = 0; i < 3; i++) await call('POST', `invoices/${r3.id}/credit-note`, { amount: '3,33', reason: `Teil ${i + 1}` });
    const sto = await call('POST', `invoices/${r3.id}/cancel`, { reason: 'Rest' });
    const sd = (await call('GET', `invoices/${sto.id}`)) || {};
    const b = sd.data || sd;
    ok(r3.vat === 19 && Math.abs(b.total) === 0.01 && !(b.net === 0 && b.tax !== 0),
      `F9c-12: cancellation remainder (vat ${r3.vat}; ${JSON.stringify({ net: b.net, tax: b.tax, total: b.total })})`);
  } catch (e) { ok(false, `Aborted: ${e.stack}`); }
}

// ---------- fee-correction-row ----------
// A real reminder (with fee) and a real credit note, then the annual list as downloaded: money already received turns into the fee,
// so a row without money takes the VAT of 4.80 € back (15.97 − 15.20 = 0.77).
{
  const call = peer({ strictMode: true });
  try {
    await invoiceSetup(call);
    await setFeatures(admin, { dunning: true, yearly_list: true });
    const k = await call('POST', 'customers', { name: 'Gerd Spät', street: 'A 1', zip: '11111', city: 'Ort' });
    const p = await call('POST', 'projects', { name: 'Zahnrad' });
    await call('PUT', `projects/${p.id}`, { name: 'Zahnrad', customer_id: k.id, price_agreed: 119, stage: 'delivered' });
    const r = await call('POST', `invoices/project/${p.id}`, {});
    await call('POST', `invoices/${r.id}/payment`, { amount: 100 });
    const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
    db.prepare("UPDATE invoices SET due_date = '2026-01-01' WHERE id = ?").run(r.id);
    await call('POST', `invoices/${r.id}/reminder`, {});
    db.prepare("UPDATE dunnings SET created_at = datetime('now', '-1 hour') WHERE invoice_id = ?").run(r.id);
    await call('POST', `invoices/${r.id}/reminder`, { fee: 5 });
    db.close();
    await call('POST', `invoices/${r.id}/credit-note`, { amount: '23,80', reason: 'Nachlass' });
    const csv = String((await peer({})('GET', `sales/year.csv?year=${new Date().getFullYear()}`)).body);
    const row = csv.split('\r\n').find((line) => line.includes(`Rechnung ${r.no}, Gerd`) && line.includes('Korrektur'));
    ok(!!row && row.endsWith(`;Einnahme (Korrektur);Mahngebühr;Korrektur: Zahlung deckt jetzt die Mahngebühr, Rechnung ${r.no}, Gerd Spät;0,00;-0,77`),
      `fee correction row in the annual list: ${row}`);
  } catch (e) { ok(false, `Aborted: ${e.stack}`); }
}

await s.stop();
