// Beginner findings of test run 13 in Edge (headless, 127.0.0.1 only): typed input is kept when a button leaves the window, „Neue Rechnung“
// creates an order by itself, a print without grams asks and can be completed later, samples count nowhere, small invoice and list points.
// Every check is made with the real buttons of the pages. Screens at 375 and 1280 px, light and dark. Without Edge: skipped.
import crypto from 'node:crypto';
import { waitUntil, ok, startServer, client, invoiceSetup } from './helpers.mjs';
import { requireEdge, edgeSession, APP_STARTED } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H, { strictMode: true });
let page, spool, project, receipt;

/** Run code in the page and wait until the page is quiet again. @param {string} code @returns {Promise<any>} */
async function run(code) {
  const value = await page.inPage(code);
  await page.settled();
  return value;
}
/** Click the first element of a selector. @param {string} selector @returns {Promise<any>} */
const click = (selector) => run(`document.querySelector('${selector}').click()`);
/** Type into a field like a user (input and change). @param {string} selector @param {string} value @returns {Promise<any>} */
const type = (selector, value) => run(`(() => { const e = document.querySelector('${selector}'); e.value = ${JSON.stringify(value)};
  for (const kind of ['input', 'change']) e.dispatchEvent(new Event(kind, { bubbles: true })); })()`);
/** Open the edit window of a project. @param {number} id @returns {Promise<void>} */
async function openProject(id) {
  // with the settings loaded: earlier the window would come without its documents part
  await page.open('#projects', "document.querySelector('#view').children.length > 0 && !!state.settings?.ui && typeof projectEdit === 'function'");
  await run(`api('GET', 'projectsummary?id=${id}').then((r) => projectEdit(r[0], []))`);
  ok(await page.waitFor("!!document.querySelector('#pd-issue')"), 'Projektfenster mit „Rechnung stellen“');
}
/** The stored project. @returns {Promise<any>} */
const stored = async () => (await call('GET', `projectsummary?id=${project.id}`))[0];

