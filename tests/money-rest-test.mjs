// Money around the edges: the annual list says which rate a paid order without an invoice takes, documents from before version 2 keep the rate
// they were issued with, one transfer of invoice plus dunning fee is booked in one step, and with "small business" no server answer (sales
// channel, print for others, what does it cost, monthly report, reminders, MCP) puts VAT into an amount although 19 % is stored.
import vm from 'node:vm';
import crypto from 'node:crypto';
import { ok, startServer, client, invoiceSetup, APP_URL } from './helpers.mjs';
import { loadScripts, source } from './unit/browser-source.mjs';
import { none, page, runParts, serverTools } from './money-helpers.mjs';

const { roundCent } = await import(`${APP_URL}/lib/billing/money-rules.js`);
const s = await startServer();
const call = client(s.H, { strictMode: true });
const YEAR = new Date().getFullYear();
const NOTE = 'Für bezahlte Projekte ohne Rechnung gilt der Steuersatz aus der Kalkulation oder vom Kunden, sonst der eingestellte, '
  + 'jeweils nach heutigem Stand; stimmt er für damals nicht, prüfe die Zeile.';

const { database, text, customer, project } = serverTools(s, call);
/** Invoice of a new project. @param {string} name @param {number} customerId @param {number} price */
const invoice = async (name, customerId, price) => call('POST', `invoices/project/${await project(name, customerId, price)}`, { service_date: '2026-11-20' });

/** The page stand-ins with what the payment window and the export page need, talking to the running server. @param {Record<string, any>} more */
const serverPage = (more) => page({ isAdmin: () => true, viewerOnly: () => false, lockedClick: (action) => action, api: (method, url, body) => call(method, url, body), ...more });

/** The annual list of this year as lines. */
const yearList = async () => (await text(`sales/year.csv?year=${YEAR}`)).split('\r\n');

/** The export page asks the server and shows the note only when a list has such an order. */
async function pageNote() {
  const box = { textContent: '', hidden: true };
  const code = source('settings-events.js');
  const start = code.indexOf('async function settingsEvShowYearHint(');
  const ctx = vm.createContext(serverPage({ $: () => box }));
  vm.runInContext(code.slice(start, code.indexOf('\n}\n', start) + 3), ctx);
  await vm.runInContext('settingsEvShowYearHint()', ctx);
  return box;
}

/** A paid order without an invoice brings the note into the CSV and onto the page; without one there is none. */
async function yearNote() {
  const before = await pageNote();
  ok(!(await yearList()).some((l) => l.includes(NOTE)) && before.hidden, 'no such order: no note in the list and on the page');
  const c = await customer('Nora Note');
  await project('Bar ohne Rechnung', c.id, 40, { paid: true });
  const lines = await yearList(), shown = await pageNote();
  const note = lines.find((l) => l.includes(NOTE)) ?? '';
  ok(note.startsWith(';;;') && lines.indexOf(note) > lines.findIndex((l) => l.includes(';Ergebnis;')), `CSV: note line below the sums (${note})`);
  ok(!shown.hidden && shown.textContent === NOTE, 'page: the note is shown');
  ok((await call('GET', 'sales/year-hint?year=1999')).hint === '', 'a year without such an order: no note');
}

/** Overwrite the stored data of an invoice with what an older version kept (no v, the rate stands in it). @param {number} id @param {object|null} data */
const olderData = (id, data) => database((db) => db.prepare('UPDATE invoices SET data = ? WHERE id = ?').run(data && JSON.stringify(data), id));

