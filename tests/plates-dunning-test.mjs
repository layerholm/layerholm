// Test: build plates per printer and dunning
import fs from 'node:fs'; import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, fontsMissing, pdfBody } from './helpers.mjs';
const s = await startServer();
const { B, data } = s;
const call = client(s.H, { short: true });
try {
  await call('POST', 'auth/setup', { name: 'admin', password: 'test-password-123' });
  // ---- Build plates per printer ----
  const one = await call('POST', 'plates', { name: 'Platte A', size: '257 × 257 mm' });
  ok(one.s === 201 && one.j.size === '257 × 257 mm', 'one printer: plate without assignment works, size saved');
  const p2 = await call('POST', 'printers', { name: 'Zweiter Drucker', active: true });
  const two = await call('POST', 'plates', { name: 'Platte B' });
  ok(two.s === 400, `two printers: plate without printer rejected (${two.s})`);
  const three = await call('POST', 'plates', { name: 'Platte B', printer_id: p2.j.id, size: '180 × 180 mm' });
  ok(three.s === 201 && three.j.printer_id === p2.j.id, 'two printers: plate created with printer');
  // ---- Dunning ----
  const st = await call('GET', 'settings');
  const ui = st.j.ui || {}; ui.features = { ...(ui.features || {}), invoicing: true, customers: true, board: true, dunning: true };
  await call('PUT', 'settings', { ui, biz_name: 'Test-Werkstatt', biz_street: 'Weg 1', biz_zip: '12345', biz_city: 'Ort', biz_taxno: '11/111/11111', biz_small: '1', biz_email: 'test@example.org' });
  const cust = await call('POST', 'customers', { name: 'Kunde A', street: 'Str. 2', zip: '12345', city: 'Ort', email: 'kunde@example.org' });
  const pj = await call('POST', 'projects', { name: 'Auftrag A' });
  await call('PUT', `projects/${pj.j.id}`, { name: 'Auftrag A', customer_id: cust.j.id, price_agreed: 120 });
  const inv = await call('POST', `invoices/project/${pj.j.id}`, { service_date: '2026-10-01' });
  ok(inv.s === 201 || inv.s === 200, `Invoice issued (${inv.s} ${inv.j.error || ''})`);
  // Move the due date into the past (otherwise there would be nothing to dun)
  const db = new DatabaseSync(path.join(data, 'layerholm.db'));
  db.prepare("UPDATE invoices SET due_date = date('now', '-20 days') WHERE id = ?").run(inv.j.id);
  db.close();
  let ml = await call('GET', 'invoices/reminder-list');
  let it = ml.j.items && ml.j.items.find((x) => x.id === inv.j.id);
  ok(it && it.next_level === 1 && it.next_due === true, `in the dunning list, payment reminder due (${JSON.stringify(it || ml.j).slice(0, 120)})`);
  const d1 = await call('POST', `invoices/${inv.j.id}/reminder`, {});
  ok(d1.s === 201 && d1.j.level === 1 && d1.j.fee === 0 && d1.j.open_amount === 120, 'Payment reminder created (without fee)');
  if (!(await fontsMissing('reminder letter PDF'))) {
    const pdf = await call('GET', `invoices/reminder/${d1.j.id}/pdf`);
    const body = pdfBody(pdf);
    ok(pdf.s === 200 && /pdf/.test(pdf.ct) && body.slice(0, 5).toString() === '%PDF-', `PDF (${pdf.s}, ${body.length} bytes)`);
    ok(body.toString('latin1').includes('/Type /Page'), 'PDF has pages');
    fs.writeFileSync(path.join(data, 'reminder-sample.pdf'), body); // into the temp data folder, never into the repository
  }
  ml = await call('GET', 'invoices/reminder-list');
  it = ml.j.items.find((x) => x.id === inv.j.id);
  ok(it.next_level === 2 && it.next_due === false, 'afterwards: first dunning notice is only due later');
  ok(it.last && it.last.title === 'Zahlungserinnerung', `last level with name for the hint (${it.last && it.last.title})`);
  ok(it.next_waited === 0 && it.next_wait_days > 0, `Hint numbers: waited ${it.next_waited} of ${it.next_wait_days} days`);
  // dunning earlier stays allowed (only a hint in the UI) – the next line creates the first dunning notice immediately
  const d2 = await call('POST', `invoices/${inv.j.id}/reminder`, { level: 2, fee: '5,00' });
  ok(d2.j.level === 2 && d2.j.fee === 5, 'First dunning notice with fee');
  const hist = await call('GET', `invoices/reminders/${inv.j.id}`);
  ok(hist.j.length === 2 && hist.j[1].title === '1. Mahnung', 'History of the dunning notices');
  const dup = await call('POST', `invoices/${inv.j.id}/reminder`, { level: 2 });
  const back = await call('POST', `invoices/${inv.j.id}/reminder`, { level: 1 });
  const odd = await call('POST', `invoices/${inv.j.id}/reminder`, { level: '2.5' });
  ok(dup.s === 409 && back.s === 409 && odd.s === 409, `only the next level allowed (${dup.s}/${back.s}/${odd.s})`);
  // F9c-10: double click without a level right after a dunning notice → 409 instead of the next level straight away
  const duplicate = await call('POST', `invoices/${inv.j.id}/reminder`, {});
  ok(duplicate.s === 409 && /gerade eben/.test(duplicate.j.error || ''), `F9c-10: dunning notice without a level blocked right afterwards (${duplicate.s})`);
  const time = new DatabaseSync(path.join(data, 'layerholm.db'));
  time.prepare("UPDATE dunnings SET created_at = datetime('now', '-1 minute') WHERE invoice_id = ?").run(inv.j.id);
  time.close();
  const tooMuch = await call('POST', `invoices/${inv.j.id}/reminder`, { fee: 10 });
  ok(tooMuch.s === 400 && /höchstens 0 €/.test(tooMuch.j.error || ''), `Private customer: more than 5 € in total rejected (${tooMuch.s} ${tooMuch.j.error || ''})`);
  const d3 = await call('POST', `invoices/${inv.j.id}/reminder`, {});
  ok(d3.s === 201 && d3.j.level === 3 && d3.j.fee === 0, `Second dunning notice without a level = next level, cap reached → 0 € (${d3.j.fee})`);
  if (!(await fontsMissing('reminder letter PDF'))) {
    const pdf3 = await fetch(`${B}invoices/reminder/${d3.j.id}/pdf`, { headers: { cookie: call.jar.a } });
    ok(pdf3.status === 200, 'PDF of the second dunning notice (with earlier fees)');
  }
  const done = await call('POST', `invoices/${inv.j.id}/reminder`, {});
  ok(done.s === 400, 'no further dunning notice after the last level');
  await call('POST', `invoices/${inv.j.id}/payment`, { amount: 120 });
  const paid = await call('POST', `invoices/${inv.j.id}/reminder`, {});
  ok(paid.s === 400, 'paid → no further dunning notice');
  // above the legal limits or a fee on the first level: refused with the limit (before, silently capped)
  const high = await call('PUT', 'settings', { dun_fees: [1, 2.5, 7.5] }), flat = await call('PUT', 'settings', { dun_flat_fee: 55 });
  ok(high.s === 400 && String(high.j.error).includes('0 bis 5 €'), `Fee above 5 € refused (${high.s} ${high.j.error})`);
  ok(flat.s === 400 && String(flat.j.error).includes('0 bis 40 €'), `Flat fee above 40 € refused (${flat.s} ${flat.j.error})`);
  const cfg = await call('PUT', 'settings', { dun_days: [3, 10, 10], dun_fees: [0, 2.5, 5], dun_pay_days: 7, dun_flat_fee: 40 });
  ok(cfg.s === 200 && JSON.stringify(cfg.j.dun_fees) === '[0,2.5,5]', `Dunning levels configurable (${JSON.stringify(cfg.j.dun_fees)})`);
  await call('PUT', 'settings', { dun_flat_fee: 30 });
  // ---- Company: flat fee once per invoice ----
  const company = await call('POST', 'customers', { name: 'Muster GmbH', street: 'Str. 3', zip: '12345', city: 'Ort', vat_id: 'DE123456789' });
  const pj2 = await call('POST', 'projects', { name: 'Auftrag B' });
  await call('PUT', `projects/${pj2.j.id}`, { name: 'Auftrag B', customer_id: company.j.id, price_agreed: 200 });
  const inv2 = await call('POST', `invoices/project/${pj2.j.id}`, { service_date: '2026-10-01' });
  const db2 = new DatabaseSync(path.join(data, 'layerholm.db'));
  db2.prepare("UPDATE invoices SET due_date = date('now', '-30 days') WHERE id = ?").run(inv2.j.id);
  db2.close();
  ml = await call('GET', 'invoices/reminder-list');
  it = ml.j.items.find((x) => x.id === inv2.j.id);
  ok(company.j.customer_type === 'private' && it && it.customer_kind === 'private' && it.fee_rules[1].max === 5,
    `Customer type not guessed: a VAT ID alone stays private (${it && it.customer_kind})`);
  const wrong = await call('PUT', `customers/${company.j.id}`, { customer_type: 'konzern' });
  ok(wrong.s === 400, `unknown customer type rejected (${wrong.s})`);
  await call('PUT', `customers/${company.j.id}`, { customer_type: 'company' });
  ml = await call('GET', 'invoices/reminder-list');
  it = ml.j.items.find((x) => x.id === inv2.j.id);
  ok(it && it.customer_kind === 'company' && it.fee_rules[0].max === 0 && it.fee_rules[1].suggestion === 30, `Company (customer type on the customer), flat fee suggested (${JSON.stringify(it && it.fee_rules)})`);
  const f1 = await call('POST', `invoices/${inv2.j.id}/reminder`, { fee: 5 });
  ok(f1.s === 400, `Company: first level free of fees (${f1.s})`);
  await call('POST', `invoices/${inv2.j.id}/reminder`, {});
  // level given: right after the first one; without a level it would be the double-click block (F9c-10)
  const f2 = await call('POST', `invoices/${inv2.j.id}/reminder`, { level: 2 });
  ok(f2.s === 201 && f2.j.fee === 30, `Company: flat fee at the first dunning notice (${f2.j.fee})`);
  const f3 = await call('POST', `invoices/${inv2.j.id}/reminder`, { level: 3, fee: 1 });
  ok(f3.s === 400, `Company: no further fee afterwards (${f3.s})`);
  ui.features.dunning = false; await call('PUT', 'settings', { ui });
  const off = await call('GET', 'invoices/reminder-list');
  ok(off.s === 404, 'feature off → blocked');
} catch (err) { console.log('FEHLER', err.stack); process.exitCode = 1; }
const errs = s.log().split('\n').filter((x) => /TypeError|ReferenceError|SyntaxError/.test(x));
ok(!errs.length, `no program errors in the log${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
await s.stop();
