// What a document says about its e-invoice before the click is exactly what the download answers: one check on the server for both.
import crypto from 'node:crypto';
import { ok, startServer, client, invoiceSetup } from './helpers.mjs';

const S = await startServer();
const must = client(S.H, { strictMode: true });
/** Issue and compare the reasons with both downloads. @param {string} what @param {any} project @returns {Promise<any>} the issued document */
async function check(what, project) {
  const { id } = await must('POST', `invoices/project/${(await must('POST', 'projects', project)).id}`, {});
  const doc = await must('GET', `invoices/${id}`);
  for (const [form, path] of [['xrechnung', 'xml'], ['zugferd', 'cii']]) {
    const answer = await must.plain('GET', `invoices/${id}/${path}`);
    const said = doc.einvoice_why[form]?.message;
    ok(answer.status === 200 ? said === undefined : JSON.parse(answer.buf.toString()).error === said, `${what}, ${form}: ${answer.status} ${said ?? 'nichts fehlt'}`);
    ok(doc.einvoice_blocked.includes(form) === (answer.status !== 200), `${what}, ${form}: gesperrt wie beim Laden`);
  }
  return doc;
}

try {
  await must('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await invoiceSetup(must);
  await must('PUT', 'settings', { biz_email: 'rechnung@example.org', biz_phone: '01234 567' });
  const named = await check('Kleinbetrag mit Name ohne Anschrift', { name: 'A', quote_for: 'Nachbar Nils', price_agreed: 12 });
  ok(named.einvoice_why.zugferd.gaps.some((g) => g.startsWith('Anschrift des Kunden')), 'die fehlende Anschrift ist genannt');
  const bare = await check('Kleinbetrag ohne Kunde', { name: 'B', price_agreed: 12 });
  ok(bare.einvoice_why.zugferd.gaps.length === 0, 'ohne Kunde: keine Liste, nur der Satz');
  const card = await must('POST', 'customers', { name: 'Firma', street: 'Weg 2', zip: '54321', city: 'Ort' });
  const noMail = await check('Kunde ohne E-Mail', { name: 'C', customer_id: card.id, price_agreed: 500 });
  ok(noMail.einvoice_why.xrechnung && !noMail.einvoice_why.zugferd, 'nur die XRechnung verlangt die E-Mail');
  await must('PUT', `customers/${card.id}`, { name: 'Firma', street: 'Weg 2', zip: '54321', city: 'Ort', email: 'k@example.org' });
  const full = await check('alles da', { name: 'D', customer_id: card.id, price_agreed: 500 });
  ok(full.einvoice_blocked.length === 0, 'vollständig: beide Formen frei');
} catch (err) {
  ok(false, `Fehler: ${err.stack}`);
} finally {
  await S.stop();
}