/** Issued with 19 % by an older version, "small business" switched on since: the document keeps 19 %. */
async function olderDocuments() {
  const c = await customer('Otto Alt', { vat_pct: 19, email: 'otto@example.org' });
  const old = await invoice('Alt mit Angabe', c.id, 119), bare = await invoice('Alt ohne Angabe', c.id, 119);
  const freeOld = await invoice('Alt ohne Steuer', c.id, 119);
  olderData(old.id, { vat: 19, net: 100, tax: 19, total: 119, to: { name: 'Otto Alt', address: 'Weg 1' } });
  olderData(freeOld.id, { vat: 0, net: 119, tax: 0, total: 119 });
  olderData(bare.id, null);
  const free = await call('GET', `invoices/${freeOld.id}`);
  ok(free.vat === 0 && free.tax === 0, `stored 0 % stays 0 % while the setting says 19 % (${free.vat}, ${free.tax})`);
  await call('PUT', 'settings', { biz_small: '1' });
  const doc = await call('GET', `invoices/${old.id}`);
  ok(doc.vat === 19 && doc.net === 100 && doc.tax === 19 && doc.total === 119 && !doc.small, `old document keeps 19 % (${doc.vat}, ${doc.tax}, ${doc.small})`);
  const xml = await text(`invoices/${old.id}/xml`);
  ok(/<cbc:Percent>19(\.00)?</.test(xml) && /<cbc:TaxAmount currencyID="EUR">19\.00</.test(xml), 'XRechnung of the old document: 19 %, 19,00');
  const voided = await call('POST', `invoices/${old.id}/cancel`, { reason: 'Zurück' });
  ok(voided.vat === 19 && voided.tax === 19, `its cancellation too (${voided.vat}, ${voided.tax})`);
  const without = await call('GET', `invoices/${bare.id}`);
  ok(without.vat === 0 && without.total === 119, 'a document without any stored data: as before, the settings of today');
  await call('PUT', 'settings', { biz_small: '' });
}

/** The payment form of the page for the document as the server sends it. @param {number} id */
async function paymentForm(id) {
  let body = '';
  const view = loadScripts(['invoice.js'], serverPage({ roundCent, today: () => '2026-12-25', dateAttrs: () => '', dunningInvoiceDraw: none, formModal: {},
    /** Keeps what the window shows. */
    formOpenModal: (o) => { body = o.body; } }));
  await view.invoiceReceiptDialog(id, none);
  return { body, amount: /name="pay_amount"[^>]*value="([^"]*)"/.exec(body)?.[1] };
}

/** One transfer of the sum on the reminder: suggested, booked in one step, paid, and both parts in the annual list. */
async function oneTransfer() {
  await call('PUT', 'settings', { dun_fees: [0, 3, 2] });
  const c = await customer('Paul Zahlt');
  const inv = await invoice('Mit Mahnung', c.id, 80);
  database((db) => db.prepare("UPDATE invoices SET due_date = date('now', '-30 days') WHERE id = ?").run(inv.id));
  await call('POST', `invoices/${inv.id}/reminder`, { level: 1, fee: 0 });
  const done = await call('POST', `invoices/${inv.id}/reminder`, { level: 2, fee: 3 });
  const form = await paymentForm(inv.id);
  ok(done.total_due === 83 && form.amount === '83', `form suggests the sum of the reminder (${form.amount})`);
  ok(form.body.includes('Der Betrag enthält 80,00 € zur Rechnung und 3,00 € Mahngebühr.'), 'and says what it consists of');
  await call('POST', `invoices/${inv.id}/payment`, { amount: form.amount });
  const after = (await call('GET', `invoices/${inv.id}`)).state;
  ok(after.status === 'paid' && after.open === 0 && after.fees_open === 0 && after.refund_due === 0, `paid, nothing left (${JSON.stringify(after)})`);
  const rows = (await yearList()).filter((l) => l.includes(inv.no)).map((l) => l.split(';').slice(4).join(' '));
  ok(rows.join() === '83,00 12,77', `annual list: 83 came in, VAT only from the 80 of the invoice (${rows.join(' / ')})`);
  ok((await call('GET', 'invoices/ledger')).sums.fees_paid === 3, 'ledger: 3 of it are a dunning fee');
}

/** The numbers of an answer that hold money, to compare two states. @param {any} value */
const money = (value) => JSON.stringify(value, (key, v) => (/(_at|checked|time|date)$/i.test(key) ? undefined : v));

