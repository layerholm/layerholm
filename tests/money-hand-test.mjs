// Money examples worked out by hand (amounts fixed in the text, not computed here), through the real server routes. The clock of the
// server is set, so due dates, "overdue", reminders and the turn of the year are the same in every run.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ok, skip, startServer, client, tempDir, TESTS } from './helpers.mjs';

const clockFile = path.join(tempDir('lh-hand-'), 'offset');
const preload = `--import=${pathToFileURL(path.join(TESTS, 'scale-clock-preload.mjs')).href}`;
const s = await startServer({ args: [preload], env: { LAYERHOLM_TEST_CLOCK_FILE: clockFile } });
const call = client(s.H);
const account = { name: 'test', password: crypto.randomBytes(9).toString('hex') };
/** Set the clock of the server (UTC). @param {string} stamp 'YYYY-MM-DD HH:MM' */
const at = (stamp) => fs.writeFileSync(clockFile, String(Date.parse(`${stamp.replace(' ', 'T')}:00Z`) - Date.now()));

/** Status and body of one call. @param {string} m @param {string} url @param {any} [body] */
const req = (m, url, body) => call(m, url, body);
/** Body of a call that must work. @param {string} m @param {string} url @param {any} [body] */
async function api(m, url, body) {
  const r = await call(m, url, body);
  if (r.status >= 300) throw new Error(`${m} ${url} ${JSON.stringify(body)}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}
/** Amounts of a document. @param {any} d @returns {string} net/tax/total */
const amounts = (d) => `${d.net.toFixed(2)}/${d.tax.toFixed(2)}/${d.total.toFixed(2)}`;
/** Customers by kind. @type {Record<string, number>} */
const customers = {};
/** A project for a customer with a price. @param {string} kind @param {number} price @param {Record<string, any>} [extra] */
async function project(kind, price, extra = {}) {
  const p = await api('POST', 'projects', { name: `Auftrag ${kind} ${price}` });
  await api('PUT', `projects/${p.id}`, { name: `Auftrag ${kind} ${price}`, customer_id: customers[kind], price_agreed: price, ...extra });
  return p.id;
}
/** Issue the invoice of a new project. @param {string} kind @param {number} price @param {any} [body] @param {any} [extra] */
const invoice = async (kind, price, body = {}, extra = {}) => api('POST', `invoices/project/${await project(kind, price, extra)}`, body);
/** Payment on a document. @param {number} id @param {number} amount @param {string} [date] */
const pay = (id, amount, date) => api('POST', `invoices/${id}/payment`, { amount, ...(date ? { date } : {}) });
/** Status of an invoice. @param {number} id @returns {Promise<any>} */
const stateOf = async (id) => (await api('GET', `invoices/${id}`)).state;
/** Income rows of an annual list that name this document: [amount, VAT] as written. @param {number} year @param {string} no */
async function yearRows(year, no) {
  const lines = String(await api('GET', `sales/year.csv?year=${year}`)).split('\r\n').map((l) => l.split(';'));
  return lines.filter((r) => String(r[1]).startsWith('Einnahme') && new RegExp(`(Rechnung|Stornorechnung|Gutschrift) ${no}\\b`).test(r[3])).map((r) => `${r[4]} ${r[5]}`);
}

/** Company data, features and customers. */
async function setUp() {
  at('2027-03-01 12:00');
  await req('POST', 'auth/setup', account);
  const st = await api('GET', 'settings');
  const features = { ...((st.ui || {}).features || {}), invoicing: true, customers: true, board: true, yearly_list: true, dunning: true, sales_channels: true };
  await api('PUT', 'settings', { ui: { ...(st.ui || {}), features }, quote_vat_pct: 19, biz_name: 'Muster 3D', biz_owner: 'Max Muster', biz_street: 'Werkstattweg 1',
    biz_zip: '12345', biz_city: 'Musterstadt', biz_taxno: '12/345/67890', biz_vatid: 'DE999999999', biz_email: 'a@example.org', biz_phone: '01234 5678', biz_pay_days: 14,
    dun_fees: [0, 2.5, 3], dun_days: [7, 10, 10], sales_channels: [{ name: 'Marktplatz', pct: 6.5, fixed: 0.2 }] });
  const address = { street: 'Weg 2', zip: '54321', city: 'Ort' };
  for (const [kind, extra] of Object.entries({ private: {}, company: { vat_id: 'DE123456788' }, club: {}, eu: { country: 'AT', vat_id: 'ATU12345678' },
    export: { country: 'CH' } })) {
    customers[kind] = (await api('POST', 'customers',
      { name: `Kunde ${kind}`, email: `${kind}@example.com`, customer_type: kind === 'eu' || kind === 'export' ? 'company' : kind, ...address, ...extra })).id;
  }
}

/** 1: discount, packaging and channel fee inside one agreed price of 100 €.
 * net 100 / 1.19 = 84.03, tax 15.97. Packaging 4.90 (net 4.12), fee 6.5 % of 100 + 0.20 = 6.70 (net 5.63), goods 100 − 11.60 = 88.40 (net 74.28). */
async function packagingAndFee() {
  const r = await invoice('private', 100, {}, { quote_packaging: 4.9, quote_channel: 'Marktplatz' });
  ok(amounts(r) === '84.03/15.97/100.00', `hand 1: invoice with packaging and fee ${amounts(r)}`);
  ok(r.lines.map((l) => `${l.net}/${l.total}`).join(' ') === '74.28/88.4 4.12/4.9 5.63/6.7', `hand 1: lines ${r.lines.map((l) => `${l.net}/${l.total}`).join(' ')}`);
}
/** 2: 7 %: 49.99 / 1.07 = 46.72, tax 3.27. Part 20 carries 20 × 3.27 / 49.99 = 1.31, the rest 29.99 the remaining 1.96. */
async function reducedRate() {
  const r = await invoice('private', 49.99, { vat: 7 });
  ok(amounts(r) === '46.72/3.27/49.99', `hand 2: 7 % ${amounts(r)}`);
  await pay(r.id, 20, '2027-03-01');
  await pay(r.id, 29.99, '2027-03-01');
  ok((await yearRows(2027, r.no)).join(' | ') === '20,00 1,31 | 29,99 1,96', `hand 2: annual list ${(await yearRows(2027, r.no)).join(' | ')}`);
}
/** 3: small business: no tax anywhere, also with "1" as the stored tick. */
async function smallBusiness() {
  await api('PUT', 'settings', { biz_small: '1' });
  const r = await invoice('private', 300);
  ok(amounts(r) === '300.00/0.00/300.00' && r.tax_mode === 'E' && r.small === true, `hand 3: small business ${amounts(r)} ${r.tax_mode}`);
  await pay(r.id, 300);
  ok((await yearRows(2027, r.no)).join() === '300,00 0,00', 'hand 3: annual list without VAT');
  const quote = await api('GET', `projectquote/${await project('private', 300)}`);
  ok(quote.defaults.vat_pct === 0, `hand 3: the calculation suggests no VAT for a small business (${quote.defaults.vat_pct})`);
  await api('PUT', 'settings', { biz_small: '' });
}
/** 4: 595 (500 + 95), 200 paid (VAT 200 × 95/595 = 31.93), credit note 119 (100 + 19), 276 paid (VAT 76 − 31.93 = 44.07). */
async function creditNoteAfterPart() {
  const r = await invoice('company', 595);
  await pay(r.id, 200);
  const g = await api('POST', `invoices/${r.id}/credit-note`, { amount: 119, reason: 'Nachlass' });
  ok(amounts(g) === '100.00/19.00/119.00', `hand 4: credit note ${amounts(g)}`);
  ok((await req('POST', `invoices/${r.id}/credit-note`, { amount: 476.01, reason: 'too much' })).status === 400,
    'hand 4: a credit note cannot exceed what is left of the invoice (476.00)');
  const st = await stateOf(r.id);
  ok(st.open === 276 && st.status === 'partly_paid', `hand 4: open ${st.open} ${st.status}`);
  await pay(r.id, 276);
  ok((await yearRows(2027, r.no)).join(' | ') === '200,00 31,93 | 276,00 44,07', `hand 4: annual list ${(await yearRows(2027, r.no)).join(' | ')}`);
  ok((await stateOf(r.id)).status === 'paid', 'hand 4: paid');
}
/** 5: 238 paid, cancelled: 238 to refund, then nothing is left (money 0, VAT 0). */
async function cancelledAfterPayment() {
  const r = await invoice('private', 238);
  await pay(r.id, 238);
  const c = await api('POST', `invoices/${r.id}/cancel`, { reason: 'Rückgabe' });
  ok(amounts(c) === '200.00/38.00/238.00', `hand 5: cancellation ${amounts(c)}`);
  let st = await stateOf(r.id);
  ok(st.status === 'refund_due' && st.refund_due === 238, `hand 5: refund due ${st.refund_due}`);
  await pay(c.id, 238);
  st = await stateOf(r.id);
  ok(st.status === 'cancelled' && st.refund_due === 0, `hand 5: cancelled ${st.status}`);
  ok((await yearRows(2027, r.no)).concat(await yearRows(2027, c.no)).join(' | ') === '238,00 38,00 | -238,00 -38,00', 'hand 5: annual list cancels out');
}
/** 5b: 238 paid, credit note 100, then cancelled: 238 to refund, but the credit note can pay back at most its own 100. */
async function refundPerDocument() {
  const r = await invoice('private', 238);
  await pay(r.id, 238);
  const g = await api('POST', `invoices/${r.id}/credit-note`, { amount: 100, reason: 'part' });
  await api('POST', `invoices/${r.id}/cancel`, { reason: 'rest' });
  ok((await req('POST', `invoices/${g.id}/payment`, { amount: 100.01 })).status === 400, 'hand 5b: no more than the 100 of the credit note');
  await pay(g.id, 100);
  ok((await stateOf(r.id)).refund_due === 138, 'hand 5b: 138 still to refund on the cancellation');
}
/** 6: 100.68 → 84.61 + 16.07. Twice 0.47 (0.39 + 0.08). Rest 99.74: by difference 83.83 + 15.91, but 19 % of 83.83 is 15.93,
 * so it is split anew: 83.82 + 15.92 (the known 1 to 2 cents). */
async function cancelAfterCredits() {
  const r = await invoice('private', 100.68);
  ok(amounts(r) === '84.61/16.07/100.68', `hand 6: invoice ${amounts(r)}`);
  const g = await api('POST', `invoices/${r.id}/credit-note`, { amount: 0.47, reason: 'first' });
  await api('POST', `invoices/${r.id}/credit-note`, { amount: 0.47, reason: 'second' });
  const c = await api('POST', `invoices/${r.id}/cancel`, { reason: 'rest' });
  ok(amounts(g) === '0.39/0.08/0.47' && amounts(c) === '83.82/15.92/99.74', `hand 6: credit ${amounts(g)}, cancellation ${amounts(c)}`);
}
/** 7: company, 119 €, due 15.03. Reminder free on 16.03 (not on 15.03), then the flat rate of 40 € once, nothing after. 159 € paid: VAT stays 19. */
async function dunningCompany() {
  at('2027-03-01 12:00');
  const r = await invoice('company', 119);
  ok(r.due_date === '2027-03-15', `hand 7: due ${r.due_date}`);
  at('2027-03-15 12:00');
  ok((await stateOf(r.id)).status === 'open' && (await req('POST', `invoices/${r.id}/reminder`, {})).status === 400, 'hand 7: on the due date open, not yet to be reminded');
  at('2027-03-16 12:00');
  ok((await stateOf(r.id)).status === 'overdue', 'hand 7: a day later overdue');
  ok((await req('POST', `invoices/${r.id}/reminder`, { fee: 0.01 })).status === 400, 'hand 7: the first reminder costs nothing');
  const first = await api('POST', `invoices/${r.id}/reminder`, {});
  const second = await api('POST', `invoices/${r.id}/reminder`, { level: 2 });
  const third = await api('POST', `invoices/${r.id}/reminder`, { level: 3 });
  ok([first.fee, second.fee, third.fee].join() === '0,40,0', `hand 7: fees ${[first.fee, second.fee, third.fee]}`);
  await pay(r.id, 159);
  ok((await stateOf(r.id)).status === 'paid' && (await yearRows(2027, r.no)).join() === '159,00 19,00', `hand 7: annual list ${await yearRows(2027, r.no)}`);
}
/** 8: private, 119 €: at most 5 € together. 2.50 on the 2nd level, at most 2.50 on the 3rd; reminder over 119 + 5 = 124 €. */
async function dunningPrivate() {
  at('2027-03-01 12:00');
  const r = await invoice('private', 119);
  at('2027-04-15 12:00');
  await api('POST', `invoices/${r.id}/reminder`, {});
  const second = await api('POST', `invoices/${r.id}/reminder`, { level: 2 });
  ok(second.fee === 2.5 && (await req('POST', `invoices/${r.id}/reminder`, { level: 3, fee: 2.51 })).status === 400, 'hand 8: 5 € cap for a private customer');
  const third = await api('POST', `invoices/${r.id}/reminder`, { level: 3, fee: 2.5 });
  const list = await api('GET', 'invoices/reminder-list');
  const item = list.items.find((x) => x.id === r.id);
  ok(third.fee === 2.5 && item.fee_rules[2].max === 2.5 && item.customer_kind === 'private', 'hand 8: 3rd level');
  const st = await stateOf(r.id);
  ok(st.open === 119 && st.fees_open === 5, `hand 8: open ${st.open}, fees ${st.fees_open}`);
}
/** 9: club, like private: 5 € in all, no flat rate. */
async function dunningClub() {
  at('2027-03-01 12:00');
  const r = await invoice('club', 119);
  at('2027-04-15 12:00');
  await api('POST', `invoices/${r.id}/reminder`, {});
  ok((await req('POST', `invoices/${r.id}/reminder`, { level: 2, fee: 40 })).status === 400, 'hand 9: a club pays no flat rate');
}
/** Look at the other order as well: the payment a second after the cancellation */
const LATER = process.env.LAYERHOLM_TEST_LATER === '1', SECOND_MS = 1100;
/** 10: flat rate kept at cancellation: the new invoice of the same project may not charge it again. */
async function keptFees() {
  at('2027-03-01 12:00');
  const pid = await project('company', 200);
  const first = await api('POST', `invoices/project/${pid}`, {});
  at('2027-04-15 12:00');
  await api('POST', `invoices/${first.id}/reminder`, {});
  await api('POST', `invoices/${first.id}/reminder`, { level: 2 });
  await api('POST', `invoices/${first.id}/cancel`, { reason: 'again', keep_fees: true });
  ok((await stateOf(first.id)).fees === 40, 'hand 10: the kept flat rate stays on the cancelled invoice');
  if (LATER) await new Promise((go) => { setTimeout(go, SECOND_MS); }); // the other order of the day
  await pay(first.id, 40);
  const after = await stateOf(first.id);
  // cancelled and paid within the same second: booked with VAT and taken back; a second later: without VAT from the start
  const rows = (await yearRows(2027, first.no)).join(' | ');
  ok(after.status === 'cancelled' && after.fees_open === 0 && ['40,00 6,39 | 0,00 -6,39', '40,00 0,00'].includes(rows),
    `hand 10: the kept fee is paid on the cancelled invoice, VAT in all 0 (${rows})`);
  const again = await api('POST', `invoices/project/${pid}`, {});
  at('2027-06-01 12:00');
  await api('POST', `invoices/${again.id}/reminder`, {});
  ok((await req('POST', `invoices/${again.id}/reminder`, { level: 2, fee: 40 })).status === 400, 'hand 10: no second flat rate for the same claim');
}
/** 10b: second level due exactly 10 days after the first reminder; the PDF of the second names 119 + 2.50 = 121.50 and the third 124.00. */
async function nextLevelAndPdf() {
  at('2027-03-01 12:00');
  const r = await invoice('private', 119);
  at('2027-04-01 12:00');
  await api('POST', `invoices/${r.id}/reminder`, {});
  /** The line of this invoice in the dunning list. */
  const entry = async () => (await api('GET', 'invoices/reminder-list')).items.find((x) => x.id === r.id);
  at('2027-04-10 12:00');
  ok((await entry()).next_due === false, 'hand 10b: after 9 days not yet due');
  at('2027-04-11 12:00');
  ok((await entry()).next_due === true, 'hand 10b: after 10 days due');
  await api('POST', `invoices/${r.id}/reminder`, { level: 2 });
  const last = await api('POST', `invoices/${r.id}/reminder`, { level: 3, fee: 2.5 });
  if (spawnSync('pdftotext', ['-v'], { timeout: 30_000 }).error) return skip('hand 10b: pdftotext missing, the PDF total is not read');
  const file = path.join(tempDir('lh-hand-pdf-'), 'reminder.pdf');
  fs.writeFileSync(file, (await call('GET', `invoices/reminder/${last.id}/pdf`)).buf);
  const text = spawnSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8', timeout: 30_000 }).stdout;
  ok(text.includes('124,00'), 'hand 10b: the third reminder asks for 119 + 2.50 + 2.50 = 124,00');
}
/** 11a: EU customer without VAT number is taxed like a customer at home: 500 / 1.19 = 420.17 + 79.83. */
async function abroadWithoutVatId() {
  customers.noid = (await api('POST', 'customers', { name: 'Kunde AT ohne Nummer', customer_type: 'company', street: 'Weg 3', zip: '1010', city: 'Wien', country: 'AT' })).id;
  const r = await invoice('noid', 500);
  ok(amounts(r) === '420.17/79.83/500.00', `hand 11a: ${amounts(r)} ${r.tax_mode}`);
}
/** 11b: customer list: 100 paid and 100 refunded is no revenue. */
async function customerRevenue() {
  customers.rev = (await api('POST', 'customers', { name: 'Kunde Umsatz', street: 'Weg 4', zip: '54321', city: 'Ort' })).id;
  const r = await invoice('rev', 100);
  await pay(r.id, 100);
  const c = await api('POST', `invoices/${r.id}/cancel`, { reason: 'zurück' });
  await pay(c.id, 100);
  const mine = (await api('GET', 'sales/customers')).find((x) => x.id === customers.rev);
  ok(mine.revenue === 0 && mine.open === 0, `hand 11b: revenue ${mine.revenue}, open ${mine.open}`);
}
/** 11: delivery abroad: the agreed price is the net amount. */
async function abroad() {
  const eu = await invoice('eu', 500), ch = await invoice('export', 500);
  ok(amounts(eu) === '500.00/0.00/500.00' && eu.tax_mode === 'K' && amounts(ch) === '500.00/0.00/500.00' && ch.tax_mode === 'G', `hand 11: ${eu.tax_mode} ${ch.tax_mode}`);
}
/** 12: reversal: 119 paid and taken back on the same day: open again, money and VAT of the day 0. */
async function reversal() {
  const r = await invoice('private', 119);
  const later = await req('POST', `invoices/${r.id}/payment`, { amount: 119, date: '2030-01-01' });
  ok(later.status === 400 && /Zukunft/.test(later.body.error), 'hand 12: no payment dated in the future');
  const [p] = await pay(r.id, 119);
  ok((await req('POST', `invoices/payment/${p.id}`, { reason: 'Irrtum', date: '2020-01-01' })).status === 400, 'hand 12: taken back not before it came');
  await api('POST', `invoices/payment/${p.id}`, { reason: 'Irrtum' });
  const st = await stateOf(r.id);
  ok(st.open === 119 && st.paid === 0, `hand 12: open ${st.open}`);
  ok((await yearRows(Number(p.date.slice(0, 4)), r.no)).join(' | ') === '119,00 19,00 | -119,00 -19,00', 'hand 12: annual list cancels out');
}
/** 13: turn of the year: 22:30 UTC on 31.12. is still 2027 in Germany, 23:30 UTC is 2028 with number 001. Money counts in the year it came. */
async function newYear() {
  at('2027-12-31 22:30');
  const old = await invoice('private', 119);
  await pay(old.id, 100, '2027-12-31');
  at('2027-12-31 23:30');
  const young = await invoice('private', 119);
  ok(old.date === '2027-12-31' && old.no.startsWith('2027-') && young.date === '2028-01-01' && young.no === '2028-001',
    `hand 13: ${old.no} ${old.date} / ${young.no} ${young.date}`);
  await pay(old.id, 19);
  ok((await yearRows(2027, old.no)).join() === '100,00 15,97' && (await yearRows(2028, old.no)).join() === '19,00 3,03', `hand 13: ${await yearRows(2027,
    old.no)} / ${await yearRows(2028, old.no)}`);
  const book = await api('GET', 'invoices/ledger?year=2027');
  ok(book.list.some((r) => r.id === old.id) && !book.list.some((r) => r.id === young.id), 'hand 13: the book of 2027 holds the invoice of 31.12.');
}
/** 14: 250 € is still a small invoice without the buyer's address, 250.01 € is not. */
async function smallAmount() {
  const bare = (await api('POST', 'customers', { name: 'Laufkunde' })).id;
  customers.bare = bare;
  const small = await invoice('bare', 250);
  ok(small.small_amount === true, 'hand 14: 250 € without address');
  const large = await req('POST', `invoices/project/${await project('bare', 250.01)}`, {});
  ok(large.status === 400 && /Anschrift/.test(large.body.error), `hand 14: 250.01 € needs the address (${large.status})`);
}
/** 15b: paid order without an invoice: the annual list takes the VAT out of the 71.40 (11.40), it does not add 13.57 on top. */
async function paidWithoutInvoice() {
  at('2027-03-01 12:00');
  const id = await project('private', 71.4, { paid: true });
  const p = await api('GET', `projects/${id}`);
  const year = String(p.paid_at || p.invoice_date || p.created_at).slice(0, 4);
  const lines = String(await api('GET', `sales/year.csv?year=${year}`)).split('\r\n').map((l) => l.split(';'));
  const row = lines.find((r) => String(r[3]).includes(p.name) && r[1].startsWith('Einnahme'));
  ok(row && `${row[4]} ${row[5]}` === '71,40 11,40', `hand 15b: ${row ? `${row[4]} ${row[5]}` : `no row in ${year}`}`);
}
/** A second signed-in account of this role. @param {string} userRole @param {string} [name] */
async function signedIn(userRole, name = `account-${userRole}`) {
  const user = { name, password: crypto.randomBytes(9).toString('hex') };
  await api('POST', 'users', { ...user, role: userRole });
  const other = client(s.H);
  await other('POST', 'auth/login', user);
  return other;
}
/** 16: only the admin corrects money: workshop and "view only" may not cancel, credit, take back or switch the test mode. */
async function rights() {
  const r = await invoice('private', 119);
  const [p] = await pay(r.id, 19);
  const work = await signedIn('workshop'), view = await signedIn('view');
  for (const [url, body] of [[`invoices/${r.id}/credit-note`, { amount: 1, reason: 'x' }], [`invoices/${r.id}/cancel`, { reason: 'x' }],
    [`invoices/payment/${p.id}`, { reason: 'x' }], ['invoices/test-mode', { action: 'start' }]]) {
    const got = (await work('POST', url, body)).status;
    ok(got === 403, `hand 16: workshop may not POST ${url} (${got})`);
  }
  ok((await view('GET', `invoices/${r.id}`)).status === 403, 'hand 16: view only does not read invoices');
  ok((await view('GET', `projectquote/${await project('private', 10)}`)).status === 403, 'hand 16: view only does not read the calculation');
  ok((await stateOf(r.id)).open === 100, 'hand 16: nothing changed');
}
/** 17: invoices switched off: only the admin still books an open invoice. Runs last, it changes the features. */
async function runOut() {
  const r = await invoice('private', 119);
  const work = await signedIn('workshop', 'account-run-out');
  const st = await api('GET', 'settings');
  await api('PUT', 'settings', { ui: { ...st.ui, features: { ...st.ui.features, invoicing: false } } });
  const refused = (await work('POST', `invoices/${r.id}/payment`, { amount: 119 })).status;
  ok(refused >= 400, `hand 17: workshop may not book with invoices off (${refused})`);
  await pay(r.id, 119);
  ok((await stateOf(r.id)).status === 'paid', 'hand 17: the admin books it');
}
/** 15: an order marked paid before the invoice is booked once, on the day of the invoice. */
async function paidBefore() {
  const r = await invoice('private', 59.5, {}, { paid: true });
  // the payment keeps the day of "paid on" (the database clock, not the faked one), never later than the invoice
  const paidAt = String((await api('GET', `projects/${r.project_id}`)).paid_at), year = (paidAt < r.date ? paidAt : r.date).slice(0, 4);
  ok((await stateOf(r.id)).status === 'paid' && (await yearRows(Number(year), r.no)).join() === '59,50 9,50', 'hand 15: one payment, VAT 9.50');
  const all = String(await api('GET', `sales/year.csv?year=${year}`));
  const income = all.split('\r\n').filter((l) => l.includes(';Einnahme') && l.includes('Auftrag private 59.5'));
  ok(income.length === 1, `hand 15: the order is counted once (${income.length})`);
}

try {
  await setUp();
  for (const example of [packagingAndFee, reducedRate, smallBusiness, creditNoteAfterPart, cancelledAfterPayment, refundPerDocument, cancelAfterCredits,
    dunningCompany, dunningPrivate,
    dunningClub, keptFees, nextLevelAndPdf, abroadWithoutVatId, customerRevenue, abroad, reversal, newYear, smallAmount, paidBefore,
    paidWithoutInvoice, rights, runOut]) await example();
} catch (e) { ok(false, `${e.message} ${e.stack?.split('\n')[1] || ''}`); } finally { await s.stop(); }
