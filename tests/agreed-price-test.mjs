// One price everywhere: the offer (screen/print data, PDF, e-mail attachment) and the invoice take the price agreed for a project.
// The calculation the open window sends counts only while nothing is agreed, also when its price was changed and not saved yet.
// Board, customer overview and project list name the same price. Run: node tests/agreed-price-test.mjs
import net from 'node:net';
import crypto from 'node:crypto';
import { APP_URL, ok, startServer, client, invoiceSetup, setFeatures, fontsMissing } from './helpers.mjs';

const { extractText } = await import(`${APP_URL}/lib/billing/receipt-reader/pdf-text.js`);
const { openPdf } = await import(`${APP_URL}/lib/billing/receipt-reader/pdf-file.js`);
const mails = [];
const smtp = net.createServer((s) => {
  let buf = '', data = null;
  s.on('error', () => {});
  s.write('220 test\r\n');
  s.on('data', (d) => {
    buf += d.toString('latin1');
    for (let i; (i = buf.indexOf('\r\n')) >= 0;) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      if (data !== null && line !== '.') { data += `${line}\n`; continue; }
      if (data !== null) { mails.push(data); data = null; s.write('250 ok\r\n'); continue; }
      if (line === 'DATA') { data = ''; s.write('354 go\r\n'); } else s.write(line.startsWith('QUIT') ? '221 bye\r\n' : '250 ok\r\n');
    }
  });
});
await new Promise((resolve) => smtp.listen(0, '127.0.0.1', () => resolve(undefined)));

const S = await startServer();
const call = client(S.H, { strictMode: true });
/** "1.234,56" as it stands in a document. @param {number} v @returns {string} */
const euro = (v) => v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Text of a PDF without line breaks. @param {Buffer} pdf @returns {string} */
const textOf = (pdf) => extractText(openPdf(pdf)).replace(/\s+/g, ' ');
/** PDF attached to the last mail. @returns {Buffer} */
function attached() {
  const part = (mails.at(-1) || '').split('Content-Type: application/pdf')[1] || '';
  return Buffer.from((part.split('\n\n')[1] || '').split('--')[0].replace(/\n/g, ''), 'base64');
}

/** A project with a customer; with prints on request. @param {string} name @param {number|null} agreed @param {boolean} prints */
async function project(name, agreed, prints) {
  const p = await call('POST', 'projects', { name });
  await call('PUT', `projects/${p.id}`, { name, customer_id: customerId, stage: 'delivered', ...(agreed === null ? {} : { price_agreed: agreed }) });
  if (prints) await call('POST', 'prints', { name: `${name}-part`, project_id: p.id, items: [{ grams: 120, price_per_kg: 25 }] });
  return p.id;
}
let customerId = 0;

/** The offer on screen, as PDF and as mail attachment name the expected amount. @param {string} what @param {number} id @param {object} body @param {number} want */
async function offerShows(what, id, body, want) {
  const offer = await call('POST', `invoices/quote/${id}`, body);
  ok(offer.total === want, `${what}: offer ${offer.total} = ${want}`);
  if (await fontsMissing('offer PDF and mail attachment')) return;
  const pdf = (await call.plain('POST', `invoices/quote/${id}?pdf=1`, body)).buf;
  ok(textOf(pdf).includes(euro(want)), `${what}: PDF names ${euro(want)}`);
  await call('POST', 'mail/receipt', { project_id: id, offer: body, to: 'k@example.org', subject: 'Angebot', text: 'Hallo', html: '<p>x</p>', format: 'pdf' });
  ok(textOf(attached()).includes(euro(want)), `${what}: mail attachment names ${euro(want)}`);
}
/** The invoice of the project names the expected amount (data and PDF). @param {string} what @param {number} id @param {number} want */
async function invoiceShows(what, id, want) {
  const invoice = await call('POST', `invoices/project/${id}`, { service_date: new Date().toISOString().slice(0, 10) });
  ok(invoice.total === want, `${what}: invoice ${invoice.total} = ${want}`);
  if (await fontsMissing('invoice PDF')) return;
  const pdf = (await call.plain('GET', `invoices/${invoice.id}/pdf`)).buf;
  ok(textOf(pdf).includes(euro(want)), `${what}: invoice PDF names ${euro(want)}`);
}
/** Without any price: neither offer nor invoice, with a sentence that says what to do. @param {string} what @param {number} id */
async function refused(what, id) {
  const offer = await call.plain('POST', `invoices/quote/${id}`, {});
  const invoice = await call.plain('POST', `invoices/project/${id}`, { service_date: new Date().toISOString().slice(0, 10) });
  ok(offer.status === 400 && /Preis/.test(offer.body.error) && invoice.status === 400, `${what}: no price, no document (${offer.status}/${invoice.status})`);
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await invoiceSetup(call);
  await setFeatures(call, { customers: true, board: true, invoicing: true, email: true });
  await call('PUT', 'mail/config', { host: '127.0.0.1', port: smtp.address().port, secure: 'none', from: 'w@example.org' });
  customerId = (await call('POST', 'customers', { name: 'Anna Alt', street: 'A 1', zip: '11111', city: 'Ort', email: 'anna@example.org' })).id;
  const calculation = { total: 17.3, qty: 1, vat: 19 };
  for (const prints of [false, true]) {
    const tag = prints ? 'with prints' : 'without prints';
    const free = await project(`free ${tag}`, null, prints);
    await offerShows(`${tag}, nothing agreed`, free, calculation, 17.3);
    await refused(`${tag}, nothing agreed`, free);
    const zero = await project(`zero ${tag}`, 0, prints);
    await offerShows(`${tag}, price 0`, zero, calculation, 17.3);
    await refused(`${tag}, price 0`, zero);
    const agreed = await project(`agreed ${tag}`, 119, prints);
    await offerShows(`${tag}, agreed`, agreed, {}, 119);
    await offerShows(`${tag}, agreed, other calculation open`, agreed, calculation, 119);
    await invoiceShows(`${tag}, agreed`, agreed, 119);
  }
  // the price was typed but not saved: the documents name the saved one, after saving the new one
  const changed = await project('changed', 50, false);
  await offerShows('changed, not saved', changed, { total: 80, vat: 19 }, 50);
  await call('PUT', `projects/${changed}`, { name: 'changed', price_agreed: 80 });
  await offerShows('changed, saved', changed, { total: 50, vat: 19 }, 80);
  await invoiceShows('changed, saved', changed, 80);

  const cards = (await call('GET', 'sales/board')).projects;
  const card = cards.find((c) => c.name === 'changed');
  ok(card.price === 80 && cards.find((c) => c.name === 'zero with prints').price === null, `board: ${card.price}, nothing agreed = no price`);
  const listed = (await call('GET', 'projects')).find((p) => p.id === changed);
  ok(listed.price_agreed === 80, `project list carries the agreed price (${listed.price_agreed})`);
} catch (err) {
  ok(false, `Error: ${err.message}`);
  console.log(S.log().slice(-2000));
} finally {
  smtp.close();
  await S.stop();
}
