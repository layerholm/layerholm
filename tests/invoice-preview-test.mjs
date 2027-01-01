// Preview of invoice, credit note and reminder: the same document as issuing makes, to the cent, without number, store or audit entry.
// Ten previews, then the next number without a gap; same rights and same refusals as issuing; also in the test mode.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, invoiceSetup, setFeatures, fontsMissing } from './helpers.mjs';

const S = await startServer();
const call = client(S.H);
/** A call that has to succeed. @param {string} m @param {string} p @param {any} [body] @returns {Promise<any>} */
async function must(m, p, body) {
  const r = await call(m, p, body);
  if (r.status >= 400) throw new Error(`${m} ${p}: ${r.status} ${r.body?.error}`);
  return r.body;
}
/** Every row of every table, without the sign-in's own bookkeeping and the notes of the backup the server makes at its start. @returns {string} */
function stored() {
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'), { readOnly: true });
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name <> 'sessions' ORDER BY name").all();
  const all = tables.map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}"${name === 'settings' ? " WHERE key NOT LIKE 'backup_%'" : ''}`).all()]);
  db.close();
  return JSON.stringify(all);
}
/** The answer of a POST as bytes. @param {string} p @param {any} body @returns {Promise<Buffer>} */
const bytes = async (p, body) => (await call.plain('POST', p, body)).buf;
/** How many slanted marks (their light red) the pages of a PDF carry. @param {Buffer} pdf @returns {number} */
function marks(pdf) {
  const raw = pdf.toString('latin1');
  let found = 0;
  for (const [, body] of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let text = body;
    try { text = zlib.inflateSync(Buffer.from(body, 'latin1')).toString('latin1'); } catch { /* not compressed: read as it is */ }
    found += text.split('0.96 0.66 0.66').length - 1;
  }
  return found;
}
/** Text of a PDF in one line (pdftotext), null without the program. @param {Buffer} pdf @returns {string|null} */
function pdfText(pdf) {
  const file = path.join(S.data, 'preview.pdf');
  fs.writeFileSync(file, pdf);
  const r = spawnSync('pdftotext', ['-enc', 'UTF-8', file, '-'], { encoding: 'utf8', timeout: 30_000 });
  fs.rmSync(file);
  return r.error ? null : r.stdout.replace(/\s+/g, ' ');
}
/** The fields both documents must agree on. @param {any} d @returns {string} */
const content = (d) => JSON.stringify([d.to, d.lines, d.net, d.tax, d.vat, d.total, d.tax_mode, d.small, d.small_amount, d.service_date, d.due_date, d.note, d.from]);

