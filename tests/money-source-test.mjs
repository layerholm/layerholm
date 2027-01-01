// Paid and open come from one source: a cancelled invoice keeps no project out of the lists, money is counted once (also after a new invoice
// and in the test mode), an earlier cash payment keeps its date and the invoice says so, the board shows the rest of the invoice, the annual
// list takes the customer's rate and the monthly report the orders without an invoice.
import path from 'node:path';
import { ok, startServer, client, invoiceSetup, fontsMissing, tempDir, APP_URL } from './helpers.mjs';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { loadScripts } from './unit/browser-source.mjs';
import { page, runParts, serverTools } from './money-helpers.mjs';
import { localDay } from './local-day.mjs';

const { feeFrame } = await import(`${APP_URL}/lib/billing/dunning-fees.js`);
let s = await startServer();
let call = client(s.H, { strictMode: true });
const work = tempDir('money-source-');
const YEAR = new Date().getFullYear();

let { database, raw, text, customer, project } = serverTools(s, call);
/** The annual list is off from the start. */
async function enable() {
  const st = await call('GET', 'settings');
  await call('PUT', 'settings', { ui: { ...st.ui, features: { ...st.ui.features, yearly_list: true } } });
}
/** @param {number} id */
const invoiceFor = (id) => call('POST', `invoices/project/${id}`, {});
/** @param {number} id */
const cancel = (id) => call('POST', `invoices/${id}/cancel`, { reason: 'Falsch' });
/** Tick "paid" on the project. @param {number} id */
const tick = async (id) => {
  const p = (await call('GET', 'projects')).find((x) => x.id === id);
  await call('PUT', `projects/${id}`, { name: p.name, paid: true });
};
/** Lines of the annual list that name this project, as [date, kind, amount, vat]. @param {string} name @param {number} [year] */
async function yearRows(name, year = YEAR) {
  const lines = (await text(`sales/year.csv?year=${year}`)).split('\r\n').map((l) => l.split(';'));
  return lines.filter((l) => l[3]?.includes(name)).map((l) => [l[0], l[1], l[4], l[5]]);
}
/** Money of the annual list for this project. @param {string} name @param {number} [year] */
const yearSum = async (name, year = YEAR) => (await yearRows(name, year)).reduce((sum, r) => sum + Number(r[2].replace(',', '.')), 0);
/** Card of a customer. @param {number} id */
const card = async (id) => (await call('GET', `sales/customers?id=${id}`))[0];
/** @param {any} c @param {number} revenue @param {number} open @param {string} what */
const cardIs = (c, revenue, open, what) => ok(c.revenue === revenue && c.open === open, `${what}: card paid ${c.revenue}, open ${c.open} (want ${revenue}, ${open})`);

/** Cash after a cancellation, with and without refund: once in the annual list and on the card. */
async function afterCancel() {
  const a = await customer('Anna Storno');
  const p = await project('Storno bar', a.id, 70, { stage: 'delivered' });
  await cancel((await invoiceFor(p)).id);
  cardIs(await card(a.id), 0, 70, 'cancelled, not paid');
  ok((await call('GET', 'sales/board')).projects.find((x) => x.id === p).open === 70, 'board: the agreed price is open again');
  await tick(p);
  ok(await yearSum('Storno bar') === 70, `cancelled, then paid cash: in the annual list (${await yearSum('Storno bar')})`);
  cardIs(await card(a.id), 70, 0, 'cancelled, then paid cash');
}

