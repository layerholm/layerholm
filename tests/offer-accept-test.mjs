// Offer by link (function offer_accept) and working steps (function work_steps): release, the status page, accept and decline, double send,
// changed and withdrawn offers, rights, limits, trash, anonymizing. All data made up. Run: node tests/offer-accept-test.mjs
import crypto from 'node:crypto';
import { ok, startServer, client, invoiceSetup, setFeatures } from './helpers.mjs';

const S = await startServer();
const call = client(S.H, { strictMode: true });
/** A visitor without sign-in. @param {string} path @param {any} [body] @param {string} [type] */
async function visit(path, body, type = 'application/json') {
  const r = await fetch(`${new URL(S.H).origin}/api/public/order/${path}`,
    body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': type }, body: JSON.stringify(body) });
  const out = { status: r.status, body: await r.json() };
  return out;
}
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await invoiceSetup(call);
  const customer = await call('POST', 'customers', { name: 'Anna Alt', street: 'A 1', zip: '11111', city: 'Ort' });
  const p = await call('POST', 'projects', { name: 'Ring' });
  /** Save the project with these fields. @param {object} extra */
  const save = (extra) => call('PUT', `projects/${p.id}`, { name: 'Ring', customer_id: customer.id, price_agreed: 119, ...extra });
  await save({});
  await setFeatures(call, { guest_link: true, invoicing: true, quotation: true });
  const { token } = await call('POST', `sales/link/${p.id}`);

  // ---- factory default: off ----
  ok((await call.plain('POST', `sales/offer/${p.id}`, {})).status === 403, 'ohne Funktion: keine Freigabe (403)');
  ok((await visit(token)).body.offer === null, 'ohne Funktion: die Kundenseite zeigt kein Angebot');
  ok((await visit(`${token}/answer`, { version: 1, accept: true, name: 'X' })).status === 404, 'ohne Funktion: keine Antwort möglich');
  ok((await call.plain('PUT', `sales/steps/${p.id}`, { steps: [] })).status === 403, 'ohne Funktion: keine Arbeitsschritte');
  await setFeatures(call, { guest_link: true, invoicing: true, quotation: true, offer_accept: true, work_steps: true });

  // ---- working steps: their sum is the labour field ----
  const put = await call('PUT', `sales/steps/${p.id}`, { steps: [{ name: 'Lackieren', minutes: 20, qty: 4 }, { name: 'Schleifen', minutes: '7,5' }] });
  /** The stored project. */
  const project = async () => (await call('GET', `projects/${p.id}`));
  ok(put.steps.length === 2 && Math.abs((await project()).quote_labor_h - 87.5 / 60) < 1e-9, 'Schritte: 4 × 20 + 7,5 Min = eigene Arbeit in Stunden');
  for (const bad of [[{ name: '', minutes: 1 }], [{ name: 'x', minutes: 0 }], [{ name: 'x', minutes: 1, qty: 1.5 }], Array(31).fill({ name: 'x', minutes: 1 })]) {
    ok((await call.plain('PUT', `sales/steps/${p.id}`, { steps: bad })).status === 400, 'ungültiger Schritt → 400');
  }
  /** Text under the goods line of the offer. */
  const line = async () => (await call('POST', `invoices/quote/${p.id}`, {})).lines[0].sub;
  ok(!(await line()).includes('Lackieren'), 'Schritte stehen ohne Häkchen nicht auf dem Angebot');
  await call('PUT', `sales/steps/${p.id}`, { steps: put.steps, shown: true });
  ok((await line()).includes('Arbeit: Lackieren 4 × 20 Min, Schleifen 7,5 Min'), 'mit Häkchen stehen sie unter der Position, ohne Beträge');

  // ---- release and status page ----
  await save({ notes: 'zahlt immer spät' });
  ok((await line()).includes('zahlt immer spät'), 'Dokument: der Anfang der Notiz steht unter der Position');
  const released = (await call('POST', `sales/offer/${p.id}`, {})).offer;
  ok(released.version === 1 && released.state === 'open' && released.total === 119 && !released.changed, 'Freigabe: Fassung 1 über 119 €');
  let page = (await visit(token)).body;
  ok(page.offer.total === 119 && page.offer.lines[0].text === 'Ring' && page.offer.state === 'open' && page.offer.valid_until, 'Kundenseite: Positionen, Summe, gültig bis');
  ok(!JSON.stringify(page).includes('Anna'), 'Kundenseite: kein Kundenname');
  ok(!JSON.stringify(page).includes('spät'), 'Kundenseite: die Notiz der Werkstatt steht nicht im Link');
  await save({ notes: 'andere Notiz' });
  ok(!(await visit(token)).body.offer.changed, 'eine neue Notiz ändert das Angebot nicht');
  ok(page.stage === 'quote', 'Kundenseite: mit Angebot steht der Stand auf „Angebot“, nicht auf „Anfrage“');

  // ---- answer ----
  ok((await visit(`${token}/answer`, { version: 1, accept: true, name: 'Anna' }, 'text/plain')).status === 415, 'nur JSON (kein fremdes Formular)');
  ok((await visit(`${token}/answer`, { version: 1, accept: true, name: '  ' })).status === 400, 'annehmen ohne Namen → 400');
  ok((await visit(`${token}/answer`, { version: 2, accept: true, name: 'Anna' })).status === 409, 'falsche Fassung → 409');
  ok((await visit('AAAAAAAAAAAAAAAAAAAAAAAA/answer', { version: 1, accept: true, name: 'Anna' })).status === 404, 'fremder Schlüssel → 404');
  const both = await Promise.all([1, 2].map(() => visit(`${token}/answer`, { version: 1, accept: true, name: 'Anna\u0007 Muster', message: 'Gern <b>blau</b>' })));
  ok(both.every((r) => r.status === 200 && r.body.offer.state === 'accepted'), 'zwei Fenster gleichzeitig: beide sehen „angenommen“');
  ok((await visit(`${token}/answer`, { version: 1, accept: false })).status === 409, 'danach ablehnen → 409');
  let view = (await call('GET', `sales/offer/${p.id}`)).offer;
  ok(view.state === 'accepted' && view.answer_name === 'Anna Muster' && view.answer_message === 'Gern <b>blau</b>' && view.unread, 'Werkstatt: Name und Nachricht');
  /** Entries of the offers on „Wartet auf dich“. */
  const waiting = async () => (await call('GET', 'waiting')).items.filter((x) => x.source === 'offers');
  ok((await waiting()).length === 1 && (await waiting())[0].link === `#projects?id=${p.id}`, '„Wartet auf dich“: genau ein Punkt');
  ok((await call('GET', 'projects')).every((x) => !x.invoice_no) && (await call('GET', 'planned?project_id=' + p.id)).items.length === 0, 'nichts gebucht, nichts gedruckt');
  await call('PUT', `sales/offer/${p.id}`, {});
  ok((await waiting()).length === 0, 'gelesen: Punkt ist weg');

  // ---- changed afterwards ----
  await save({ price_agreed: 130 });
  view = (await call('GET', `sales/offer/${p.id}`)).offer;
  page = (await visit(token)).body;
  ok(view.changed && page.offer.changed && page.offer.state === 'accepted' && page.offer.total === 119, 'Preis geändert: beide sehen es, die Annahme gilt für 119 €');
  view = (await call('POST', `sales/offer/${p.id}`, {})).offer;
  ok(view.version === 2 && view.state === 'open' && !view.changed && view.earlier.version === 1 && view.earlier.total === 119, 'neu freigegeben: Fassung 2');
  await save({ price_agreed: 140 });
  ok((await visit(`${token}/answer`, { version: 2, accept: true, name: 'Anna' })).status === 409, 'geändert und nicht neu freigegeben: nicht annehmbar');
  await save({ price_agreed: 130 });
  await call('DELETE', `sales/offer/${p.id}`);
  ok((await visit(token)).body.offer === null && (await visit(`${token}/answer`, { version: 2, accept: true, name: 'Anna' })).status === 409, 'zurückgezogen');

  // ---- decline ----
  await call('POST', `sales/offer/${p.id}`, {});
  ok((await visit(`${token}/answer`, { version: 3, accept: false, message: 'zu teuer' })).body.offer.state === 'declined', 'ablehnen geht ohne Namen');

  // ---- rights ----
  await call('POST', 'users', { name: 'nurlesen', password: 'Nur-lesen-12345', role: 'view' });
  await call.plain('POST', 'auth/login', { name: 'nurlesen', password: 'Nur-lesen-12345' }, 'b');
  ok((await call.plain('POST', `sales/offer/${p.id}`, {}, 'b')).status === 403, '„Nur ansehen“ gibt nichts frei');
  ok((await call.plain('GET', `sales/offer/${p.id}`, undefined, 'b')).status === 403, '„Nur ansehen“ sieht die Antwort nicht');

  // ---- trash and anonymizing ----
  await call('DELETE', `projects/${p.id}`);
  const trash = (await call('GET', 'trash')).find((t) => t.kind === 'projects');
  await call('POST', `trash/${trash.id}/restore`, {});
  ok((await call('GET', `sales/steps/${p.id}`)).steps.length === 2 && (await call('GET', `sales/offer/${p.id}`)).offer.version === 3,
    'Papierkorb: Angebot und Arbeitsschritte kommen zurück');
  await call('POST', `sales/gdpr/${customer.id}`, { confirm: 'ANONYMISIEREN' });
  view = (await call('GET', `sales/offer/${p.id}`)).offer;
  ok(!view.answer_name && !view.answer_message, 'anonymisiert: Name und Nachricht sind weg');

  // ---- limit ----
  let last = 0;
  for (let i = 0; i < 12; i++) last = (await visit('BBBBBBBBBBBBBBBBBBBBBBBB/answer', { version: 1, accept: true, name: 'x' })).status;
  ok(last === 429, 'viele falsche Antworten → 429');
} finally {
  await S.stop();
}
