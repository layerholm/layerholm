// Cancellation and credit note, clicked in Edge up to the booking of the refund: invoice list, document window, „Gutschrift“ /
// „Stornieren“, the new document with the prefilled refund, „+ Rückzahlung eintragen“, „Zurücknehmen“. Every click is checked on
// the server AND on screen (375 and 1280 px, light and dark). EDGE_SHOTS=<folder> writes the pictures.
import crypto from 'node:crypto';
import { ok, startServer, client, invoiceSetup, waitUntil } from './helpers.mjs';
import { checkPage, edgeSession, requireEdge, shotOf } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const s = await startServer();
const call = client(s.H, { strictMode: true });
await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
await invoiceSetup(call);
const customer = await call('POST', 'customers', { name: 'Anna Alt', street: 'A 1', zip: '11111', city: 'Ort' });
let page, edge;

/** An unpaid invoice over `price` €. @param {string} name @param {number} price @returns {Promise<any>} */
async function newInvoice(name, price) {
  const p = await call('POST', 'projects', { name });
  await call('PUT', `projects/${p.id}`, { name, customer_id: customer.id, price_agreed: price, stage: 'delivered' });
  return call('POST', `invoices/project/${p.id}`, {});
}
/** A paid invoice. @param {string} name @param {number} price @returns {Promise<any>} */
async function paidInvoice(name, price) {
  const r = await newInvoice(name, price);
  await call('POST', `invoices/${r.id}/payment`, { amount: price });
  return call('GET', `invoices/${r.id}`);
}
/** Click the element (with this exact text, if given). @param {string} selector @param {string} [text] @returns {Promise<boolean>} */
const click = (selector, text) => page.inPage(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(selector)})]
  .find((e) => ${text === undefined} || e.textContent.trim() === ${JSON.stringify(text || '')}); if (el) el.click(); return !!el; })()`);
/** Condition: the open window shows the text. @param {string} text @returns {string} */
const modalSays = (text) => `document.querySelector('#modal').innerText.includes(${JSON.stringify(text)})`;
/** Fill a field of the open window. @param {string} name @param {string} value */
const fill = (name, value) => page.inPage(`document.querySelector('#modal [name="${name}"]').value = ${JSON.stringify(value)}`);
/** The print window of the new document, kept inside the page: its text is what would be printed. */
const printCatch = () => page.inPage(`(() => { window.__print = ''; window.open = () => ({ document: { write: (h) => { window.__print += h; }, close() {}, images: [],
  fonts: { ready: Promise.resolve() }, querySelectorAll: () => [] }, addEventListener() {}, focus() {}, print() {}, close() {}, setTimeout: (f) => f() }); })()`);
/** Open the invoice list and the window of this document. @param {any} d @param {string} tag */
async function openDocument(d, tag) {
  ok(await page.open('#invoices', `document.querySelector('[data-receipt="${d.id}"]')`), `${tag}: ${d.no} steht in der Liste`);
  await click(`[data-receipt="${d.id}"]`);
  ok(await page.waitFor(`document.querySelector('#receiptdialog-print') && ${modalSays(d.no)}`), `${tag}: Fenster zu ${d.no} offen`);
}
/** The one document of this kind that points to the invoice. @param {any} invoice @param {string} type @returns {Promise<any>} */
const followUp = async (invoice, type) => (await call('GET', `invoices/${invoice.id}`)).related?.find((/** @type {any} */ r) => r.type === type);

/**
 * Window of the refund document: prefilled amount, book it, check server and screen.
 * @param {{ tag: string, width: number, n: string }} screen
 * @param {any} doc
 * @param {string} amount
 * @param {string} what
 */
async function refund({ tag, width, n }, doc, amount, what) {
  await openDocument(doc, tag);
  const prefilled = await page.inPage("document.querySelector('#receiptdialog-payform [name=pay_amount]')?.value");
  ok(prefilled === amount, `${tag}: ${what}: Erstattung vorausgefüllt mit "${prefilled}", erwartet "${amount}"`);
  await checkPage(edge, tag, `${what} vor der Buchung`, width);
  await shotOf(edge, `${what}-prefilled-${n}`);
  ok(await click('#receiptdialog-pay', '+ Rückzahlung eintragen'), `${tag}: ${what}: Knopf „+ Rückzahlung eintragen“`);
  ok(await waitUntil(async () => (await call('GET', `invoices/${doc.id}`)).payments?.length === 1), `${tag}: ${what}: der Server führt die Rückzahlung`);
  const after = await call('GET', `invoices/${doc.id}`);
  ok(Math.abs(after.payments[0].amount) === Number(amount), `${tag}: ${what}: gebucht ${after.payments[0].amount}`);
  ok(await page.waitFor("document.querySelector('#modal [data-payrev]')"), `${tag}: ${what}: das Fenster zeigt die Buchung`);
  ok(await page.inPage("!document.querySelector('#receiptdialog-payform')"), `${tag}: ${what}: Zahlung in der Liste, kein Formular mehr`);
  await shotOf(edge, `${what}-booked-${n}`);
}

/**
 * Credit note over 20 € from the window of a paid invoice, then its refund.
 * @param {{ tag: string, width: number, n: string }} screen
 * @param {any} invoice
 */
async function credit(screen, invoice) {
  const { tag, width, n } = screen;
  await openDocument(invoice, tag);
  await printCatch();
  ok(await click('#receiptdialog-credit', '💶 Gutschrift'), `${tag}: Knopf „Gutschrift“`);
  ok(await page.waitFor("document.querySelector('#modal [name=reason]')"), `${tag}: Gutschrift: Fenster offen`);
  await fill('amount', '20');
  await fill('reason', 'Kratzer');
  await shotOf(edge, `credit-dialog-${n}`);
  await checkPage(edge, tag, 'Fenster Gutschrift', width);
  await click('#modal button[type=submit]', '💶 Gutschrift erstellen');
  ok(await waitUntil(async () => !!(await followUp(invoice, 'credit_note'))), `${tag}: Gutschrift: der Server hat sie angelegt`);
  const doc = await followUp(invoice, 'credit_note');
  ok(doc.total === 20, `${tag}: Gutschrift über ${doc.total}`);
  ok(await page.waitFor(`window.__print.includes(${JSON.stringify(doc.no)})`), `${tag}: Gutschrift: Druckansicht mit ${doc.no}`);
  await refund(screen, doc, '20', 'credit-note');
}

/**
 * Cancellation from the window of a paid invoice, then its refund.
 * @param {{ tag: string, width: number, n: string }} screen
 * @param {any} invoice
 * @returns {Promise<any>} the cancellation document
 */
async function cancel(screen, invoice) {
  const { tag, width, n } = screen;
  await openDocument(invoice, tag);
  await printCatch();
  ok(await click('#receiptdialog-cancel', '↩ Stornieren'), `${tag}: Knopf „Stornieren“`);
  ok(await page.waitFor(`document.querySelector('#modal [name=reason]') && ${modalSays('Der Kunde hat schon')}`), `${tag}: Storno: Fenster nennt die Zahlung`);
  await fill('reason', 'zurückgegeben');
  await shotOf(edge, `cancel-dialog-${n}`);
  await checkPage(edge, tag, 'Fenster Storno', width);
  await click('#modal button[type=submit]', '↩ Stornorechnung erstellen');
  ok(await waitUntil(async () => !!(await followUp(invoice, 'cancellation'))), `${tag}: Storno: der Server hat die Stornorechnung angelegt`);
  const doc = await followUp(invoice, 'cancellation');
  ok(await page.waitFor(`window.__print.includes(${JSON.stringify(doc.no)})`), `${tag}: Storno: Druckansicht mit ${doc.no}`);
  await refund(screen, doc, '50', 'cancellation');
  return doc;
}

/** Documents without anything to refund, and „Zurücknehmen“. @param {{ tag: string, width: number }} screen @param {any} invoice @param {any} voidDoc @param {number} nr */
async function afterwards({ tag, width }, invoice, voidDoc, nr) {
  // nothing paid, so nothing to refund: no form that could only be refused
  const unpaid = await newInvoice(`Ohne Zahlung ${nr}`, 30);
  const unpaidVoid = await call('POST', `invoices/${unpaid.id}/cancel`, { reason: 'Test' });
  await openDocument(await call('GET', `invoices/${unpaidVoid.id}`), tag);
  ok(await page.inPage("!document.querySelector('#receiptdialog-payform')"), `${tag}: Storno ohne Zahlung: kein Formular für eine Rückzahlung`);

  await openDocument(await call('GET', `invoices/${invoice.id}`), tag);
  ok(await page.inPage("!document.querySelector('#receiptdialog-cancel, #receiptdialog-credit')"),
    `${tag}: stornierte Rechnung: kein Storno, keine Gutschrift mehr`);

  await openDocument(voidDoc, tag);
  ok(await click('#modal [data-payrev]', 'Zurücknehmen'), `${tag}: „Zurücknehmen“ an der Rückzahlung`);
  ok(await page.waitFor("document.querySelector('#modal [name=reason]')"), `${tag}: Zurücknehmen: Fenster mit Grund`);
  await fill('reason', 'doppelt erfasst');
  await click('#modal button[type=submit]', 'Zurücknehmen');
  ok(await waitUntil(async () => (await call('GET', `invoices/${voidDoc.id}`)).payments.length === 2), `${tag}: Zurücknehmen: Gegenbuchung auf dem Server`);
  ok(await page.waitFor("document.querySelector('#receiptdialog-payform [name=pay_amount]')?.value === '50'"), `${tag}: Zurücknehmen: Erstattung wieder vorausgefüllt`);
  await checkPage(edge, tag, 'Belegfenster', width);
  await click('#modal button[type=submit]', 'Schließen');
}

await edgeSession('edge-refund-', s, call, async (helpers, connection) => {
  page = helpers;
  edge = connection;
  let nr = 0;
  await eachScreen(edge, async ({ tag, width, dark }) => {
    const screen = { tag, width, n: `${width}-${dark ? 'dark' : 'light'}` };
    nr += 1;
    await credit(screen, await paidInvoice(`Clip ${nr}`, 80));
    const invoice = await paidInvoice(`Kette ${nr}`, 50);
    await afterwards(screen, invoice, await cancel(screen, invoice), nr);
  });
});
