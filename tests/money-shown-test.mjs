// What people see of money and dates is what the server computed: a small business shows 0 % everywhere although rates are stored,
// the reminder window, list, mail and PDF name one total, texts and CSVs carry German dates and column names. The browser functions get
// the answers of the running server (producer and reader together). Mails go to a fake mail server on 127.0.0.1.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import vm from 'node:vm';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, invoiceSetup, tempDir, APP_URL, fontsMissing, skip } from './helpers.mjs';
import { mails, smtpConnection } from './fake-smtp.mjs';
import { unzipped } from './unzip.mjs';
import { loadScripts, source } from './unit/browser-source.mjs';
import { none, page, runParts } from './money-helpers.mjs';

const { moneyRulesScript } = await import(`${APP_URL}/lib/billing/money-rules.js`);
const s = await startServer();
const call = client(s.H, { strictMode: true });
const smtp = net.createServer(smtpConnection);
await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
const work = tempDir('money-shown-');
const DUMP = process.env.DUMP_PDF;
const PDF_TOOL = !spawnSync('pdftotext', ['-v'], { timeout: 30_000 }).error;
if (!PDF_TOOL) skip('pdftotext fehlt (apt install poppler-utils) – Beträge in den PDFs ausgelassen');
/** Can the text of a PDF not be read here (no font for the server or no pdftotext)? @param {string} what */
const pdfUnreadable = async (what) => !PDF_TOOL || fontsMissing(what);

/** Error message of a call, '' if it worked. @param {() => Promise<any>} fn */
const refused = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; /* the message is what the test judges */ } };
/** Raw answer of a GET as bytes. @param {string} url */
const bytes = async (url) => Buffer.from(await (await fetch(`${s.B}${url}`, { headers: { cookie: call.jar.a } })).arrayBuffer());
/** Text of a PDF (pdftotext); '' without the program. @param {Buffer} buf @param {string} name */
function pdfText(buf, name) {
  const file = path.join(work, `${name}.pdf`);
  fs.writeFileSync(file, buf);
  if (DUMP) fs.copyFileSync(file, path.join(DUMP, `${name}.pdf`));
  return spawnSync('pdftotext', ['-layout', '-enc', 'UTF-8', file, '-'], { encoding: 'utf8', timeout: 30_000 }).stdout ?? '';
}
/** PDF text of a document of the server. @param {string} url @param {string} name */
const serverPdf = async (url, name) => pdfText(await bytes(url), name);
/** Ruled lines of a PDF that run through a line of text (baseline − 2 pt … baseline + 7 pt), read from its content streams. @param {Buffer} pdf */
function struckTexts(pdf) {
  const struck = [];
  for (const [, packed] of pdf.toString('latin1').matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let content;
    try { content = zlib.inflateSync(Buffer.from(packed, 'latin1')).toString('latin1'); } catch { continue; /* fonts and images */ }
    const rules = [...content.matchAll(/([\d.]+) ([\d.]+) m [\d.]+ \2 l S/g)].map((m) => Number(m[2]));
    for (const [, , y] of content.matchAll(/Tf ([\d.]+) ([\d.]+) Td/g)) struck.push(...rules.filter((r) => r > Number(y) - 2 && r < Number(y) + 7));
  }
  return struck;
}
/** Attachments of a sent mail as name → content. @param {{ data: string }} mail */
function attachments(mail) {
  const found = {};
  for (const [, name, body] of mail.data.matchAll(/filename="([^"]+)"\r\n(?:[^\r\n]+\r\n)*\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/g)) found[name] = Buffer.from(body, 'base64');
  return found;
}
/** Text part of a sent mail. @param {{ data: string }} mail */
const mailText = (mail) => {
  const part = /Content-Type: text\/plain[^\r\n]*\r\n(?:[^\r\n]+\r\n)*\r\n([\s\S]*?)\r\n--/.exec(mail.data)?.[1] ?? '';
  return /Content-Transfer-Encoding: base64/.test(mail.data) ? Buffer.from(part, 'base64').toString('utf8') : part;
};

