// In Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark: the status link buttons appear and go at once, a search that
// finds nothing says so and offers the way back, a walk-in invoice offers no e-invoice, and in January the invoice book points at the open invoices of last year.
// Without Edge: skipped.
import crypto from 'node:crypto';
import { ok, startServer, client, invoiceSetup, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession, APP_STARTED } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H, { strictMode: true });
let page, project, walkIn;
const YEAR = new Date().getFullYear();
// the browser's clock in January of the next year; the server keeps its own
const JANUARY = `(() => { const Real = Date, shift = new Real(${YEAR + 1}, 0, 15, 12).getTime() - Real.now();
  window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift); } static now() { return Real.now() + shift; } }; })()`;

/** Run code in the page and wait until the page is quiet again. @param {string} code @returns {Promise<any>} */
async function run(code) {
  const value = await page.inPage(code);
  await page.settled();
  return value;
}
/** Where the fields above the buttons stand. @returns {Promise<string>} */
const places = () => run("JSON.stringify(['[name=name]', '[name=price_agreed]', '#pj-link']"
  + ".map((s) => Math.round(document.querySelector('#modal ' + s)?.offsetTop)))");

/** „Stand-Link anlegen“ and „Link löschen“ act on the open window. @param {string} tag @param {number} width @returns {Promise<void>} */
async function statusLink(tag, width) {
  await page.open('#projects', `${APP_STARTED} && typeof projectOpen === 'function'`);
  await run("navigator.clipboard.writeText = async () => {}; window.confirm = () => true;");
  await run(`projectOpen(${project.id}, () => {})`);
  ok(await page.waitFor("!!document.querySelector('#pj-link') && !document.querySelector('#pj-unlink')"), `${tag}: noch kein Link`);
  await run("document.querySelector('#modal [name=name]').value = 'getippt'");
  const before = await places();
  await run("document.querySelector('#pj-link').click()");
  ok(await page.waitFor("!!document.querySelector('#pj-unlink') && /kopieren/.test(document.querySelector('#pj-link').textContent)"),
    `${tag}: sofort „kopieren“ und „Link löschen“`);
  ok((await places()) === before, `${tag}: nichts darüber verrutscht (${before} → ${await places()})`);
  ok(await run("document.querySelector('#modal [name=name]').value === 'getippt'"), `${tag}: Getipptes bleibt`);
  await run("document.querySelector('#pj-link').scrollIntoView({ block: 'center' })");
  await page.check(tag, 'Projektfenster mit Stand-Link', width);
  await page.shot(`standlink-${tag.replace(/ /g, '-')}`);
  await run("document.querySelector('#pj-unlink').click()");
  ok(await page.waitFor("!document.querySelector('#pj-unlink') && /anlegen/.test(document.querySelector('#pj-link').textContent)"), `${tag}: gelöscht, sofort wieder „anlegen“`);
}
/**
 * A search without a hit on a page, then back.
 * @param {string} tag
 * @param {number} width
 * @param {{ route: string, input: string, text: string, row: string }} list
 * @returns {Promise<void>}
 */
