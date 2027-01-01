// „Rechnung ohne Projekt“ in Edge (headless, 127.0.0.1 only), made with the real buttons of „Neue Rechnung“: with „Kunden“ switched off the
// limit is said first and nothing is stored above it; the invoice hangs on a project of its own, which leaves the open ones; money in cents
// in project, invoice book, annual list and CSV of the book; cancel and issue again; closing the window keeps the entry open; test mode.
// Screens at 375 and 1280 px, light and dark. Without Edge: skipped.
import crypto from 'node:crypto';
import { waitUntil, ok, startServer, client, invoiceSetup, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession, userActions, runParts } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H, { strictMode: true });
let page;

const { run, click, type } = userActions(() => page);
/** Text of the open window. @returns {Promise<string>} */
const windowText = () => run("document.querySelector('#modal').textContent");
/** Switch features. @param {Record<string, boolean>} flags @returns {Promise<any>} */
const features = (flags) => setFeatures(call, flags);
/** Open „Neue Rechnung“. @returns {Promise<void>} */
async function newInvoice() {
  await page.open('#invoices', "!!document.querySelector('#ledger-new') && !!state.settings?.ui");
  await click('#ledger-new');
  ok(await page.waitFor("!!document.querySelector('#ledger-direct')"), 'Neue Rechnung: „Rechnung ohne Projekt“');
}
/** The short window, filled and sent. @param {Record<string, string>} fields @returns {Promise<void>} */
async function short(fields) {
  await click('#ledger-direct');
  ok(await page.waitFor("!!document.querySelector('#modal [name=price_agreed]')"), 'kurzes Fenster offen');
  for (const [name, value] of Object.entries(fields)) await type(`#modal [name=${name}]`, value);
  await click('#modal button[type=submit]');
}
/** Wait for „Rechnung stellen“ and send it. @param {string} what @returns {Promise<any>} the invoice row */
async function issue(what) {
  ok(await page.waitFor(`/Rechnung stellen: ${what}/.test(document.querySelector('#modal h2').textContent)`), `„Rechnung stellen“ für ${what}`);
  await run('window.open = () => null');
  await click('#modal button[type=submit]');
  await waitUntil(async () => (await rows()).some((r) => r.project === what));
  return (await rows()).find((r) => r.project === what);
}
/** Invoice book of this year. @returns {Promise<any[]>} */
const rows = async () => (await call('GET', 'invoices/ledger')).list;
/** The stored project. @param {string} name @returns {Promise<any>} */
const project = async (name) => (await call('GET', 'projects')).find((p) => p.name === name);
/** Cents, so that sums compare exactly. @param {number|string} euro @returns {number} */
const cents = (euro) => Math.round(Number(String(euro).replace(',', '.')) * 100);
/** Data lines of a CSV answer that carry the text. @param {string} path @param {string} text @returns {Promise<string[]>} */
async function csvLines(path, text) {
  return (await call.plain('GET', path)).text.split(/\r?\n/).filter((line) => line.includes(text));
}