/** L13-1: price typed, then another button of the same window. @returns {Promise<void>} */
async function keptInput() {
  await openProject(project.id);
  await type('#modal [name=price_agreed]', 'x1y');
  await click('#pd-issue');
  ok(await page.waitFor("document.querySelector('#modal h2').textContent !== '' && !!document.querySelector('#modal [name=price_agreed]')"),
    'ungültiger Preis: das Fenster bleibt offen');
  ok(await run("/Nicht gespeichert/.test(document.querySelector('#modal').textContent)"), 'ungültiger Preis: das Fenster sagt „Nicht gespeichert“');
  await type('#modal [name=price_agreed]', '80');
  await click('#pd-issue');
  ok(await page.waitFor("!!document.querySelector('#modal [name=tax_mode], #modal [name=vat]')"), 'nach „Rechnung stellen“ kommt das Rechnungsfenster');
  ok((await stored()).price_agreed === 80, `der getippte Preis ist gespeichert (${(await stored()).price_agreed})`);
  ok(await run("/80,00/.test(document.querySelector('#modal').textContent)"), 'das Rechnungsfenster zeigt den neuen Preis');
  await openProject(project.id);
  await type('#modal [name=name]', 'Halter groß');
  await click('#pd-offer-pdf');
  await waitUntil(async () => (await stored()).name === 'Halter groß');
  ok((await stored()).name === 'Halter groß', 'Angebot-Knopf: der getippte Name ist gespeichert');
}
/** A window that is not a „Speichern“ window asks before the input is thrown away. @returns {Promise<void>} */
async function asksElsewhere() {
  await page.open('#projects', `${APP_STARTED} && typeof formOpenModal === 'function'`);
  await run(`window.__asked = []; window.confirm = (t) => { window.__asked.push(t); return false; }; window.__left = 0;
    formOpenModal({ title: 'Probe', body: '<label class="field">Text<input name="t"></label><button type="button" id="leave" data-leave>Weg</button>',
      submitLabel: 'Buchen', onSubmit() {} }); document.querySelector('#leave').addEventListener('click', () => { window.__left++; });`);
  await type('#modal [name=t]', 'abc');
  await click('#leave');
  ok(await run('window.__asked.length === 1 && window.__left === 0'), 'andere Fenster fragen nach und bleiben bei „Abbrechen“');
  await run('window.confirm = () => true');
  await click('#leave');
  ok(await run('window.__left === 1'), 'nach „OK“ wirkt der Knopf');
}
/** L13-2: „Neue Rechnung“ without a fitting order leads to an order with customer and price, then to the invoice. @returns {Promise<void>} */
async function firstInvoice() {
  await page.open('#invoices', "!!document.querySelector('#ledger-new')");
  await click('#ledger-new');
  ok(await page.waitFor("!!document.querySelector('#ledger-new-order')"), 'Neue Rechnung: Knopf für einen neuen Auftrag');
  await click('#ledger-new-order');
  ok(await page.waitFor("!!document.querySelector('#modal [name=customer_id] option[value=new]')"), 'neuer Auftrag: Kunde und Preis im Fenster');
  await type('#modal [name=name]', 'Schild');
  await type('#modal [name=customer_id]', 'new');
  await type('#modal [name=cust_name]', 'Erika Beispiel');
  await click('#modal button[type=submit]');
  ok(await run("/Preis/.test(document.querySelector('#modal').textContent) && !!document.querySelector('#modal [name=cust_name]')"), 'ohne Preis bleibt das Fenster offen');
  await type('#modal [name=price_agreed]', '12,50');
  await click('#modal button[type=submit]');
  ok(await page.waitFor("/Rechnung stellen: Schild/.test(document.querySelector('#modal h2').textContent)"), 'danach kommt „Rechnung stellen“');
  ok(await run("/12,50/.test(document.querySelector('#modal').textContent)"), 'mit dem eingetragenen Preis');
  const customers = (await call('GET', 'customers')).filter((c) => c.name === 'Erika Beispiel');
  ok(customers.length === 1, `der neue Kunde ist genau einmal angelegt (${customers.length})`);
}
/** Customer card: the way to an order and to an invoice. @returns {Promise<void>} */
async function customerCard() {
  const c = (await call('GET', 'customers'))[0];
  await page.open('#projects', `${APP_STARTED} && typeof salesOpenCustomer === 'function'`);
  await run(`salesOpenCustomer(${c.id})`);
  ok(await page.waitFor("!!document.querySelector('#customer-order') && !!document.querySelector('#customer-invoice')"), 'Kundenkarte: beide Knöpfe');
  await click('#customer-order');
  ok(await page.waitFor(`!!document.querySelector('#modal [name=customer_id]') && document.querySelector('#modal [name=customer_id]').value === '${c.id}'`),
    '„Auftrag anlegen“ kennt den Kunden');
}
/** Tax rate and the output buttons of a receipt. @returns {Promise<void>} */
async function invoiceDetails() {
  await call('PUT', 'settings', { quote_vat_pct: 0 });
  await openProject(project.id);
  await click('#pd-issue');
  ok(await page.waitFor("!!document.querySelector('#modal [name=vat]')"), 'Rechnungsfenster mit Steuersatz');
  const rate = await run("(() => { const s = document.querySelector('#modal [name=vat]'); return [s.value, s.required, s.options[0].textContent].join('|'); })()");
  ok(rate === '|true|bitte wählen', `ohne eingestellten Satz ist keiner vorgewählt (${rate})`);
  await call('PUT', 'settings', { quote_vat_pct: 19 });
  const invoice = await call('POST', `invoices/project/${project.id}`, { vat: 19 });
  receipt = invoice.id;
  await page.open('#invoices', `${APP_STARTED} && typeof invoiceReceiptDialog === 'function'`);
  await run(`invoiceReceiptDialog(${invoice.id})`);
  ok(await page.waitFor("!!document.querySelector('#modal [data-bdl=pdf]')"), 'Beleg offen');
  ok(await run("document.querySelector('#modal [data-bdl=pdf]').classList.contains('primary') && !document.querySelector('#modal [data-bdl=xml]').classList.contains('primary')"),
    'PDF ist hervorgehoben, XRechnung nicht');
  ok(await run("/für Behörden/.test(document.querySelector('#modal [data-bdl=xml]').textContent)"), 'XRechnung sagt, wofür sie da ist');
}
/** A 0 € invoice is refused by the server. @returns {Promise<void>} */
async function noZeroInvoice() {
  const free = await call('POST', 'projects', { name: 'Geschenk', price_agreed: 0 });
  const answer = await call.plain('POST', `invoices/project/${free.id}`, { vat: 19 });
  ok(answer.status === 400, `0 €: keine Rechnung (${answer.status})`);
}
/** The spool as stored. @returns {Promise<any>} */
const spoolNow = async () => (await call('GET', 'spools')).find((s) => s.id === spool.id);
/** L13-3: filament forgotten at the print is added later, booked, and can be taken back. @returns {Promise<void>} */
async function addedLater() {
  /** Grams left. */
  const rest = async () => (await spoolNow()).remaining_g;
  await page.open('#printer?t=history', "!!document.querySelector('#d-list .item')");
  await click('#d-list .item');
  ok(await page.waitFor("!!document.querySelector('#modal [name=add_spool]')"), 'am Druck lässt sich Filament nachtragen');
  await type('#modal [name=add_spool]', String(spool.id));
  await type('#modal [name=add_grams]', '40');
  await click('#modal button[type=submit]');
  await waitUntil(async () => (await rest()) === 960);
  ok((await rest()) === 960, `40 g abgebucht (Rest ${await rest()})`);
  ok(await page.waitFor("!!document.querySelector('#toast .toast-undo')"), 'Hinweis mit „Rückgängig“');
  await click('#toast .toast-undo');
  await waitUntil(async () => (await spoolNow()).status === 'new');
  const back = await spoolNow(), dose = (await call('GET', 'prints')).find((p) => p.name === 'Dose');
  ok(back.status === 'new' && dose.items.length === 0, `Rückgängig: Rolle wieder neu (${back.status})`);
}
/** L13-3: a print without grams asks; filament added later is booked and can be taken back. @returns {Promise<void>} */
async function printWithoutGrams() {
  const before = (await call('GET', 'prints')).length;
  await page.open('#printer?t=record', "!!document.querySelector('#pf-manual')");
  await run("window.__asked = []; window.confirm = (t) => { window.__asked.push(t); return false; }; document.querySelector('#pf-manual').click()");
  ok(await page.waitFor("!!document.querySelector('#pf-save')"), 'Druck erfassen offen');
  await type('#pf-name', 'Dose');
  await type('[data-k=spool_id]', String(spool.id));
  await click('#pf-save');
  ok(await run("window.__asked.some((t) => /Ohne Gramm/.test(t))"), 'ohne Gramm fragt die App nach');
  ok((await call('GET', 'prints')).length === before, 'bei „Abbrechen“ ist nichts gespeichert');
  await run('window.confirm = () => true');
  await click('#pf-save');
  await waitUntil(async () => (await call('GET', 'prints')).length === before + 1);
  ok((await call('GET', 'prints')).length === before + 1, 'bei „OK“ speichert die App ohne Filament');
}
/** L13-9, L13-21: samples count in no number of spools; the plate that comes with the app is not shown. @returns {Promise<void>} */
async function countsAndList() {
  await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: 'Blau', weight_g: 50, is_sample: 1, status: 'new' });
  const glance = await call('GET', 'glance'), stats = await call('GET', 'stats');
  ok(glance.tiles.stock_total.count === 1, `„Auf einen Blick“ zählt 1 Rolle (${glance.tiles.stock_total.count})`);
  ok(stats.stock.count === 1, `Auswertung zählt 1 Rolle (${stats.stock.count})`);
  const plate = (await call('GET', 'plates'))[0];
  await call('POST', 'prints', { name: 'Haken', duration_s: 600, plate_id: plate.id, items: [{ spool_id: spool.id, grams: 3 }] });
  await page.open('#printer?t=history', "!!document.querySelector('#d-list .item')");
  ok(plate.name === 'Druckplatte' && !(await run("/· Druckplatte/.test(document.querySelector('#d-list').textContent)")), 'Druckliste ohne „· Druckplatte“');
}
/** Screenshots of the receipt and of the print with the field for forgotten filament. @param {string} tag @param {number} width @returns {Promise<void>} */
async function moreScreens(tag, width) {
  const file = tag.replace(/ /g, '-');
  await run(`invoiceReceiptDialog(${receipt})`);
  await page.waitFor("!!document.querySelector('#modal [data-bdl=pdf]')");
  await page.check(tag, 'Beleg', width);
  await page.shot(`beleg-${file}`);
  await page.open('#printer?t=history', "!!document.querySelector('#d-list .item')");
  await click('#d-list .item');
  await page.waitFor("!!document.querySelector('#modal [name=add_spool]')");
  await page.check(tag, 'Druck mit Nachtragen', width);
  await page.shot(`nachtragen-${file}`);
}
/** L13-11 and screenshots of the new places at all screens. @returns {Promise<void>} */
async function screens(edge) {
  await eachScreen(edge, async ({ tag, width }) => {
    const file = tag.replace(/ /g, '-');
    await page.open('#settings?g=invoice&f=biz-form', "!!document.querySelector('#biz-form b')");
    const colon = await run(`(() => { const b = [...document.querySelectorAll('#biz-form b')].find((x) => x.textContent === 'Absender'), r = document.createRange();
      r.setStart(b.nextSibling, 0); r.setEnd(b.nextSibling, 1); return Math.round(r.getClientRects()[0].top - b.getClientRects()[0].top); })()`);
    ok(Math.abs(colon) < 5, `${tag}: der Doppelpunkt steht hinter „Absender“, nicht in einer eigenen Zeile (${colon} px)`);
    await page.open('#invoices', "!!document.querySelector('#ledger-new')");
    await click('#ledger-new');
    await page.waitFor("!!document.querySelector('#ledger-new-order')");
    await page.check(tag, 'Neue Rechnung', width);
    await page.shot(`neue-rechnung-${file}`);
    await click('#ledger-new-order');
    await page.waitFor("!!document.querySelector('#modal [name=customer_id]')");
    await type('#modal [name=customer_id]', 'new');
    await page.check(tag, 'neuer Auftrag', width);
    await page.shot(`neuer-auftrag-${file}`);
    await moreScreens(tag, width);
  });
}

try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await invoiceSetup(call);
  spool = await call('POST', 'spools', { manufacturer: 'eSun', material: 'PLA', color: 'Rot', price: 18, weight_g: 1000, status: 'new' });
  const buyer = await call('POST', 'customers', { name: 'Oma Muster', street: 'Weg 2', zip: '12345', city: 'Musterstadt' });
  project = await call('POST', 'projects', { name: 'Halter', customer_id: buyer.id, stage: 'request' });
  await edgeSession('edge-run13-', S, call, async (p, edge) => {
    page = p;
    for (const part of [keptInput, asksElsewhere, firstInvoice, customerCard, invoiceDetails, noZeroInvoice, printWithoutGrams, addedLater, countsAndList]) {
      try { await part(); } catch (e) { ok(false, `${part.name}: ${e.message}`); }
    }
    await screens(edge);
  });
} catch (e) {
  ok(false, `Fehler: ${e.stack}`);
  await S.stop();
}