/** Money that stays on the cancelled invoice counts once, also with a new invoice; a refunded one and new cash count once each. */
async function keptMoney() {
  const b = await customer('Bert Bleibt'), r = await customer('Rita Zurueck');
  const p = await project('Geld bleibt', b.id, 70);
  const first = await invoiceFor(p);
  await call('POST', `invoices/${first.id}/payment`, { amount: 30 });
  await cancel(first.id);
  await tick(p);
  ok(await yearSum('Bert Bleibt') === 70, `30 on the cancelled invoice, the rest cash: 70 once (${await yearSum('Bert Bleibt')})`);
  cardIs(await card(b.id), 70, 0, 'partly kept');
  const second = await invoiceFor(p);
  ok(await yearSum('Bert Bleibt') === 70, `new invoice: still 70 (${await yearSum('Bert Bleibt')})`);
  cardIs(await card(b.id), 70, 0, 'new invoice after kept money');
  const oldState = (await call('GET', `invoices/${first.id}`)).state, newState = (await call('GET', `invoices/${second.id}`)).state;
  ok(oldState.refund_due === 0 && newState.status === 'paid', `moved over: old owes nothing back (${oldState.refund_due}), new one paid (${newState.status})`);
  const q = await project('Geld zurueck', r.id, 70);
  const inv = await invoiceFor(q);
  await call('POST', `invoices/${inv.id}/payment`, { amount: 70 });
  const voided = await cancel(inv.id);
  await call('POST', `invoices/${voided.id}/payment`, { amount: 70 });
  await tick(q);
  ok(await yearSum('Rita Zurueck') === 70, `paid, refunded, paid cash again: 70 once (${await yearSum('Rita Zurueck')})`);
  cardIs(await card(r.id), 70, 0, 'refunded, then cash');
}

/** A delivered order of 70 whose invoice got this much money and was cancelled, then this much refunded. @param {number} paid @param {number} back */
async function undone(paid, back) {
  const c = await customer(`Storno ${paid} zurueck ${back}`);
  const p = await project(`Auftrag ${paid} ${back}`, c.id, 70, { stage: 'delivered' });
  const inv = await invoiceFor(p);
  const money = paid ? await call('POST', `invoices/${inv.id}/payment`, { amount: paid }) : [];
  const voided = await cancel(inv.id);
  if (back) await call('POST', `invoices/${voided.id}/payment`, { amount: back });
  return { c, p, voided, money };
}

/** What board and customer card call open. @param {{ c: any, p: number }} order @param {number} revenue @param {number} open @param {string} what */
async function orderIs(order, revenue, open, what) {
  cardIs(await card(order.c.id), revenue, open, what);
  const row = (await call('GET', 'sales/board')).projects.find((x) => x.id === order.p);
  ok(row.open === open, `${what}: board open ${row.open} (want ${open})`);
}

/** After a cancellation: nothing is owed once money came in; without money the price stays open; a new invoice or "paid" counts as usual. */
async function openAfterCancel() {
  const full = await undone(70, 70);
  await orderIs(full, 0, 0, 'fully refunded');
  const part = await undone(70, 40);
  await orderIs(part, 30, 0, 'partly refunded');
  const due = (await call('GET', `invoices/${part.voided.id}`)).state.refund_due;
  ok(due === 30, `the rest is shown as to be refunded (${due})`);
  await orderIs(await undone(30, 0), 30, 0, 'paid in part, not yet refunded');
  await orderIs(await undone(0, 0), 0, 70, 'cancelled without any money');
  await invoiceFor(full.p);
  await orderIs(full, 0, 70, 'new invoice after the refund');
  const ticked = await undone(70, 70);
  await tick(ticked.p);
  await orderIs(ticked, 70, 0, 'ticked paid after the refund');
}