/** A read key and the MCP tools that name money. */
async function mcpAnswers(key) {
  const found = [];
  for (const name of ['recent_prints', 'shopping_list']) {
    const answer = await fetch(`${s.H}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: {} } }) });
    found.push((await answer.json()).result.structuredContent);
  }
  return money(found);
}

/** Answers that know costs, not sales: the same with and without "small business" although 19 % is stored. */
async function costAnswers(key) {
  return { people: money(await call('GET', `sales/people?year=${YEAR}`)), what: money(await call('POST', 'what-costs', { grams: 100, seconds: 3600 })),
    mcp: await mcpAnswers(key) };
}

/** Print for others, "what does it cost" (also the guest's) and the MCP tools. */
async function costsKnowNoTax() {
  await call('POST', 'prints', { name: 'Für Gast', grams: 50, duration_s: 3600, success: 1, cost_total: 10 });
  await call('POST', 'shopping', { kind: 'spool', manufacturer: 'A', material: 'PLA', color: 'Rot', qty: 1, target_price: 20 });
  const { key } = await call('POST', 'interface/keys', { name: 'Test', rights: 'read' });
  const off = await costAnswers(key);
  await call('PUT', 'settings', { biz_small: '1' });
  const on = await costAnswers(key);
  ok(off.people.includes('"cost":') && on.people === off.people, `print for others: same amounts (${on.people})`);
  ok(on.what === off.what, 'what does it cost: same amount');
  ok(off.mcp.includes('"target_price":20') && on.mcp === off.mcp, `MCP: same amounts (${on.mcp.slice(0, 120)})`);
}

/** Sales channel, monthly report and reminder of a small business: the amount is the agreed price, nothing on top and no tax in it. */
async function smallSales() {
  await call('PUT', 'settings', { biz_small: '1', sales_channels: [{ name: 'Markt', pct: 10, fixed: 1 }] });
  const c = await customer('Kai Kanal', { vat_pct: 19 });
  const pid = await project('Kanal', c.id, 100, { quote_vat: 19 });
  const offer = await call('POST', `invoices/quote/${pid}`, { channel: 'Markt', vat: 19, total: 119 });
  const inv = await call('POST', `invoices/project/${pid}`, { service_date: '2026-11-20', channel: 'Markt', vat: 19 });
  for (const [what, doc] of [['offer', offer], ['invoice', inv]]) {
    const plain = doc.lines.every((l) => l.net === l.total);
    ok(doc.vat === 0 && doc.tax === 0 && doc.total === 100 && plain && doc.lines.some((l) => l.total === 11), `${what} with channel: 100, fee 11, no tax`);
  }
  const before = (await call('GET', 'comfort/report')).html;
  await call('PUT', 'settings', { biz_small: '' });
  const after = (await call('GET', 'comfort/report')).html;
  await call('PUT', 'settings', { biz_small: '1' });
  ok(before === after, 'monthly report: the same amounts with and without "small business"');
  database((db) => db.prepare("UPDATE invoices SET due_date = date('now', '-30 days') WHERE id = ?").run(inv.id));
  const item = (await call('GET', 'invoices/reminder-list')).items.find((x) => x.id === inv.id);
  ok(item.total_due === 100, `reminder: 100 open (${item.total_due})`);
}

try {
  await call('POST', 'auth/setup', { name: 'test', password: crypto.randomBytes(9).toString('hex') });
  await invoiceSetup(call);
  const st = await call('GET', 'settings');
  const features = { ...st.ui.features, yearly_list: true, dunning: true, what_costs: true, quotation: true, sales_channels: true, per_person: true,
    api_keys: true, mcp: true, monthly_report: true, update_check: false };
  await call('PUT', 'settings', { ui: { ...st.ui, features }, biz_phone: '01234 5678' });
  await runParts(s, [yearNote, olderDocuments, oneTransfer, costsKnowNoTax, smallSales]);
} catch (err) { console.log('FEHLER', err.stack); process.exitCode = 1; }
await s.stop();