/** The calculation as the page runs it, for the server answer q and the fields of the project. @param {any} q @param {Record<string, string>} fields @param {object} settings */
function calculation(q, fields, settings) {
  const basics = source('basics.js');
  /** A top-level block of basics.js. @param {string} start @param {string} end */
  const cut = (start, end) => basics.slice(basics.indexOf(start), basics.indexOf(end, basics.indexOf(start)) + end.length);
  const ctx = vm.createContext(page({ featSlim: () => false, state: { settings } }));
  const small = source('feature-switches.js').split('\n').find((l) => l.startsWith('const featSmallBusiness'));
  vm.runInContext(`${moneyRulesScript()}\n${cut('function readNumberText(', '\n}\n')}\n${cut('const typedNumber = ', '\n};\n')}\n${small}`, ctx);
  for (const file of ['sales-channels.js', 'projects.js']) vm.runInContext(source(file), ctx);
  const elements = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { value: v }]));
  const [calc, field] = vm.runInContext('[projectQuoteCalculate, projectQuoteSalesFields]', ctx);
  return { result: calc(q, { elements }), fieldHtml: field({ quote_vat: 19 }, false) };
}

/** Turn an invoice overdue. @param {number} id */
function overdue(id) {
  const own = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  own.prepare("UPDATE invoices SET due_date = date('now', ?) WHERE id = ?").run('-30 days', id);
  own.close();
}
/** A project with an agreed price for this customer. @param {string} name @param {number} customerId @param {number|null} price */
async function project(name, customerId, price) {
  const p = await call('POST', 'projects', { name });
  await call('PUT', `projects/${p.id}`, { name, customer_id: customerId, ...(price === null ? {} : { price_agreed: price }) });
  return p.id;
}
/** A customer with an address and a mail address. */
const customer = (name, extra) => call('POST', 'customers', { name, street: 'Weg 1', zip: '12345', city: 'Ort', email: 'kunde@example.org', ...extra });

/** Every place that uses a tax rate, with 19 % stored on project, customer and setting. */
async function smallBusinessCases() {
  const c = await customer('Anna Beispiel', { vat_pct: 19 });
  const old = await call('POST', `invoices/project/${await project('Vor der Umstellung', c.id, 119)}`, { service_date: '2026-11-20' });
  ok(old.vat === 19 && old.tax === 19, 'before the switch: invoice with 19 %');
  const oldSecond = await call('POST', `invoices/project/${await project('Vor der Umstellung 2', c.id, 119)}`, { service_date: '2026-11-20' });
  await call('PUT', 'settings', { biz_small: '1' });
  const pid = await project('Halter', c.id, null);
  await call('PUT', `projects/${pid}`, { name: 'Halter', quote_vat: 19 });
  const q = await call('GET', `projectquote/${pid}`);
  ok(q.defaults.vat_pct === 0, `calculation: default rate 0 (${q.defaults.vat_pct})`);
  const tax = await call('GET', `invoices/tax-mode/${pid}`);
  ok(tax.vat === 0 && tax.calc_vat === 0 && tax.net_hint === null, `issue window: 0 % (${tax.vat}/${tax.calc_vat}/${tax.net_hint})`);
  const fields = { quote_labor_h: '5', quote_rate: '20', quote_vat: '19', quote_qty: '1', margin_pct: '30' };
  const settings = await call('GET', 'settings');
  const page19 = calculation(q, fields, settings), pageOff = calculation(q, fields, { ...settings, biz_small: '' });
  ok(page19.result.vat === 0 && page19.result.gross === 130, `page: stored 19 % not added (${page19.result.vat}, ${page19.result.gross})`);
  ok(/type="hidden" name="quote_vat" value="19"/.test(page19.fieldHtml) && !page19.fieldHtml.includes('MwSt.'), 'page: rate field hidden, stored value kept');
  ok(pageOff.result.gross === 154.7, `page: switched off, the stored 19 % counts again (${pageOff.result.gross})`);
  hiddenFields(settings);
  await offerCases(pid, c);
  await documentCases(pid, c, [old, oldSecond]);
}

/** The rate fields of the customer card and the cost settings are hidden and keep the stored value. @param {Record<string, any>} settings */
function hiddenFields(settings) {
  const view = loadScripts(['feature-switches.js', 'sales.js'], page({ state: { settings }, settingsNum: (name) => `<input name="${name}">`,
    taxRateText: String, taxRateOptionsHtml: () => '' }));
  const card = view.salesCustomerVatHtml({ vat_pct: 19 }), costs = view.settingsVatFieldHtml ?? vm.runInContext('settingsVatFieldHtml', view);
  ok(card === '<input type="hidden" name="vat_pct" value="19">', `customer card: rate hidden, kept (${card})`);
  ok(costs({ quote_vat_pct: 19 }) === '<input type="hidden" name="quote_vat_pct" value="19">', 'cost settings: rate hidden, kept');
}