/** Money paid in part stays with the customer: the new invoice takes it over, asks for the rest only, and the lists count it once. */
async function partlyPaidAgain() {
  await call('PUT', 'settings', { ui: { ...(await call('GET', 'settings')).ui, features: { ...(await call('GET', 'settings')).ui.features, dunning: true } } });
  const c = await customer('Tina Teil', { email: 'tina@example.org' });
  const p = await project('Teilzahlung', c.id, 100, { stage: 'delivered' });
  const first = await invoiceFor(p);
  await call('POST', `invoices/${first.id}/payment`, { amount: 40, date: `${YEAR - 1}-12-20` });
  await cancel(first.id);
  const second = await invoiceFor(p);
  const old = (await call('GET', `invoices/${first.id}`)).state, now = (await call('GET', `invoices/${second.id}`)).state;
  ok(old.refund_due === 0 && now.open === 60 && now.paid === 40, `old owes nothing back (${old.refund_due}), new one has 60 open (${now.open})`);
  cardIs(await card(c.id), 40, 60, 'partly paid, invoice issued again');
  ok(await yearSum('Tina Teil', YEAR - 1) === 40 && await yearSum('Tina Teil') === 0, 'once, in the year the money came');
  const ledger = await text('invoices/ledger.csv');
  ok(ledger.split('\n').some((l) => l.includes(second.no) && l.includes('60,00')), 'ledger for the accountant: 60 open');
  await checkPrepaid(second);
  database((db) => db.prepare("UPDATE invoices SET due_date = '2000-01-01' WHERE id = ?").run(second.id));
  const due = (await call('GET', 'invoices/reminder-list')).items.find((x) => x.id === second.id);
  ok(due?.total_due === 60, `the reminder asks for 60 (${due?.total_due})`);
  await call('POST', `invoices/${second.id}/payment`, { amount: 60 });
  ok((await call('GET', `invoices/${second.id}`)).state.status === 'paid' && await yearSum('Tina Teil') === 60, 'the rest paid: done, 60 in this year');
  await paidInFullAgain(c);
}

/** Money paid in full before the cancellation: the new invoice asks for nothing. @param {any} c customer */
async function paidInFullAgain(c) {
  const q = await project('Ganz bezahlt', c.id, 50, { stage: 'delivered' });
  const whole = await invoiceFor(q);
  await call('POST', `invoices/${whole.id}/payment`, { amount: 50 });
  await cancel(whole.id);
  const again = await invoiceFor(q);
  ok(again.paid_on && (await call('GET', `invoices/${again.id}`)).state.status === 'paid' && (await call('GET', 'projects')).find((x) => x.id === q).paid === 1,
    `paid in full before: the new invoice asks for nothing (${again.paid_on})`);
}

/** The new invoice names the money received and asks for the rest: e-invoices, print view and PDF. @param {any} doc */
async function checkPrepaid(doc) {
  const xml = await text(`invoices/${doc.id}/xml`), cii = await text(`invoices/${doc.id}/cii`);
  ok(doc.prepaid === 40 && /PrepaidAmount currencyID="EUR">40\.00</.test(xml) && /PayableAmount currencyID="EUR">60\.00</.test(xml), 'XRechnung: 40 prepaid, 60 due');
  ok(cii.includes('<ram:TotalPrepaidAmount>40.00<') && cii.includes('<ram:DuePayableAmount>60.00<') && cii.includes('Schon erhalten: 40,00'), 'ZUGFeRD: the same');
  const scripts = loadScripts(['invoice.js', 'invoice-print.js'], page({ testModeOn: () => false, fmtEur: (v) => `${v} €` }));
  const html = scripts.invoiceReceiptHtml(await call('GET', `invoices/${doc.id}`));
  ok(html.includes('<b>40 €</b> schon erhalten') && html.includes('überweisen Sie noch 60 €'), 'print view: the rest only');
  if (await fontsMissing('invoice PDF')) return;
  const file = path.join(work, 'prepaid.pdf');
  fs.writeFileSync(file, await raw(`invoices/${doc.id}/pdf`));
  const run = spawnSync('pdftotext', ['-layout', '-enc', 'UTF-8', file, '-'], { encoding: 'utf8', timeout: 30_000 });
  if (!run.error) ok(run.stdout.includes('40,00 € schon erhalten') && run.stdout.includes('noch 60,00 €'), 'PDF: the rest only');
}