/** Sign in and prepare the data. @returns {Promise<any>} a project with customer, price with odd cents and a logo on the documents */
async function prepare() {
  await must('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await invoiceSetup(must);
  await setFeatures(call, { dunning: true });
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  await must('PUT', 'settings', { biz_logo: png });
  const customer = await must('POST', 'customers', { name: 'Erika Muster', street: 'Weg 2', zip: '54321', city: 'Ort' });
  return must('POST', 'projects', { name: 'Halter', customer_id: customer.id, price_agreed: 1234.57, quote_qty: 3, stage: 'delivered' });
}
/** Ten previews leave no trace, the issued invoice says the same and takes the first number. @param {any} project @param {boolean} test @returns {Promise<any>} */
async function invoice(project, test) {
  const body = { service_date: '2026-12-20', note: 'Danke', vat: '7' };
  const before = stored();
  let seen;
  for (let i = 0; i < 10; i++) seen = await must('POST', `invoices/preview/project/${project.id}`, body);
  ok(seen.preview && seen.no === 'Vorschau' && seen.id === undefined && !!seen.test === test && seen.from.logo.startsWith('data:image/png'), `Vorschau: ${seen.no}`);
  ok(stored() === before, 'Datenbank nach zehn Vorschauen unverändert (Nummern, Projekt, Zähler, Protokoll)');
  ok(!fs.existsSync(path.join(S.data, 'receipts')), 'kein Belegarchiv angelegt');
  if (!(await fontsMissing('PDF der Vorschau'))) {
    const pdf = await bytes(`invoices/preview/project/${project.id}?pdf=1`, body);
    ok(pdf.subarray(0, 4).toString() === '%PDF' && !pdf.includes('factur-x') && !pdf.includes('EmbeddedFile')
      && stored() === before, 'PDF ohne E-Rechnungsdaten, nichts gespeichert');
    ok(marks(pdf) === (test ? 2 : 1), `PDF: Vorschau-Markierung${test ? ' und Test-Markierung' : ''} (${marks(pdf)})`);
    const text = pdfText(pdf);
    ok(text === null || (/Angabe der Rechnungsnummer\./.test(text) && !/Rechnungsnummer Vorschau/.test(text)), 'PDF: der Überweisungssatz nennt keine Nummer');
  }
  const issued = await must('POST', `invoices/project/${project.id}`, body);
  const full = await must('GET', `invoices/${issued.id}`);
  ok(content(full) === content(seen), `ausgestellt gleich wie in der Vorschau: ${full.total} ${seen.total}`);
  ok(issued.no === (test ? 'TEST-' : '') + issued.no.replace('TEST-', '') && issued.no.endsWith('-001') && Math.round(full.total * 100) === 123457, `erste Nummer: ${issued.no}`);
  return issued;
}
/** Credit note and reminder the same way. @param {any} inv @returns {Promise<void>} */
async function followUps(inv) {
  const before = stored();
  const seen = await must('POST', `invoices/preview/credit-note/${inv.id}`, { amount: '10,01', reason: 'Nachlass' });
  ok(seen.no === 'Vorschau' && stored() === before, 'Gutschrift-Vorschau speichert nichts');
  const note = await must('POST', `invoices/${inv.id}/credit-note`, { amount: '10,01', reason: 'Nachlass' });
  const full = await must('GET', `invoices/${note.id}`);
  ok(content(full) === content(seen) && note.no.endsWith('-002'), `Gutschrift gleich, nächste Nummer ${note.no}`);
  if (await fontsMissing('Mahnung als PDF')) return;
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  db.prepare("UPDATE invoices SET due_date = '2020-01-01' WHERE id = ?").run(inv.id);
  db.close();
  const atRest = stored();
  const pdf = await bytes(`invoices/preview/reminder/${inv.id}`, {});
  ok(pdf.subarray(0, 4).toString() === '%PDF' && stored() === atRest, 'Mahnung-Vorschau als PDF, nichts gespeichert');
  await setFeatures(call, { invoicing: false });
  ok((await bytes(`invoices/preview/reminder/${inv.id}`, {})).subarray(0, 4).toString() === '%PDF', 'Angebot und Rechnung abgeschaltet: Mahnung-Vorschau wie das Mahnen');
  ok((await call('POST', `invoices/preview/credit-note/${inv.id}`, { amount: 1, reason: 'x' })).status === 404, 'abgeschaltet: keine Gutschrift-Vorschau');
  await setFeatures(call, { invoicing: true, dunning: false });
  ok((await call('POST', `invoices/preview/reminder/${inv.id}`, {})).status === 404, 'Mahnwesen aus: keine Mahnung-Vorschau');
  await setFeatures(call, { dunning: true });
}
/** Same refusals and rights as issuing. @returns {Promise<void>} */
async function refusals() {
  const bare = await must('POST', 'projects', { name: 'Groß', price_agreed: 300 });
  const issued = await call('POST', `invoices/project/${bare.id}`, {}), seen = await call('POST', `invoices/preview/project/${bare.id}`, {});
  ok(seen.status === 400 && seen.body.error === issued.body.error && /Anschrift/.test(seen.body.error), `fehlende Angaben wie beim Stellen: ${seen.body.error}`);
  const small = await must('POST', 'projects', { name: 'Klein', price_agreed: 20 });
  ok((await call('POST', `invoices/preview/project/${small.id}`, {})).status === 200, 'bis 250 € ohne Namen erlaubt');
  ok((await call('POST', 'invoices/preview/project/999999', {})).status === 404, 'unbekanntes Projekt 404');
  ok((await call('POST', 'invoices/preview/other/1', {})).status === 404, 'unbekannte Art 404');
}
/** A viewer and a workshop account get what issuing gives them. @param {number} invoiceId @returns {Promise<void>} */
async function rights(invoiceId) {
  const free = await must('POST', 'projects', { name: 'Recht', price_agreed: 20 });
  for (const userRole of ['view', 'workshop']) {
    const password = crypto.randomBytes(9).toString('hex');
    await must('POST', 'users', { name: userRole, password, role: userRole });
    const other = client(S.H);
    await other('POST', 'auth/login', { name: userRole, password });
    const seen = await other('POST', `invoices/preview/project/${free.id}`, {});
    const credit = await other('POST', `invoices/preview/credit-note/${invoiceId}`, { amount: 1, reason: 'x' });
    ok(seen.status === (userRole === 'view' ? 403 : 200) && credit.status === 403, `${userRole}: Rechnung ${seen.status}, Gutschrift ${credit.status}`);
  }
}

try {
  const project = await prepare();
  await must('POST', 'invoices/test-mode', { action: 'start' });
  await invoice(project, true);
  await must('POST', 'invoices/test-mode', { action: 'finish', confirm: true });
  const issued = await invoice(project, false);
  await followUps(issued);
  await refusals();
  await rights(issued.id);
} catch (err) {
  ok(false, `Fehler: ${err.stack}`);
} finally {
  await S.stop();
}