/** Offer as answer, PDF, mail; a page that still sends a price with VAT gets it taken out. */
async function offerCases(pid, c) {
  const stale = await call('POST', `invoices/quote/${pid}`, { total: 154.7, vat: 19 });
  ok(stale.vat === 0 && stale.total === 130 && stale.tax === 0, `offer from a page that still adds 19 %: ${stale.total}`);
  await call('PUT', `projects/${pid}`, { name: 'Halter', price_agreed: 130 });
  const offer = await call('POST', `invoices/quote/${pid}`, {});
  ok(offer.vat === 0 && offer.total === 130, 'offer with agreed price: 130 without VAT');
  const view = loadScripts(['invoice.js', 'invoice-print.js'], page({ today: () => '2027-01-01' })).invoiceReceiptHtml(offer, true);
  ok(view.includes('§ 19 UStG') && !/19 %/.test(view) && view.includes('130,00 €'), 'offer print view / mail body without 19 %');
  mails.length = 0;
  await call('POST', 'mail/receipt', { project_id: pid, to: c.email, subject: 'Angebot', text: 'Hallo', html: view, format: 'pdf', label: 'Angebot' });
  const files = attachments(mails[0]);
  ok(Object.keys(files).length === 1 && mailText(mails[0]).startsWith('Hallo'), `offer mail: one attachment (${Object.keys(files)})`);
  if (await pdfUnreadable('offer PDF')) return;
  const text = pdfText(Object.values(files)[0], 'offer-small');
  ok(text.includes('130,00') && !/19 ?%/.test(text) && text.includes('§ 19 UStG'), 'offer PDF in the mail without 19 %');
}

/** Invoice, e-invoices, credit note, cancellation, lists; documents from before the switch keep their rate. */
async function documentCases(pid, c, [old, oldSecond]) {
  const inv = await call('POST', `invoices/project/${pid}`, { service_date: '2026-11-20', vat: 19 });
  ok(inv.vat === 0 && inv.tax === 0 && inv.total === 130 && inv.tax_mode === 'E', `invoice: 0 % (${inv.vat}, ${inv.tax})`);
  const xml = (await bytes(`invoices/${inv.id}/xml`)).toString('utf8'), cii = (await bytes(`invoices/${inv.id}/cii`)).toString('utf8');
  ok(!/>19(\.00)?</.test(xml + cii) && /<cbc:ID>E<\/cbc:ID>/.test(xml), 'XRechnung and ZUGFeRD data: category E, no 19 %');
  ok(xml.includes(`Zahlbar bis ${inv.due_date.split('-').reverse().join('.')} ohne Abzug.`) && !cii.includes(`bis ${inv.due_date} `), 'payment terms with a German date');
  const pdfs = !(await pdfUnreadable('invoice PDFs'));
  if (pdfs) {
    for (const [url, name] of [[`invoices/${inv.id}/pdf`, 'invoice-small'], [`invoices/${inv.id}/pdf?zugferd=1`, 'zugferd-small']]) {
      ok(!/19 ?%/.test(await serverPdf(url, name)), `${name}: no 19 %`);
    }
  }
  mails.length = 0;
  await call('POST', 'mail/receipt', { invoice_id: inv.id, to: c.email, subject: 'Rechnung', text: 'Anbei', format: 'xrechnung' });
  const files = attachments(mails[0]);
  ok(Object.values(files)[0]?.toString('utf8').includes(`<cbc:ID>${inv.no}</cbc:ID>`), 'invoice mail: XRechnung of this invoice attached');
  const credit = await call('POST', `invoices/${inv.id}/credit-note`, { amount: 30, reason: 'Kratzer' });
  const voided = await call('POST', `invoices/${inv.id}/cancel`, { reason: 'Zurück' });
  ok(credit.tax === 0 && credit.vat === 0 && voided.tax === 0 && voided.vat === 0, 'credit note and cancellation: 0 %');
  await frozenCases(old, oldSecond, pdfs);
  await listCases(c);
}