/** A withdrawn payment leaves the order unpaid: the price stays open after the cancellation. */
async function withdrawnThenCancelled() {
  const c = await customer('Ingo Vertippt');
  const p = await project('Vertippt', c.id, 70, { stage: 'delivered' });
  const inv = await invoiceFor(p);
  const [payment] = await call('POST', `invoices/${inv.id}/payment`, { amount: 70 });
  await call('POST', `invoices/payment/${payment.id}`, { reason: 'Falsch erfasst' });
  await cancel(inv.id);
  await orderIs({ c, p }, 0, 70, 'withdrawn, then cancelled');
}

/** Before a payment is withdrawn from an invoice that says "received", the app asks. */
function reversalAsks() {
  const asked = [];
  /** The person answers no. @param {string} text */
  const confirm = (text) => { asked.push(text); return false; };
  const scripts = loadScripts(['invoice.js'], page({ confirm }));
  ok(scripts.invoiceReversalConfirmed({ paid_on: '2026-01-02' }) === false && asked[0]?.includes('„Betrag erhalten“'), `asks first (${asked[0]})`);
  ok(scripts.invoiceReversalConfirmed({}) === true && scripts.invoiceReversalConfirmed({ paid_on: '2026-01-02', cancelled_by: 3 }) === true
    && asked.length === 1, 'no question for other invoices and cancelled ones');
}

/** Cash taken last year keeps its year when the invoice follows; the invoice and the e-invoices ask for no money. */
async function paidBefore() {
  const c = await customer('Carl Bar', { email: 'carl@example.org' });
  const p = await project('Altes Bargeld', c.id, 23.8, { paid: true });
  database((db) => db.prepare('UPDATE projects SET paid_at = ? WHERE id = ?').run(`${YEAR - 1}-12-30`, p));
  const inv = await invoiceFor(p);
  ok(await yearSum('Altes Bargeld', YEAR - 1) === 23.8 && await yearSum('Altes Bargeld') === 0, 'the income stays in last year');
  ok(inv.paid_on === `${YEAR - 1}-12-30`, `frozen on the document (${inv.paid_on})`);
  await checkPaidXml(inv, `30.12.${YEAR - 1}`);
  await checkPaidPages(await call('GET', `invoices/${inv.id}`), `30.12.${YEAR - 1}`);
  const q = await project('Alt ohne Datum', c.id, 10, { paid: true });
  database((db) => db.prepare('UPDATE projects SET paid_at = NULL WHERE id = ?').run(q));
  const other = await invoiceFor(q);
  ok(other.paid_on === other.date, `paid without a date: the invoice date (${other.paid_on})`);
  const open = await invoiceFor(await project('Noch offen', c.id, 11.9));
  const xml = await text(`invoices/${open.id}/xml`);
  ok(!open.paid_on && xml.includes('<cbc:DueDate>') && /PayableAmount currencyID="EUR">11\.90</.test(xml) && !xml.includes('Prepaid'), 'an open invoice asks as before');
}

/** XRechnung and ZUGFeRD of an invoice that was paid before. @param {any} inv @param {string} day */
async function checkPaidXml(inv, day) {
  const xml = await text(`invoices/${inv.id}/xml`), cii = await text(`invoices/${inv.id}/cii`);
  ok(/PrepaidAmount currencyID="EUR">23\.80</.test(xml) && /PayableAmount currencyID="EUR">0\.00</.test(xml) && !xml.includes('DueDate'), 'XRechnung: prepaid, 0 due');
  ok(xml.includes(`Betrag erhalten am ${day}.`) && !xml.includes('Zahlbar bis') && !xml.includes('PayeeFinancialAccount'), 'XRechnung: says so, no account');
  ok(cii.includes('<ram:TotalPrepaidAmount>23.80<') && cii.includes('<ram:DuePayableAmount>0.00<') && !cii.includes('DueDateDateTime'), 'ZUGFeRD: prepaid, 0 due');
  ok(cii.includes(`Betrag erhalten am ${day}.`) && !cii.includes('Zahlbar bis'), 'ZUGFeRD: says so');
}

