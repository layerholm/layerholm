// Invoices: mandatory details, places, net/tax, XRechnung, cancellation, credit note, payments, status, ledger, yearly list, small business
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';
const s = await startServer();
const { B } = s;
const call = client(s.H, { strictMode: true });
const err = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
const dump = (n, t) => { if (process.env.DUMP_XML) fs.writeFileSync(path.join(process.env.DUMP_XML, `${n}.xml`), t); };
try {
  await call('POST', 'auth/setup', { name: 'test', password: crypto.randomBytes(9).toString('hex') });
  const st = await call('GET', 'settings');
  await call('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), invoicing: true, customers: true, board: true, yearly_list: true } }, quote_vat_pct: 19 });
  const c = await call('POST', 'customers', { name: 'Muster GmbH', street: 'Industriestr. 10', zip: '54321', city: 'Beispielstadt', email: 'einkauf@example.com' });
  const p = await call('POST', 'projects', { name: 'Halter' });
  await call('PUT', `projects/${p.id}`, { name: 'Halter', customer_id: c.id, price_agreed: 595, quote_qty: 5 });
  const e1 = await err(() => call('POST', `invoices/project/${p.id}`, { service_date: '2026-11-20' }));
  ok(/Anschrift/.test(e1) && /Steuernummer/.test(e1), `missing mandatory details reported: ${e1.slice(0, 140)}`);
  const bad = await err(() => call('PUT', 'settings', { biz_iban: 'DE00 1234' }));
  ok(/IBAN/.test(bad), 'wrong IBAN rejected');
  await call('PUT', 'settings', { biz_name: 'Muster 3D', biz_owner: 'Max Muster', biz_street: 'Werkstattweg 1', biz_zip: '12345', biz_city: 'Musterstadt', biz_taxno: '12/345/67890',
    biz_email: 'rechnung@example.org', biz_phone: '01234 5678', biz_iban: 'DE89 3704 0044 0532 0130 00', biz_bic: 'COBADEFFXXX', biz_pay_days: 14 });
  const pr = await call('GET', 'invoices/check');
  ok(!pr.invoice.length && !pr.xml.length, `invoice details complete: ${JSON.stringify(pr)}`);
  const inv = await call('POST', `invoices/project/${p.id}`, { service_date: '2026-11-20' });
  ok(inv.no && inv.net === 500 && inv.tax === 95 && inv.total === 595 && inv.lines[0].qty === 5 && inv.lines[0].piece === 100 && inv.from.iban === 'DE89370400440532013000', `Invoice ${inv.no}: net ${inv.net}, VAT ${inv.tax}, gross ${inv.total}, 5 × ${inv.lines[0].piece}`);
  ok(inv.service_date === '2026-11-20' && /^\d{4}-\d{2}-\d{2}$/.test(inv.due_date), 'Service date and due date');
  ok(/409/.test(await err(() => call('POST', `invoices/project/${p.id}`, {}))), 'second invoice for the project rejected');
  // XRechnung
  const xr = await fetch(`${B}invoices/${inv.id}/xml`, { headers: { cookie: call.jar.a } });
  const xml = await xr.text();
  ok(xr.ok && /<ubl:Invoice /.test(xml) && /xrechnung_3\.0/.test(xml) && /<cbc:InvoiceTypeCode>380</.test(xml) && /<cbc:EndpointID schemeID="EM">einkauf@example.com</.test(xml)
    && /<cbc:PaymentMeansCode>58</.test(xml) && /<cbc:TaxableAmount currencyID="EUR">500.00</.test(xml) && /<cbc:PayableAmount currencyID="EUR">595.00</.test(xml) && /<cbc:BuyerReference>K0001</.test(xml), 'XRechnung (Invoice 380) with mandatory fields');
  // Payments
  ok(/Offen sind nur/.test(await err(() => call('POST', `invoices/${inv.id}/payment`, { amount: 700 }))), 'overpayment rejected');
  await call('POST', `invoices/${inv.id}/payment`, { amount: '300,00', date: '2026-11-21', method: 'Überweisung' });
  let g = await call('GET', `invoices/${inv.id}`);
  ok(g.state.status === 'partly_paid' && g.state.open === 295, `partially paid, open ${g.state.open}`);
  // credit note of 95 → open 200
  const gs = await call('POST', `invoices/${inv.id}/credit-note`, { amount: 95.2, reason: 'Preisnachlass wegen Kratzern' });
  ok(gs.type === 'credit_note' && gs.ref.no === inv.no && gs.total === 95.2, `Credit note ${gs.no} for ${gs.ref.no}`);
  const gx = await (await fetch(`${B}invoices/${gs.id}/xml`, { headers: { cookie: call.jar.a } })).text();
  ok(/<ubl:CreditNote /.test(gx) && /<cbc:CreditNoteTypeCode>381</.test(gx) && /<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>/.test(gx) && /CreditedQuantity/.test(gx), 'Credit note as XRechnung (CreditNote 381 with reference)');
  g = await call('GET', `invoices/${inv.id}`);
  ok(Math.abs(g.state.open - 199.8) < 0.001, `open after credit note ${g.state.open}`);
  // Payment dates fixed in 2026 (without a date the server would take "today" - the 2026 yearly list below would then depend on the year of the test run)
  await call('POST', `invoices/${inv.id}/payment`, { amount: 199.8, date: '2026-11-21' });
  g = await call('GET', `invoices/${inv.id}`);
  const proj = (await call('GET', 'projects')).find((x) => x.id === p.id);
  ok(g.state.status === 'paid' && proj.paid === 1, 'fully paid → project marked as paid');
  ok(/409/.test(await err(() => call('PUT', `projects/${p.id}`, { name: 'Halter', price_agreed: 600 }))), 'price locked');
  // Cancellation: remainder (595 − 95.20) cancelled, customer paid 499.80 → refund open
  ok(/Grund/.test(await err(() => call('POST', `invoices/${inv.id}/cancel`, {}))), 'cancellation without reason rejected');
  const sto = await call('POST', `invoices/${inv.id}/cancel`, { reason: 'Auftrag zurückgegeben' });
  ok(sto.type === 'cancellation' && sto.total === 499.8 && sto.ref.no === inv.no, `Cancellation ${sto.no} of ${sto.total}`);
  g = await call('GET', `invoices/${inv.id}`);
  ok(g.state.status === 'refund_due' && Math.abs(g.state.refund_due - 499.8) < 0.001, `refund open ${g.state.refund_due}`);
  await call('POST', `invoices/${sto.id}/payment`, { amount: 499.8, date: '2026-11-21', method: 'Überweisung', note: 'zurücküberwiesen' });
  g = await call('GET', `invoices/${inv.id}`);
  ok(g.state.status === 'cancelled', 'after repayment: cancelled');
  const proj2 = (await call('GET', 'projects')).find((x) => x.id === p.id);
  ok(!proj2.invoice_no, 'project free again after cancellation');
  await call('PUT', `projects/${p.id}`, { name: 'Halter', price_agreed: 476 });
  const inv2 = await call('POST', `invoices/project/${p.id}`, { service_date: '2026-11-22' });
  const n1 = Number(inv.no.split('-')[1]), n2 = Number(inv2.no.split('-')[1]);
  ok(n2 === n1 + 3, `new invoice ${inv2.no} (consecutive after ${inv.no}, credit note, cancellation)`);
  // Ledger
  const bk = await call('GET', 'invoices/ledger');
  ok(bk.list.length === 4 && bk.sums.open === 476, `Outgoing invoice ledger: ${bk.list.length} documents, open ${bk.sums.open}`);
  const bo = await call('GET', 'invoices/ledger?status=open');
  ok(bo.list.length === 1 && bo.list[0].no === inv2.no, 'filter open');
  const csv = await (await fetch(`${B}invoices/ledger.csv`, { headers: { cookie: call.jar.a } })).text();
  ok(csv.includes(inv.no) && csv.includes('Gutschrift') && csv.includes('Stornorechnung'), 'ledger as CSV');
  // Yearly list by payment receipt
  const jl = await (await fetch(`${B}sales/year.csv?year=2026`, { headers: { cookie: call.jar.a } })).text();
  ok(jl.includes('Zahlung') && jl.includes('Erstattung') && /Summe Einnahmen;0\b|Summe Einnahmen;0;/.test(jl.replace(/"/g, '')), `Yearly list: payments and refund cancel each other out`);
  // Customer list
  const kl = await call('GET', 'sales/customers');
  ok(kl[0].open === 476 && kl[0].invoices.length === 4, `Customer: open ${kl[0].open}, ${kl[0].invoices.length} documents`);
  // Small business + small amount without customer address
  await call('PUT', 'settings', { biz_small: '1' });
  const p2 = await call('POST', 'projects', { name: 'Schlüsselanhänger' });
  await call('PUT', `projects/${p2.id}`, { name: 'Schlüsselanhänger', price_agreed: 12, quote_for: 'Barverkauf Markt' });
  const k = await call('POST', `invoices/project/${p2.id}`, {});
  ok(k.small && k.tax === 0 && k.net === 12 && k.small_amount, 'Small-business small-amount invoice without customer address');
  const kx = await fetch(`${B}invoices/${k.id}/xml`, { headers: { cookie: call.jar.a } });
  ok(kx.status === 400 && /Anschrift des Kunden/.test(await kx.text()), 'XRechnung without customer address rejected (B2C needs none)');
  ok(/409/.test(await err(() => call('DELETE', `customers/${c.id}`))) && /409/.test(await err(() => call('DELETE', `projects/${p.id}`))), 'customer/project with documents cannot be deleted');
  // --- Corrections from the review ---
  await call('PUT', 'settings', { biz_small: '' });
  const p3 = await call('POST', 'projects', { name: 'Neun99' });
  await call('PUT', `projects/${p3.id}`, { name: 'Neun99', customer_id: c.id, price_agreed: 9.99 });
  const r3 = await call('POST', `invoices/project/${p3.id}`, {});
  ok(r3.total === 9.99 && Math.abs(r3.net + r3.tax - 9.99) < 0.001, `Rounding: 9.99 € stays 9.99 € (net ${r3.net}, VAT ${r3.tax})`);
  const x3 = await (await fetch(`${B}invoices/${r3.id}/xml`, { headers: { cookie: call.jar.a } })).text();
  ok(/<cac:AccountingSupplierParty><cac:Party>\s*<cbc:EndpointID[^>]*>[^<]*<\/cbc:EndpointID>\s*<cac:PartyIdentification><cbc:ID>12\/345\/67890<\/cbc:ID>/.test(x3), 'BR-CO-26: supplier identifier (tax number) directly after EndpointID');
  const refused = await err(() => call('POST', `invoices/${r3.id}/credit-note`, { amount: 9.99, reason: 'everything' }));
  ok(/409|400/.test(refused), 'credit note for the full amount → please cancel instead');
  const g3 = await call('POST', `invoices/${r3.id}/credit-note`, { amount: 0.01, reason: 'Cent' });
  const gx3 = await (await fetch(`${B}invoices/${g3.id}/xml`, { headers: { cookie: call.jar.a } })).text();
  ok(/<cbc:PaymentMeansCode>1</.test(gx3) && !/PaymentMeansCode>30</.test(gx3), 'BR-DE-23-a: credit note with payment type 1 (without customer account)');
  const s3 = await call('POST', `invoices/${r3.id}/cancel`, { reason: 'Test' });
  const st3 = await call('GET', `invoices/${r3.id}`);
  dump('1-rechnung', xml); dump('2-gutschrift', gx); dump('4-rechnung-klein', x3); dump('5-gutschrift-cent', gx3);
  dump('3-storno', await (await fetch(`${B}invoices/${sto.id}/xml`, { headers: { cookie: call.jar.a } })).text());
  dump('6-storno-nach-gutschrift', await (await fetch(`${B}invoices/${s3.id}/xml`, { headers: { cookie: call.jar.a } })).text());
  if (process.env.DUMP_XML) { // small business with customer address (§ 19 UStG)
    await call('PUT', 'settings', { biz_small: '1' });
    const p4 = await call('POST', 'projects', { name: 'Vereinsschilder' });
    await call('PUT', `projects/${p4.id}`, { name: 'Vereinsschilder', customer_id: c.id, price_agreed: 320, quote_qty: 8 });
    const r4 = await call('POST', `invoices/project/${p4.id}`, { service_date: '2026-11-23' });
    dump('7-rechnung-kleinunternehmer', await (await fetch(`${B}invoices/${r4.id}/xml`, { headers: { cookie: call.jar.a } })).text());
    await call('PUT', 'settings', { biz_small: '' });
  }
  // --- tax-free deliveries abroad ---
  const cAT = await call('POST', 'customers', { name: 'Wiener Teile GmbH', street: 'Ringstraße 5', zip: '1010', city: 'Wien', country: 'AT', email: 'office@example.at', vat_id: 'ATU12345678' });
  const cCH = await call('POST', 'customers', { name: 'Zürcher Modellbau AG', street: 'Bahnhofstrasse 1', zip: '8001', city: 'Zürich', country: 'CH', email: 'info@example.ch' });
  const pAT = await call('POST', 'projects', { name: 'Gehäuse AT' });
  await call('PUT', `projects/${pAT.id}`, { name: 'Gehäuse AT', customer_id: cAT.id, price_agreed: 200, quote_qty: 4 });
  const eNoVat = await err(() => call('POST', `invoices/project/${pAT.id}`, {}));
  ok(/eigene USt-IdNr/.test(eNoVat), `rejected without own VAT ID: ${eNoVat.slice(0, 90)}`);
  await call('PUT', 'settings', { biz_vatid: 'DE123456789' });
  const tAT = await call('GET', `invoices/tax-mode/${pAT.id}`);
  ok(tAT.suggested === 'K' && tAT.modes.find((x) => x.k === 'G').error, `Suggestion for AT company: ${tAT.suggested}`);
  const rAT = await call('POST', `invoices/project/${pAT.id}`, { service_date: '2026-11-23' });
  ok(rAT.tax_mode === 'K' && rAT.tax === 0 && rAT.net === 200 && rAT.total === 200 && !rAT.small_amount, `intra-community: net ${rAT.net}, VAT ${rAT.tax}`);
  const xAT = await (await fetch(`${B}invoices/${rAT.id}/xml`, { headers: { cookie: call.jar.a } })).text();
  ok(/<cbc:ID>K<\/cbc:ID><cbc:Percent>0<\/cbc:Percent><cbc:TaxExemptionReasonCode>VATEX-EU-IC/.test(xAT) && /<cac:DeliveryLocation>.*<cbc:IdentificationCode>AT</.test(xAT) && /ATU12345678/.test(xAT), 'XRechnung category K with delivery country and VAT ID');
  const gAT = await call('POST', `invoices/${rAT.id}/credit-note`, { amount: 20, reason: 'Nachlass' });
  ok(gAT.tax_mode === 'K' && gAT.tax === 0 && gAT.net === 20, 'credit note inherits the tax mode');
  const pCH = await call('POST', 'projects', { name: 'Modell CH' });
  await call('PUT', `projects/${pCH.id}`, { name: 'Modell CH', customer_id: cCH.id, price_agreed: 80 });
  const rCH = await call('POST', `invoices/project/${pCH.id}`, {});
  ok(rCH.tax_mode === 'G' && rCH.tax === 0 && rCH.total === 80, 'export to Switzerland tax-free');
  const rCHs = await err(() => call('POST', `invoices/project/${pAT.id}`, { tax_mode: 'G' }));
  ok(/409|Drittland|außerhalb/.test(rCHs), 'export for EU customer rejected');
  const pDE = await call('POST', 'projects', { name: 'Inland' });
  await call('PUT', `projects/${pDE.id}`, { name: 'Inland', customer_id: c.id, price_agreed: 119 });
  ok(/innergemeinschaftliche/.test(await err(() => call('POST', `invoices/project/${pDE.id}`, { tax_mode: 'K' }))), 'K for German customer rejected');
  ok(rCH.tax_mode === 'G', 'export (G) possible on a paper document even without checking the own VAT ID');
  // Reviewer findings: countries, cancellation after credit notes, paid, reversal, ledger
  ok(/nicht erkannt/.test(await err(() => call('POST', 'customers', { name: 'X', country: 'Atlantis' }))), 'unknown country rejected instead of DE');
  // the sender's country follows the same rule: a written-out name gives its code, never its first two letters
  /** Save the sender's country and read it back. @param {string} biz_country @returns {Promise<string>} */
  const senderCountry = async (biz_country) => { await call('PUT', 'settings', { biz_country }); return (await call('GET', 'settings')).biz_country; };
  const typed = [];
  for (const name of ['Österreich', 'Schweiz', 'Germany', 'ch', '']) typed.push(await senderCountry(name));
  ok(typed.join() === 'AT,CH,DE,CH,DE', `sender country typed as a name: ${typed.join()}`);
  ok(/nicht erkannt/.test(await err(() => senderCountry('Atlantis'))), 'unknown sender country rejected');
  const cGR = await call('POST', 'customers', { name: 'Athen AE', street: 'Odos 1', zip: '10552', city: 'Athen', country: 'Griechenland', email: 'a@example.gr', vat_id: 'EL 123456789' });
  ok(cGR.country === 'GR' && cGR.vat_id === 'EL123456789', `Greece → GR, VAT ID EL: ${cGR.country}`);
  const cEL = await call('POST', 'customers', { name: 'Kreta AE', country: 'EL', vat_id: 'EL987654321', street: 'x 1', zip: '71201', city: 'Heraklion', email: 'k@example.gr' });
  ok(cEL.country === 'GR', 'abbreviation EL → GR');
  const cCHuid = await call('POST', 'customers', { name: 'Bern AG', country: 'CH', vat_id: 'CHE-123.456.789 MWST' });
  ok(cCHuid.vat_id === 'CHE123456789', `Swiss UID accepted: ${cCHuid.vat_id}`);
  const cNoLand = await call('POST', 'customers', { name: 'Linz GmbH', street: 'Hauptplatz 1', zip: '4020', city: 'Linz', email: 'l@example.at', vat_id: 'ATU99999999' });
  const pNL = await call('POST', 'projects', { name: 'Ohne Land' });
  await call('PUT', `projects/${pNL.id}`, { name: 'Ohne Land', customer_id: cNoLand.id, price_agreed: 50 });
  const tNL = await call('GET', `invoices/tax-mode/${pNL.id}`);
  ok(tNL.country === 'AT' && tNL.suggested === 'K', `without country: AT detected from VAT ID → ${tNL.suggested}`);
  const cXI = await call('POST', 'customers', { name: 'Belfast Ltd', country: 'XI', vat_id: 'XI123456789', street: 'High St 1', zip: 'BT1 1AA', city: 'Belfast', email: 'b@example.co.uk' });
  const pXI = await call('POST', 'projects', { name: 'Nordirland' });
  await call('PUT', `projects/${pXI.id}`, { name: 'Nordirland', customer_id: cXI.id, price_agreed: 40 });
  ok((await call('GET', `invoices/tax-mode/${pXI.id}`)).suggested === 'K', 'Northern Ireland (XI) intra-community');
  // Cancellation after two credit notes: tax matches the net amount (BR-S-09)
  const pR = await call('POST', 'projects', { name: 'Rundung' });
  await call('PUT', `projects/${pR.id}`, { name: 'Rundung', customer_id: c.id, price_agreed: 100.68 });
  const rR = await call('POST', `invoices/project/${pR.id}`, {});
  await call('POST', `invoices/${rR.id}/credit-note`, { amount: 0.47, reason: 'a' });
  await call('POST', `invoices/${rR.id}/credit-note`, { amount: 0.47, reason: 'b' });
  const sR = await call('POST', `invoices/${rR.id}/cancel`, { reason: 'Rundung' });
  ok(Math.abs(sR.tax - Math.round(sR.net * 19) / 100) <= 0.01 && Math.abs(sR.net + sR.tax - sR.total) < 0.001, `Cancellation after credit notes: net ${sR.net}, VAT ${sR.tax}, gross ${sR.total}`);
  dump('12-storno-rundung', await (await fetch(`${B}invoices/${sR.id}/xml`, { headers: { cookie: call.jar.a } })).text());
  // paid → cancellation → new invoice: the money stays with the customer and moves over
  const pB = await call('POST', 'projects', { name: 'Bezahlt' });
  await call('PUT', `projects/${pB.id}`, { name: 'Bezahlt', customer_id: c.id, price_agreed: 30 });
  const rB = await call('POST', `invoices/project/${pB.id}`, {});
  const payB = await call('POST', `invoices/${rB.id}/payment`, { amount: 30, date: '2026-11-02' });
  ok((await call('GET', 'projects')).find((x) => x.id === pB.id).paid === 1, 'paid');
  // reversal entry gets the date of the payment
  const rev = await call('POST', `invoices/payment/${payB[0].id}`, { reason: 'irrtümlich' });
  ok(rev.find((x) => x.amount < 0).date === '2026-11-02', 'reversal entry with the date of the payment');
  await call('POST', `invoices/${rB.id}/payment`, { amount: 30 });
  await call('POST', `invoices/${rB.id}/cancel`, { reason: 'redo' });
  await call('POST', `invoices/project/${pB.id}`, {});
  ok((await call('GET', 'projects')).find((x) => x.id === pB.id).paid === 1, 'after cancellation and new invoice the kept money counts: still paid');
  // Ledger shows the name from the document, even after renaming the customer card
  await call('PUT', `customers/${c.id}`, { name: 'Umbenannt GmbH' });
  const bk2 = await call('GET', 'invoices/ledger');
  ok(bk2.list.find((x) => x.id === rB.id).customer === 'Muster GmbH', 'ledger: customer name as on the document');
  const sCH = await call('POST', `invoices/${rCH.id}/cancel`, { reason: 'Test' });
  dump('8-rechnung-eu-firma', xAT); dump('9-gutschrift-eu-firma', await (await fetch(`${B}invoices/${gAT.id}/xml`, { headers: { cookie: call.jar.a } })).text());
  dump('10-rechnung-ausfuhr', await (await fetch(`${B}invoices/${rCH.id}/xml`, { headers: { cookie: call.jar.a } })).text());
  dump('11-storno-ausfuhr', await (await fetch(`${B}invoices/${sCH.id}/xml`, { headers: { cookie: call.jar.a } })).text());
  ok(s3.total === 9.98 && Math.abs(s3.net + g3.net - r3.net) < 0.001 && Math.abs(s3.tax + g3.tax - r3.tax) < 0.001 && st3.state.status === 'cancelled', `Cancellation after credit note: net/tax cancel the original exactly, status ${st3.state.status}`);
  // Reverse a payment instead of deleting it; repayment limited per document
  const p4 = await call('POST', 'projects', { name: 'Rückbuchung' });
  await call('PUT', `projects/${p4.id}`, { name: 'Rückbuchung', customer_id: c.id, price_agreed: 100 });
  const r4 = await call('POST', `invoices/project/${p4.id}`, {});
  const pays = await call('POST', `invoices/${r4.id}/payment`, { amount: 100 });
  await call('POST', `invoices/payment/${pays[0].id}`, { reason: 'doppelt erfasst' });
  const st4 = await call('GET', `invoices/${r4.id}`);
  ok(st4.payments.length === 2 && st4.payments[1].amount === -100 && st4.state.open === 100, 'payment reversed: reversal entry, open 100 € again');
  ok(/409/.test(await err(() => call('POST', `invoices/payment/${pays[0].id}`, {}))), 'reversing twice is not possible');
  await call('POST', `invoices/${r4.id}/payment`, { amount: 100 });
  const g4 = await call('POST', `invoices/${r4.id}/credit-note`, { amount: 10, reason: 'Nachlass' });
  // Double click / Enter twice: the same credit note or payment in quick succession only once (F8-4)
  ok(/409/.test(await err(() => call('POST', `invoices/${r4.id}/credit-note`, { amount: 10, reason: 'Nachlass' }))), 'same credit note again right away → 409');
  const p5 = await call('POST', 'projects', { name: 'Doppelt' });
  await call('PUT', `projects/${p5.id}`, { name: 'Doppelt', customer_id: c.id, price_agreed: 100 });
  const r5 = await call('POST', `invoices/project/${p5.id}`, {});
  await call('POST', `invoices/${r5.id}/payment`, { amount: 30 });
  ok(/409/.test(await err(() => call('POST', `invoices/${r5.id}/payment`, { amount: 30 }))), 'same payment again right away → 409');
  ok((await call('GET', `invoices/${r5.id}`)).payments.length === 1, 'only one payment booked');
  ok(/höchstens|Zu erstatten sind 10,00/.test(await err(() => call('POST', `invoices/${g4.id}/payment`, { amount: 10.01 }))), 'repayment at most the amount of the credit note');
  // Customer: country and VAT ID are validated
  ok(/400/.test(await err(() => call('POST', 'customers', { name: 'X', vat_id: '123456789' }))), 'VAT ID without country code rejected');
  ok(/400/.test(await err(() => call('PUT', 'settings', { biz_bic: 'COBA123' }))), 'invalid BIC rejected');
  const bicSaved = await call('PUT', 'settings', { biz_bic: 'coba de ff xxx', biz_bank: 'Commerzbank' });
  ok(bicSaved.biz_bic === 'COBADEFFXXX', `BIC stored without spaces, in upper case (${bicSaved.biz_bic})`);
  const c5 = await call('POST', 'customers', { name: 'Y', country: 'Österreich' });
  ok(c5.country === 'AT', `Country "Österreich" → ${c5.country}`);
  // Permissions: workshop must not cancel
  await call('POST', 'users', { name: 'workshop', password: 'workshop-test-123', role: 'workshop' });
  const adminCookie = call.jar.a; delete call.jar.a;
  await call('POST', 'auth/login', { name: 'workshop', password: 'workshop-test-123' });
  ok(/403/.test(await err(() => call('POST', `invoices/${r4.id}/cancel`, { reason: 'x' }))) && /403/.test(await err(() => call('POST', `invoices/payment/${pays[0].id}`, {}))), 'workshop: cancellation and reversing a payment forbidden');
  call.jar.a = adminCookie;
} catch (e) { console.log('FEHLER', e.message); process.exitCode = 1; }
finally { const errs = s.log().split('\n').filter((l2) => /error|exception/i.test(l2)); if (errs.length) console.log('Log:', errs.slice(0, 8).join('\n')); await s.stop(); }