/** Documents from before the switch keep 19 %, also their credit note and cancellation. */
async function frozenCases(old, oldSecond, pdfs) {
  const credit = await call('POST', `invoices/${old.id}/credit-note`, { amount: 11.9, reason: 'Kratzer' });
  const voided = await call('POST', `invoices/${oldSecond.id}/cancel`, { reason: 'Zurück' });
  ok(credit.vat === 19 && credit.tax === 1.9 && voided.vat === 19 && voided.tax === 19, 'old invoice: credit note and cancellation keep 19 %');
  if (pdfs) ok(/19 % Umsatzsteuer/.test(await serverPdf(`invoices/${old.id}/pdf`, 'old-19')), 'old invoice PDF still shows 19 %');
}

/** Annual list (order without an invoice), ledger CSV, "what does it cost"; the stored rates are still there. */
async function listCases(c) {
  const loose = await project('Bar bezahlt', c.id, 50);
  await call('PUT', `projects/${loose}`, { name: 'Bar bezahlt', quote_vat: 19, paid: true });
  const year = (await bytes(`sales/year.csv?year=${new Date().getFullYear()}`)).toString('utf8');
  const row = year.split('\r\n').find((l) => l.includes('Bar bezahlt')) ?? '';
  ok(/^"?\d\d\.\d\d\.\d{4}/.test(row) && row.endsWith(';50,00;0,00'), `annual list: German date, 0 VAT (${row})`);
  const ledger = (await bytes('invoices/ledger.csv')).toString('utf8');
  ok(!/\d{4}-\d\d-\d\d/.test(ledger), 'ledger CSV without machine dates');
  const what = await call('POST', 'what-costs', { grams: 100, seconds: 3600 });
  ok(!/MwSt|vat/i.test(JSON.stringify(what)), 'what does it cost: knows no tax rate');
  const settings = await call('GET', 'settings');
  const stored = (await call('GET', 'projects')).find((p) => p.name === 'Bar bezahlt').quote_vat;
  ok(settings.quote_vat_pct === 19 && stored === 19, 'stored rates stay');
}

/** Two dunning steps with a fee each, for an authority (flat rate) and a private customer: window, list, mail and PDF name one total. */
async function reminderCases() {
  await call('PUT', 'settings', { biz_small: '', dun_fees: [0, 3, 2] });
  for (const [name, type, price, fees, total] of [['Amt Musterstadt', 'authority', 250, [0, 40, 0], 290], ['Bert Privat', 'private', 80, [0, 3, 2], 85]]) {
    const c = await customer(name, { customer_type: type });
    const inv = await call('POST', `invoices/project/${await project(`Auftrag ${type}`, c.id, price)}`, { service_date: '2026-11-20' });
    overdue(inv.id);
    let done;
    for (const [i, fee] of fees.entries()) done = await call('POST', `invoices/${inv.id}/reminder`, { level: i + 1, fee });
    await reminderShown(inv, c, done, total);
  }
}

/** The answers of the server in the browser functions, the mail and the PDF. */
async function reminderShown(inv, c, done, total) {
  const euro = `${total},00 €`;
  const list = (await call('GET', 'invoices/reminder-list')).items.find((x) => x.id === inv.id);
  const sent = (await call('GET', 'invoices/reminders')).filter((x) => x.invoice_id === inv.id)[0];
  ok(done.total_due === total && list.total_due === total && sent.total_due === total, `server: ${total} in create, to-do list, sent list`);
  const shown = [];
  const view = loadScripts(['reminder.js'], page({ formOpenModal: (o) => shown.push(o), today: () => '2027-01-01', invoiceReceiptDownload: none, formModal: {},
    setTimeout: none }));
  view.dunningDoneDialog(done, list);
  view.dunningMailDialog(done, list);
  ok(shown[0].body.includes(`Offener Betrag ${euro}`), `window after dunning: ${euro}`);
  ok(view.dunningRowHtml(list).includes(euro) && view.dunningSentRowHtml(sent).includes(euro), `lists: ${euro}`);
  ok(view.dunningDialogBodyHtml({ levels: [], config: { payDays: 7, fees: [] }, texts: {} }, list, 3).includes(`offen <b>${euro}`), `next reminder window: ${euro}`);
  const text = /<textarea[^>]*>([\s\S]*?)<\/textarea>/.exec(shown[1].body)[1];
  mails.length = 0;
  await call('POST', 'mail/receipt', { dunning_id: done.id, to: c.email, subject: 'Mahnung', text });
  ok(mailText(mails[0]).replace(/\r\n/g, '\n').includes(`Offen sind ${euro}`), `mail text: ${euro}`);
  if (!(await pdfUnreadable('reminder PDF'))) await reminderPdfs(done, total);
  const before = (await call('GET', 'invoices/ledger')).sums.fees_paid;
  await call('POST', `invoices/${inv.id}/payment`, { amount: total });
  const fees = (await call('GET', 'invoices/ledger')).sums.fees_paid - before;
  ok(fees === total - done.open_amount, `book: paid fees are named beside "bezahlt" (${fees})`);
}

/** The PDF attached to the last mail and the downloaded one. */
async function reminderPdfs(done, total) {
  const euro = `${total},00 €`;
  const struck = struckTexts(Object.values(attachments(mails[0]))[0]);
  ok(!struck.length, `no table line runs through a text (${struck.length})`);
  ok(pdfText(Object.values(attachments(mails[0]))[0], `reminder-${total}`).includes(`${total},00`), `attached PDF: ${euro}`);
  ok((await serverPdf(`invoices/reminder/${done.id}/pdf`, `download-${total}`)).includes(`${total},00`), `downloaded PDF: ${euro}`);
}

/** Reversal note, impossible days, overpayment, test reminder before the due date. */
async function textCases() {
  const c = await customer('Carla Kunde', {});
  const inv = await call('POST', `invoices/project/${await project('Notes', c.id, 100)}`, { service_date: '2026-11-20' });
  const [paid] = await call('POST', `invoices/${inv.id}/payment`, { amount: 10, date: '2026-01-05' });
  const after = await call('POST', `invoices/payment/${paid.id}`, { reason: 'Test' });
  ok(after.at(-1).note === 'Zurückgenommen: Zahlung vom 05.01.2026, Test', `reversal note with a German date (${after.at(-1).note})`);
  for (const [url, body, field] of [[`invoices/${inv.id}/payment`, { amount: 1, date: '2026-02-30' }, 'Zahlungsdatum'],
    [`invoices/payment/${paid.id}`, { date: '2026-02-30' }, 'Datum der Gegenbuchung']]) {
    const message = await refused(() => call('POST', url, body));
    ok(!/außerhalb/.test(message) && (message.includes(`Ungültiges Datum in „${field}“`) || /zurückgenommen/.test(message)), `no such day: ${message}`);
  }
  const p2 = await project('Falscher Tag', c.id, 10);
  const day = await refused(() => call('POST', `invoices/project/${p2}`, { service_date: '2026-02-30' }));
  ok(day.includes('Ungültiges Datum in „Leistungsdatum“') && !day.includes('außerhalb'), `service date: ${day}`);
  const far = await refused(() => call('POST', `invoices/project/${p2}`, { service_date: '1980-01-01' }));
  ok(far.includes('außerhalb von 1990'), `a real day outside the limits keeps the range message (${far})`);
  const over = await refused(() => call('POST', `invoices/${inv.id}/payment`, { amount: 500 }));
  ok(/Offen sind nur noch 100,00 €\. Buch diesen Betrag\. Den Rest zahlst du zurück/.test(over), `overpayment says what to do (${over})`);
}

/** Notes and notices the app writes itself name days as people read them. */
async function writtenDates() {
  const about = (await bytes('comfort/all.zip'));
  ok(/alle Daten vom \d\d\.\d\d\.\d{4}/.test(unzipped(about)), 'data export: README');
  const expense = await call('POST', 'expenses', { date: '2026-12-03', category: 'Kleinteile', description: 'M3', price: 5 });
  const { part_id } = await call('POST', 'parts/from-expense', { expense_id: expense.id, qty: 10 });
  const part = JSON.stringify(await call('GET', 'parts'));
  const second = await call('POST', 'expenses', { date: '2026-12-03', category: 'Kleinteile', description: 'M3 again', price: 1 });
  await call('POST', 'parts/from-expense', { expense_id: second.id, part_id, qty: 1 });
  const log = JSON.stringify(await call('GET', `parts/${part_id}/log`));
  ok(part.includes('03.12.2026') && log.includes('gekauft 03.12.2026'), 'small parts: note and history of a purchase');
  /** A new spool with 100 g left. */
  const spool = () => call('POST', 'spools', { manufacturer: 'A', material: 'PLA', color: 'Rot', price: 20, weight_g: 1000, status: 'opened', remaining_g: 100 });
  const target = await spool(), sourceSpool = await spool();
  await call('POST', 'partial-spools', { target_id: target.id, source_ids: [sourceSpool.id] });
  const notes = (await call('GET', 'spools')).find((x) => x.id === sourceSpool.id).notes;
  ok(/umgespult \(\d\d\.\d\d\.\d{4}\)/.test(notes), `rewind note (${notes})`);
  const imported = await call('POST', 'import?force=1', { consumption: [{ date: '2026-01-07', manufacturer: 'Nirgends', material: 'PETG' }] });
  ok(imported.warnings[0]?.includes('07.01.2026'), `import warning (${imported.warnings[0]})`);
  await updateAndDateFields();
}

/** The update state and the two ways a date without a day is refused. */
async function updateAndDateFields() {
  const { createUpdateCheck } = await import(`${APP_URL}/lib/core/update-check.js`);
  const state = createUpdateCheck({ repo: 'https://github.com/o/r', version: '2026.01.01', an: () => true, load: () => ({ checked_at: '2026-12-02T10:00:00Z' }),
    save: none, report: none }).state();
  ok(state.text.includes('Geprüft am 02.12.2026.'), `update state (${state.text})`);
  const printer = await call('POST', 'printers', { name: 'P1' });
  const wrong = await refused(() => call('PUT', `purchase-receipts/printer/${printer.id}`, { purchase_date: '2026-02-30', price: 100 }));
  const { cleanExtra } = await import(`${APP_URL}/lib/core/extra-fields.js`);
  let extra = '';
  try { cleanExtra([{ key: 'd', label: 'Geprüft', type: 'date', on: 'spool' }], 'spool', { d: '2026-02-30' }); } catch (e) { extra = e.message; }
  ok(extra.includes('Ungültiges Datum') && !extra.includes('außerhalb'), `own date field (${extra})`);
  ok(wrong.includes('Ungültiges Datum') && !wrong.includes('außerhalb'), `purchase date (${wrong})`);
}

/** The archive CSVs and the test reminder before the due date. */
async function archiveAndTestCases() {
  const { ORDERS_FILE, CUSTOMERS_FILE } = await import(`${APP_URL}/lib/util/user-file-names.js`);
  const { createCustomersStates } = await import(`${APP_URL}/lib/billing/receipt-archive-customers.js`);
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  db.prepare("UPDATE projects SET stage = 'delivered', due_date = '2026-03-04' WHERE name = 'Notes'").run();
  const written = {};
  /** Keeps the file the archive would write. */
  const writeNew = async (_a, _d, name, buf) => { written[name] = String(buf); };
  const states = createCustomersStates({ db, net: { list: async () => [], ensureDir: none, writeNew },
    getSettings: () => ({}), cfg: () => ({ customers: {} }), access: () => ({}), needAccess: () => ({}), offsite: { access: () => ({}) }, setKey: none,
    invoiceMod: { bookCsv: () => '' }, setStatus: none, sendAlert: none, serial: (fn) => fn() });
  await states.saveCustomers();
  db.close();
  const orders = written[ORDERS_FILE] ?? '', customers = written[CUSTOMERS_FILE] ?? '';
  ok(/;Abgeholt \/ verschickt;/.test(orders) && !/;(delivered|request|printing|finished|quote);/.test(orders), 'archive: column names, not stored values');
  ok(orders.includes('04.03.2026') && !/\d{4}-\d\d-\d\d/.test(orders + customers), 'archive CSVs with German dates');
}

/** A test invoice may be dunned before it is due: then the date is not "since". */
async function testModeCase() {
  // the test mode can only be started before the first real invoice: a fresh instance
  const t = await startServer();
  const call = client(t.H, { strictMode: true });
  await call('POST', 'auth/setup', { name: 'test', password: crypto.randomBytes(9).toString('hex') });
  await invoiceSetup(call);
  const st = await call('GET', 'settings');
  await call('PUT', 'settings', { biz_phone: '01234 5678', ui: { ...st.ui, features: { ...st.ui.features, dunning: true } } });
  await call('POST', 'invoices/test-mode', { action: 'start' });
  const c = await call('POST', 'customers', { name: 'Test Kunde', street: 'Weg 1', zip: '12345', city: 'Ort' });
  const p = await call('POST', 'projects', { name: 'Probe' });
  await call('PUT', `projects/${p.id}`, { name: 'Probe', customer_id: c.id, price_agreed: 20 });
  const inv = await call('POST', `invoices/project/${p.id}`, { service_date: '2026-11-20' });
  const done = await call('POST', `invoices/${inv.id}/reminder`, {});
  const item = (await call('GET', 'invoices/reminder-list')).items.find((x) => x.id === inv.id);
  const view = loadScripts(['reminder.js'], page({ today: () => new Date().toISOString().slice(0, 10) }));
  const row = view.dunningRowHtml(item);
  ok(row.includes('fällig am') && !row.includes('Tage überfällig'), 'list: due date ahead is not "overdue since"');
  if (!(await pdfUnreadable('test reminder PDF'))) {
    const pdf = await fetch(`${t.B}invoices/reminder/${done.id}/pdf`, { headers: { cookie: call.jar.a } });
    const text = pdfText(Buffer.from(await pdf.arrayBuffer()), 'test-reminder');
    ok(text.includes('fällig am') && !text.includes('fällig seit'), 'PDF: "fällig am" for a date ahead');
  }
  await t.stop();
}

/** The questions of the page and the amount box without a price. */
function pageCases() {
  const texts = loadScripts(['invoice-settings.js'], page({}));
  ok(texts.invoiceTplFill('{betrag}', { total: 12 }) === '12,00 €', 'the text block {betrag} is filled');
  const asked = [];
  /** Records the question and says no. */
  const confirm = (t) => { asked.push(t); return false; };
  const view = loadScripts(['invoice.js', 'invoice-settings.js'], page({ today: () => '2026-12-25', confirm }));
  ok(view.invoiceServiceDateConfirmed('2026-01-01') && view.invoicePaymentDateConfirmed('2026-10-01', '2026-12-25') && !asked.length, 'near dates: no question');
  ok(view.invoicePaymentDateConfirmed('2019-01-01', '') && !asked.length, 'a refund is not asked about');
  ok(!view.invoiceServiceDateConfirmed('2035-01-01') && !view.invoiceServiceDateConfirmed('1990-01-01') && asked.length === 2, 'service date far off: asked once each');
  ok(asked[0].includes('nach dem Rechnungsdatum') && asked[1].includes('vor dem Rechnungsdatum'), 'the question says before or after');
  ok(!view.invoicePaymentDateConfirmed('2019-01-01', '2026-12-25') && asked[2].includes('90 Tage') && asked[2].includes('2019'), 'payment long before the invoice: asked');
  const empty = view.invoiceIssueAmountHtml({ price_agreed: null }, false), priced = view.invoiceIssueAmountHtml({ price_agreed: 5 }, false);
  ok(!empty.includes('<span') && !empty.includes('Storno') && priced.includes('<span id="is-kind">') && priced.includes('Storno'),
    'no price: no kind of amount, no lock sentence');
}

try {
  await call('POST', 'auth/setup', { name: 'test', password: crypto.randomBytes(9).toString('hex') });
  await invoiceSetup(call);
  await call('PUT', 'settings', { biz_phone: '01234 5678' });
  const st = await call('GET', 'settings');
  const features = { ...st.ui.features, yearly_list: true, email: true, dunning: true, what_costs: true, quotation: true, sales_channels: true, small_parts: true,
    purchase_receipts: true, partial_spools: true, update_check: false };
  await call('PUT', 'settings', { ui: { ...st.ui, features } });
  await call('PUT', 'mail/config', { host: '127.0.0.1', port: smtp.address().port, secure: 'none', from: 'werkstatt@example.org' });
  await runParts(s, [smallBusinessCases, reminderCases, textCases, writtenDates, archiveAndTestCases, pageCases, testModeCase]);
} catch (err) { console.log('FEHLER', err.stack); process.exitCode = 1; }
smtp.close();
await s.stop();