/** PDF, print view and mail texts of an invoice that was paid before. @param {any} doc @param {string} day */
async function checkPaidPages(doc, day) {
  const scripts = loadScripts(['invoice.js', 'invoice-print.js', 'invoice-mail.js', 'invoice-settings.js'], page({ testModeOn: () => false, fmtEur: (v) => `${v} €` }));
  const html = scripts.invoiceReceiptHtml(doc);
  ok(html.includes(`Betrag erhalten am <b>${day}</b>`) && !html.includes('überweisen Sie'), 'print view and mail: received, no request to pay');
  ok(scripts.invoiceMailStandardTemplate(doc).text.includes('Bitte nichts mehr überweisen.'), 'mail text says the same');
  ok(scripts.invoiceTplFill('{faellig}', doc) === 'schon bezahlt', 'placeholder for the due date');
  if (await fontsMissing('invoice PDF')) return;
  const file = path.join(work, 'paid.pdf');
  fs.writeFileSync(file, await raw(`invoices/${doc.id}/pdf`));
  const run = spawnSync('pdftotext', ['-layout', '-enc', 'UTF-8', file, '-'], { encoding: 'utf8', timeout: 30_000 });
  if (run.error) return console.log('SKIP  pdftotext is missing');
  ok(run.stdout.includes(`Betrag erhalten am ${day}`) && !run.stdout.includes('überweisen Sie den Betrag'), 'PDF: received, no request to transfer');
}

/** The board takes the rest of the invoice, card and column sum. */
async function boardRest() {
  const c = await customer('Dora Rest');
  const before = (await call('GET', 'sales/board')).sums.delivered.open;
  const p = await project('Rest auf Tafel', c.id, 200, { stage: 'delivered' });
  const inv = await invoiceFor(p);
  await call('POST', `invoices/${inv.id}/payment`, { amount: 150 });
  const q = await project('Gutschrift auf Tafel', c.id, 300, { stage: 'delivered' });
  await call('POST', `invoices/${(await invoiceFor(q)).id}/credit-note`, { amount: 30, reason: 'Nachlass' });
  const board = await call('GET', 'sales/board');
  /** Open amount of a project on the board. @param {number} id */
  const open = (id) => board.projects.find((x) => x.id === id).open;
  ok(open(p) === 50 && open(q) === 270, `board: ${open(p)} and ${open(q)} open (want 50 and 270)`);
  ok(board.sums.delivered.open === before + 320, `column sum ${board.sums.delivered.open} (want ${before + 320})`);
}

/** Without an invoice the rate of the customer counts, as on an invoice. */
async function customerRate() {
  const c = await customer('Emil Sieben', { vat_pct: 7 });
  await project('Sieben Prozent', c.id, 214, { paid: true });
  const [row] = await yearRows('Sieben Prozent');
  ok(row?.[2] === '214,00' && row[3] === '14,00', `VAT by the customer's rate (${row?.[3]})`);
}

/** The monthly report counts what the annual list counts, also the orders without an invoice. */
async function monthlyReport() {
  const st = await call('GET', 'settings');
  await call('PUT', 'settings', { ui: { ...st.ui, features: { ...st.ui.features, monthly_report: true } } });
  const month = localDay().slice(0, 7);
  const before = await call('GET', `comfort/report?month=${month}`);
  const c = await customer('Frida Monat');
  await project('Bar im Monat', c.id, 107, { paid: true });
  const after = await call('GET', `comfort/report?month=${month}`);
  ok(Math.round((after.data.income.v - before.data.income.v) * 100) === 10700, `report: +107 without an invoice (${after.data.income.v - before.data.income.v})`);
  ok(/Zahlungseingänge .*(Projekt|Projekte) ohne Rechnung/.test(after.text), 'and says so');
  // an invoice whose payment went back completely brought no money in
  const inv = await invoiceFor(await project('Zahlung zurück', c.id, 50, {}));
  const pays = await call('POST', `invoices/${inv.id}/payment`, { amount: 50 });
  const paid = (await call('GET', `comfort/report?month=${month}`)).data.income.n;
  await call('POST', `invoices/payment/${(pays.payments || pays)[0].id}`, { reason: 'irrtümlich' });
  const back = (await call('GET', `comfort/report?month=${month}`)).data.income.n;
  ok(paid === after.data.income.n + 1 && back === after.data.income.n, `report: an invoice with nothing left is not counted (${paid}, ${back})`);
}

