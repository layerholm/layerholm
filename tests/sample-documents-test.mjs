// A document of a sample project says "Beispiel" everywhere it goes: in the app and in print, in the PDF, in the e-invoice, on the reminder and in the
// mail. A document of a real project carries no trace of it. Mails go to a fake mail server on 127.0.0.1.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ok, startServer, client, invoiceSetup, tempDir, fontsMissing, skip } from './helpers.mjs';
import { databaseOf } from './fresh-install.mjs';
import { mails, smtpConnection } from './fake-smtp.mjs';
import { loadScripts } from './unit/browser-source.mjs';
import { page } from './money-helpers.mjs';

const S = await startServer(), call = client(S.H, { strictMode: true }), db = databaseOf(S);
const smtp = net.createServer(smtpConnection);
await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
const work = tempDir('sample-docs-');
const MARK = 'Beispiel, keine echte Rechnung';
const PDF_TOOL = !spawnSync('pdftotext', ['-v'], { timeout: 30_000 }).error;
if (!PDF_TOOL) skip('pdftotext fehlt (apt install poppler-utils) – Vermerk in den PDFs ausgelassen');

/** File name and text of a PDF of the server ('' without pdftotext). @param {string} url */
async function pdf(url) {
  const answer = await fetch(`${S.B}${url}`, { headers: { cookie: call.jar.a } });
  const file = path.join(work, 'document.pdf');
  fs.writeFileSync(file, Buffer.from(await answer.arrayBuffer()));
  const text = PDF_TOOL ? spawnSync('pdftotext', ['-raw', '-enc', 'UTF-8', file, '-'], { encoding: 'utf8', timeout: 30_000 }).stdout ?? '' : '';
  return { name: String(answer.headers.get('content-disposition')), text: text.replace(/\s+/g, ' ') };
}
/** Text of a download. @param {string} url */
const textOf = async (url) => (await fetch(`${S.B}${url}`, { headers: { cookie: call.jar.a } })).text();
/** The print view as the page builds it. @param {any} d */
const printView = (d) => loadScripts(['invoice.js', 'invoice-print.js'], page({ today: () => '2027-01-01' })).invoiceReceiptHtml(d, true);
/** Does the text part of the last mail start with the mark? */
function lastMailSaysSample() {
  const data = mails.at(-1).data, part = /Content-Type: text\/plain[^\r\n]*\r\n(?:[^\r\n]+\r\n)*\r\n([\s\S]*?)\r\n--/.exec(data)?.[1] ?? '';
  return (/Content-Transfer-Encoding: base64/.test(data) ? Buffer.from(part, 'base64').toString('utf8') : part.replace(/=\r\n/g, '')).startsWith(MARK);
}
/** An issued and overdue invoice for the project. @param {number} projectId */
async function billed(projectId) {
  const invoice = await call('POST', `invoices/project/${projectId}`, {});
  db("UPDATE invoices SET due_date = date('now', '-30 days') WHERE id = ?", invoice.id);
  return invoice;
}

/** Every way out of one invoice and its reminder; `sample` says whether the mark belongs on them. */
async function documents(invoice, sample, who) {
  const doc = await call('GET', `invoices/${invoice.id}`), shown = printView(doc);
  ok((doc.sample === true) === sample && shown.includes(MARK) === sample, `${who}: the view and print say it: ${sample}`);
  const invoicePdf = await pdf(`invoices/${invoice.id}/pdf`);
  ok(invoicePdf.name.includes('BEISPIEL_') === sample && (!PDF_TOOL || invoicePdf.text.includes(MARK) === sample), `${who}: PDF (${invoicePdf.name})`);
  const xml = await textOf(`invoices/${invoice.id}/xml`), hybrid = await pdf(`invoices/${invoice.id}/pdf?zugferd=1`);
  ok(xml.includes('<') && xml.includes(MARK) === sample && (!PDF_TOOL || hybrid.text.includes(MARK) === sample), `${who}: XRechnung note and ZUGFeRD PDF`);
  const listed = (await call('GET', 'invoices/ledger')).list.find((r) => r.id === invoice.id);
  ok((listed.sample === true) === sample, `${who}: the invoice book knows it`);
  const reminder = await call('POST', `invoices/${invoice.id}/reminder`, { level: 1, fee: 0 });
  const item = (await call('GET', 'invoices/reminder-list')).items.find((x) => x.id === invoice.id);
  ok((item.sample === true) === sample, `${who}: the reminder list knows it`);
  const reminderPdf = await pdf(`invoices/reminder/${reminder.id}/pdf`);
  ok(reminderPdf.name.includes('BEISPIEL_') === sample && (!PDF_TOOL || reminderPdf.text.includes(MARK) === sample), `${who}: reminder PDF (${reminderPdf.name})`);
  for (const body of [{ invoice_id: invoice.id, format: 'pdf' }, { dunning_id: reminder.id }]) {
    await call('POST', 'mail/receipt', { ...body, to: 'kunde@example.org', subject: 'Post', text: 'Hallo' });
    ok(lastMailSaysSample() === sample, `${who}: mail ${Object.keys(body)[0]}`);
  }
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: 'sample-documents-1' });
  await call('POST', 'demo/seed', {});
  await invoiceSetup(call);
  await call('PUT', 'settings', { biz_phone: '0123 456789' });
  const { ui } = await call('GET', 'settings');
  await call('PUT', 'settings', { ui: { ...ui, features: { ...ui.features, email: true } } });
  await call('PUT', 'mail/config', { host: '127.0.0.1', port: smtp.address().port, secure: 'none', from: 'ich@example.org' });
  const customer = await call('POST', 'customers', { name: 'Kundin', street: 'Weg 1', zip: '12345', city: 'Ort', email: 'kunde@example.org' });
  // the sample project without an invoice of its own: the others come billed with the sample data
  const sampleProject = (await call('GET', 'projects')).find((p) => p.name === 'Weihnachtsdeko (Beispiel)');
  await call('PUT', `projects/${sampleProject.id}`, { name: sampleProject.name, customer_id: customer.id, price_agreed: 20 });
  const own = await call('POST', 'projects', { name: 'Halter' });
  await call('PUT', `projects/${own.id}`, { name: 'Halter', customer_id: customer.id, price_agreed: 20 });
  if (!(await fontsMissing('sample documents'))) {
    const sample = await billed(sampleProject.id), real = await billed(own.id);
    await documents(sample, true, 'sample');
    await documents(real, false, 'real');
    const quote = await call('POST', `invoices/quote/${sampleProject.id}`, {});
    ok(quote.sample === true && printView(quote).includes(MARK), 'a quote of a sample project says it too');
    const cancel = await call('POST', `invoices/${sample.id}/cancel`, { reason: 'Test', keep_fees: false });
    ok(cancel.sample === true, 'and its cancellation');
    ok(!('sample' in JSON.parse(db('SELECT data FROM invoices WHERE id = ?', real.id)[0].data)), 'a real invoice has no field for it at all');
  }
} catch (e) { ok(false, e.stack); } finally { smtp.close(); if (process.exitCode) console.log(S.log().slice(-2000)); await S.stop(); process.exit(process.exitCode || 0); }