async function search(tag, width, { route, input, text, row }) {
  ok(await page.open(route, `!!document.querySelector('${row}')`), `${tag}: ${route} mit Eintrag`);
  await run(`(() => { const e = document.querySelector('${input}'); e.value = 'zzzz'; e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  ok(await page.waitFor(`document.querySelector('#view').textContent.includes('${text}')`), `${tag}: ${route}: „${text}“`);
  await page.check(tag, `${route} ohne Treffer`, width);
  await page.shot(`leer-${route.slice(1)}-${tag.replace(/ /g, '-')}`);
  await run("document.querySelector('#view [data-resetfilter]').click()");
  ok(await page.waitFor(`!!document.querySelector('${row}') && document.querySelector('${input}').value === ''`), `${tag}: ${route}: Filter zurückgesetzt`);
}
/** The window of a small-amount invoice without a customer offers no e-invoice. @param {string} tag @param {number} width @returns {Promise<void>} */
async function walkInWindow(tag, width) {
  await run("localStorage.removeItem('invoiceYear'); localStorage.removeItem('invoiceStatus')");
  ok(await page.open('#invoices', `!!document.querySelector('[data-receipt="${walkIn.id}"]')`), `${tag}: Kleinbetragsrechnung im Buch`);
  await run(`document.querySelector('[data-receipt="${walkIn.id}"]').click()`);
  ok(await page.waitFor("/Ohne Kunde gibt es bei einer Kleinbetragsrechnung keine E-Rechnung/.test(document.querySelector('#modal')?.textContent)"),
    `${tag}: Fenster sagt, dass es keine E-Rechnung gibt`);
  ok(await run("!document.querySelector('#modal [data-bdl=\"xml\"]') && !/Trag es nach|storniere die Rechnung/i.test(document.querySelector('#modal').textContent)"),
    `${tag}: kein Knopf dafür, kein Rat zum Storno`);
  await run("[...document.querySelectorAll('#modal p')].find((p) => /keine E-Rechnung/.test(p.textContent)).scrollIntoView({ block: 'center' })");
  await page.check(tag, 'Kleinbetragsrechnung ohne Kunde', width);
  await page.shot(`kleinbetrag-${tag.replace(/ /g, '-')}`);
  await run('formModal.close()');
}
/** The invoice book in January. @param {string} tag @param {number} width @returns {Promise<void>} */
async function january(tag, width) {
  await run("localStorage.removeItem('invoiceYear'); localStorage.removeItem('invoiceStatus')");
  ok(await page.open('#invoices', "!!document.querySelector('#ledger-elsewhere-show')"), `${tag}: Hinweis im Januar`);
  ok(await run(`document.querySelector('#ledger-year').value === '${YEAR + 1}'`), `${tag}: das Buch steht beim neuen Jahr`);
  const note = await run("document.querySelector('#ledger-book .notice').textContent");
  ok(/noch 2 Rechnungen offen: zusammen 140,00\s€/.test(note), `${tag}: Zahl und Betrag (${note.trim()})`);
  await page.check(tag, 'Rechnungsbuch im Januar', width);
  await page.shot(`januar-${tag.replace(/ /g, '-')}`);
  await run("document.querySelector('#ledger-elsewhere-show').click()");
  ok(await page.waitFor("document.querySelector('#ledger-year').value === '' && !!document.querySelector('[data-receipt]') && !document.querySelector('#ledger-elsewhere-show')"),
    `${tag}: „Alle Jahre zeigen“ zeigt die Rechnung`);
}
try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await call('PUT', 'settings', { usage_type: 'selling', liability_confirmed: true });
  await invoiceSetup(call);
  await setFeatures(call, { guest_link: true });
  const customer = await call('POST', 'customers', { name: 'Erika Beispiel', street: 'Weg 1', zip: '12345', city: 'Ort' });
  project = await call('POST', 'projects', { name: 'Halter', customer_id: customer.id, price_agreed: 100 });
  const billed = await call('POST', 'projects', { name: 'Schild', customer_id: customer.id, price_agreed: 100 });
  await call('POST', `invoices/project/${billed.id}`, { vat: 19 });
  const counter = await call('POST', 'projects', { name: 'Clip', price_agreed: 40 });
  walkIn = await call('POST', `invoices/project/${counter.id}`, { vat: 19 });
  await edgeSession('edge-filter-', S, call, async (p, edge) => {
    page = p;
    await eachScreen(edge, async ({ tag, width }) => {
      await statusLink(tag, width);
      await walkInWindow(tag, width);
      await search(tag, width, { route: '#projects', input: '#pj-q', text: 'Kein Projekt passt zum Filter.', row: '#pj-list [data-pj]' });
      await search(tag, width, { route: '#customers', input: '#customer-query', text: 'Kein Kunde passt zur Suche.', row: '#customer-list [data-customerid]' });
      await search(tag, width, { route: '#board', input: '#salesboard-query', text: 'Kein Projekt auf der Tafel passt zum Filter.', row: '[data-tp]' });
    });
    await call('PUT', 'settings', { usage_type: 'friends' });
    await eachScreen(edge, async ({ tag, width }) => statusLink(`Freunde ${tag}`, width));
    await call('PUT', 'settings', { usage_type: 'selling' });
    await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: JANUARY });
    await eachScreen(edge, async ({ tag, width }) => january(tag, width));
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
}