/** Decimals: the reason of a flat fee and the margin of the calculation. */
function decimals() {
  const frame = feeFrame({ kind: 'company', level: 2, earlier: 0, fees: [0, 3, 2], flatFee: 12.5 });
  ok(frame.reason.includes('höchstens 12,50 €'), `fee reason with a comma (${frame.reason})`);
  const view = loadScripts(['projects.js'], page({ fmtNum: (v, d = 1) => Number(v).toLocaleString('de-DE', { maximumFractionDigits: d }),
    counted: () => '', featSlim: () => false, chnlRowsHtml: () => '', roundCent: (v) => Math.round(v * 100) / 100 }));
  const html = view.projectQuoteResultHtml({ printed: { count: 0 }, planned: { count: 0 } }, { margin: 12.5, vat: 7.5, net: 112.5, self: 100, gross: 120.94,
    total: 120.94, piece: 120.94, qty: 1, base: 100 });
  ok(html.includes('+ 12,5 % Marge') && html.includes('+ 7,5 % MwSt.'), 'calculation shows the decimals');
}

/** A test invoice on a real cash order counts once on the card, a test project with a part payment too. */
async function testMode() {
  const c = await customer('Gina Test');
  const p = await project('Echtes Bargeld', c.id, 40, { paid: true });
  await call('POST', 'invoices/test-mode', { action: 'start' });
  await invoiceFor(p);
  cardIs(await card(c.id), 40, 0, 'test invoice on a cash order');
  const part = await project('Testprojekt Teil', c.id, 100);
  await call('POST', `invoices/${(await invoiceFor(part)).id}/payment`, { amount: 50 });
  cardIs(await card(c.id), 90, 50, 'test part payment');
  ok(await yearSum('Echtes Bargeld') === 40 && await yearSum('Testprojekt Teil') === 0, 'annual list without the test');
}

/** An invoice number without a document (old version) takes over "paid on" as the payment date. */
async function importedInvoice() {
  const c = await customer('Hugo Alt');
  const p = await project('Uralt', c.id, 33);
  database((db) => db.prepare("UPDATE projects SET invoice_no = 'ALT-1', invoice_date = ?, paid = 1, paid_at = ? WHERE id = ?").run(`${YEAR}-03-01`, `${YEAR - 1}-11-11`, p));
  s = await s.restartServer();
  const row = database((db) => db.prepare('SELECT p.date FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE i.no = ?').get('ALT-1'));
  ok(row?.date === `${YEAR - 1}-11-11`, `imported payment dated by "paid on" (${row?.date})`);
}

await call('POST', 'auth/setup', { name: 'chef', password: 'geheimes-wort-17' });
await invoiceSetup(call);
await call('PUT', 'settings', { biz_phone: '01234 5678' });
await enable();
await runParts(s, [decimals, testMode]);
await s.stop();
s = await startServer();
call = client(s.H, { strictMode: true });
({ database, raw, text, customer, project } = serverTools(s, call));
await call('POST', 'auth/setup', { name: 'chef', password: 'geheimes-wort-17' });
await invoiceSetup(call);
await call('PUT', 'settings', { biz_phone: '01234 5678' });
await enable();
await runParts(s, [afterCancel, keptMoney, openAfterCancel, withdrawnThenCancelled, partlyPaidAgain, reversalAsks,
  paidBefore, boardRest, customerRate, monthlyReport, importedInvoice]);
await s.stop();