/** „Kunden“ off: the limit is said first, above it nothing is stored, below it the name goes on the invoice. @returns {Promise<void>} */
async function withoutCustomers() {
  await features({ customers: false });
  await newInvoice();
  ok(/Ohne die Funktion „Kunden“.*250,00.€/.test(await windowText()), 'der Hinweis steht schon in „Neue Rechnung“');
  await click('#modal a[href^="#settings"]');
  ok(await page.waitFor("location.hash.startsWith('#settings') && !document.querySelector('#modal[open] [name=ledger_pick_q]')"),
    'der Link führt zu den Funktionen, das Fenster ist zu');
  await newInvoice();
  await short({ name: 'Zu teuer', price_agreed: '250,01' });
  ok(await run("!!document.querySelector('#modal [name=price_agreed]')") && !(await project('Zu teuer')), 'über 250 € bleibt das Fenster offen, nichts gespeichert');
  await type('#modal [name=name]', 'Klein');
  await type('#modal [name=quote_for]', 'Nachbar Nils');
  await type('#modal [name=price_agreed]', '250,00');
  await click('#modal button[type=submit]');
  const row = await issue('Klein');
  ok(row && cents(row.total) === 25000 && row.customer === 'Nachbar Nils', `250,00 € ohne „Kunden“, mit Namen (${row?.total}, ${row?.customer})`);
  await features({ customers: true });
}
/** A new customer, the invoice, and the same cents everywhere; cancel, then the entry is free for a new invoice. @returns {Promise<void>} */
async function withCustomer() {
  await newInvoice();
  ok(!/Ohne die Funktion „Kunden“/.test(await windowText()), 'mit „Kunden“ kein Hinweis');
  await short({ name: 'Schild', customer_id: 'new', cust_name: 'Erika Beispiel', cust_street: 'Weg 2', cust_zip: '12345', cust_city: 'Ort', price_agreed: '1.234,57' });
  const row = await issue('Schild');
  await waitUntil(async () => (await project('Schild')).closed === 1);
  const p = await project('Schild');
  ok(p.closed === 1 && p.stage === 'delivered' && p.show_board === 0 && p.invoice_no === row.no,
    `Projekt erledigt und nicht auf der Tafel (${p.closed} ${p.stage} ${p.show_board})`);
  ok(cents(p.price_agreed) === 123457 && cents(row.total) === 123457, `Preis und Rechnung 123457 Cent (${p.price_agreed}, ${row.total})`);
  await call('POST', `invoices/${row.id}/payment`, { amount: '1234,57' });
  const book = await csvLines('invoices/ledger.csv', row.no), year = await csvLines('sales/year.csv', row.no);
  ok(book.length === 1 && book[0].includes('1234,57'), `CSV des Buchs: ${book.join(' / ')}`);
  ok(year.length === 1 && year[0].includes('1234,57'), `Jahresliste genau einmal: ${year.join(' / ')}`);
  await call('POST', `invoices/${row.id}/cancel`, { reason: 'typo' });
  await newInvoice();
  ok(await page.waitFor(`!!document.querySelector('[data-ledgerproject="${p.id}"]:not([disabled])')`), 'nach dem Storno wieder wählbar');
}
/** Closing „Rechnung stellen“ keeps the entry open; in the test mode the entry stays open too. @returns {Promise<void>} */
async function staysOpen() {
  await newInvoice();
  await short({ name: 'Abgebrochen', price_agreed: '9,99' });
  await page.waitFor("/Rechnung stellen: Abgebrochen/.test(document.querySelector('#modal h2').textContent)");
  const p = await project('Abgebrochen');
  ok(!!p && !p.closed && !p.invoice_no, 'ohne Rechnung bleibt das Projekt offen');
  await call('POST', 'invoices/test-mode', { action: 'start' });
  await newInvoice();
  await short({ name: 'Probe', price_agreed: '5' });
  const row = await issue('Probe');
  ok(row.test === true && !(await project('Probe')).closed, 'Testmodus: Testrechnung, Projekt bleibt offen');
  await call('POST', 'invoices/test-mode', { action: 'finish', confirm: true });
}
/** The windows at both widths, light and dark, with and without customers. @returns {Promise<void>} */
async function screens(edge) {
  for (const customers of [true, false]) {
    await features({ customers });
    await eachScreen(edge, async ({ tag, width }) => {
      const file = `${tag.replace(/ /g, '-')}${customers ? '' : '-no-customers'}`;
      await newInvoice();
      await page.check(tag, 'Neue Rechnung', width);
      await page.shot(`neue-rechnung-${file}`);
      await click('#ledger-direct');
      await page.waitFor("!!document.querySelector('#modal [name=price_agreed]')");
      if (customers) await type('#modal [name=customer_id]', 'new');
      await page.check(tag, 'Rechnung ohne Projekt', width);
      await page.shot(`ohne-projekt-${file}`);
    });
  }
}

try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await invoiceSetup(call);
  await features({ yearly_list: true });
  await edgeSession('edge-direct-', S, call, async (p, edge) => {
    page = p;
    await runParts([staysOpen, withoutCustomers, withCustomer]);
    await screens(edge);
  });
} catch (e) {
  ok(false, `Fehler: ${e.stack}`);
  await S.stop();
}
