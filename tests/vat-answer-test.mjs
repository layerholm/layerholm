// Tax rate for „Ich verkaufe“ on the server: the factory default 0 counts as never answered, a rate, small business or a rate set back to 0
// count as answered. Unanswered, no offer goes out at 0 %, the quote text is marked and the invoice details show a notice.
import crypto from 'node:crypto';
import { ok, startServer, client, invoiceSetup } from './helpers.mjs';

const S = await startServer();
const call = client(S.H, { strictMode: true });
/** The settings as the browser gets them. @returns {Promise<any>} */
const settings = () => call('GET', 'settings');
/** The notice of the invoice details about the rate. @returns {Promise<boolean>} */
const hinted = async () => (await call('GET', 'invoices/check')).hints.some((h) => /noch keinen Steuersatz/.test(h));

try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await invoiceSetup(call);
  await call('PUT', 'settings', { usage_type: 'selling', quote_vat_pct: 19 });
  ok((await settings()).vat_answered === true && !(await hinted()), 'mit Satz: beantwortet, kein Hinweis');
  await call('PUT', 'settings', { quote_vat_pct: 0 });
  ok((await settings()).vat_answered === true, 'ein Satz, der bewusst auf 0 gesetzt wird, ist beantwortet');
  // a new installation that chose „Ich verkaufe“ and never answered
  const bare = await startServer();
  const b = client(bare.H, { strictMode: true });
  try {
    await b('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
    await b('PUT', 'settings', { usage_type: 'selling' });
    ok((await b('GET', 'settings')).vat_answered === false, 'neue Installation: nie beantwortet');
    await b('PUT', 'settings', { quote_vat_pct: 0 });
    ok((await b('GET', 'settings')).vat_answered === false, '0 noch einmal speichern ist keine Antwort');
    ok((await b('GET', 'invoices/check')).hints.some((h) => /noch keinen Steuersatz/.test(h)), 'Rechnungsangaben zeigen den Hinweis');
    const project = await b('POST', 'projects', { name: 'Halter', price_agreed: 20 });
    const offer = await b.plain('POST', `invoices/quote/${project.id}`, {});
    ok(offer.status === 400 && /Rechnungen & Angebote/.test(offer.body.error), `kein Angebot mit 0 % (${offer.status}: ${offer.body.error})`);
    ok((await b('GET', `projectquote/${project.id}`)).defaults.vat_pct === 0, 'Kalkulation ohne Antwort: 0 %, der Angebotstext bleibt gesperrt');
    await b('PUT', 'settings', { biz_small: '1' });
    const quote = await b('GET', `projectquote/${project.id}`);
    ok(quote.defaults.vat_pct === 0 && (await b('GET', 'settings')).vat_answered === true, 'Kleinunternehmer: beantwortet, Kalkulation ohne MwSt.');
    ok(!(await b('GET', 'invoices/check')).hints.some((h) => /noch keinen Steuersatz/.test(h)), 'kein Hinweis mehr');
    await b('PUT', 'settings', { biz_small: '', quote_vat_pct: 7 });
    ok((await b('GET', `projectquote/${project.id}`)).defaults.vat_pct === 7, 'Kalkulation nimmt den eingestellten Satz');
    ok((await b('POST', `invoices/quote/${project.id}`, {})).vat === 7, 'Angebot nimmt denselben Satz');
  } finally { await bare.stop(); }
} catch (e) {
  ok(false, `Fehler: ${e.stack}`);
} finally {
  await S.stop();
}
