// „Vorschau“ with the real buttons in Edge (headless, 127.0.0.1 only): in „Rechnung stellen“, credit note and reminder. The page shows the
// document marked as preview, „Zurück“ keeps every input, one tap issues it. Screens at 375 and 1280 px, light and dark. Without Edge: skipped.
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { eachScreen } from './edge-cdp.mjs';
import { requireEdge, edgeSession, userActions, runParts } from './edge-page.mjs';
import { waitUntil, ok, startServer, client, invoiceSetup, setFeatures } from './helpers.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H, { strictMode: true });
let page;
const { run, click, type } = userActions(() => page);

/** @returns {Promise<any[]>} the invoice book */
const rows = async () => (await call('GET', 'invoices/ledger')).list;
/** Text of the document in the preview, once it is there. @returns {Promise<string>} */
async function previewText() {
  ok(await page.waitFor("/VORSCHAU/.test(document.querySelector('.invoice-preview iframe')?.contentDocument?.body?.textContent || '')"), 'Vorschau offen');
  return run("document.querySelector('.invoice-preview iframe').contentDocument.body.textContent");
}
/** @param {number} id @returns {Promise<void>} open „Rechnung stellen“ of a project from „Neue Rechnung“ */
async function issueWindow(id) {
  await page.open('#invoices', "!!document.querySelector('#ledger-new') && !!state.settings?.ui");
  await click('#ledger-new');
  await page.waitFor(`!!document.querySelector('[data-ledgerproject="${id}"]')`);
  await click(`[data-ledgerproject="${id}"]`);
  ok(await page.waitFor("!!document.querySelector('#modal [data-preview]')"), 'Knopf „Vorschau“ im Fenster');
}

/** Preview, back with every input, preview again, issue with one tap. @returns {Promise<void>} */
async function invoiceRound(project) {
  await issueWindow(project.id);
  await type('#modal [name=note]', 'Danke für den Auftrag');
  await type('#modal [name=buyer_ref]', 'Ref 7');
  await click('#modal [data-preview]');
  const text = await previewText();
  ok(/VORSCHAU, keine gültige Rechnung/.test(text) && /Rechnung Vorschau/.test(text) && /1\.234,57/.test(text) && /Danke für den Auftrag/.test(text), 'Seite wie beim Ausstellen');
  await click('.invoice-preview .m-foot [data-close]');
  ok(await run("!document.querySelector('.invoice-preview') && document.querySelector('#modal [name=note]').value === 'Danke für den Auftrag'"
    + " && document.querySelector('#modal [name=buyer_ref]').value === 'Ref 7'"), 'zurück: alle Eingaben stehen noch da');
  ok(/Angabe der Rechnungsnummer\./.test(text) && !/Rechnungsnummer Vorschau/.test(text), 'der Überweisungssatz nennt keine Nummer');
  ok((await rows()).length === 0, 'noch keine Rechnung');
  await run("window.asked = 0; document.addEventListener('layerholm:saved', () => { window.asked++; })");
  await click('#modal [data-preview]');
  await previewText();
  ok(await run('window.asked === 0'), 'die Vorschau gilt nicht als gespeichert');
  await run('window.open = () => null');
  await click('.invoice-preview [data-go]');
  await waitUntil(async () => (await rows()).length === 1);
  ok((await rows())[0].no.endsWith('-001') && await page.waitFor("!document.querySelector('.invoice-preview') && !document.querySelector('#modal[open]')"),
    'ein Tipp stellt sie, die Fenster sind zu');
}
/** The credit note has the same preview, the reminder one as PDF. @returns {Promise<void>} */
async function followUps() {
  const [inv] = await rows();
  await page.open('#invoices', `!!document.querySelector('[data-receipt="${inv.id}"]')`);
  await run(`invoiceCreditDialog({ no: '${inv.no}', total: ${inv.total} }, ${inv.id}, () => {})`);
  await type('#modal [name=amount]', '10');
  await type('#modal [name=reason]', 'Kratzer');
  await click('#modal [data-preview]');
  ok(/keine gültige Gutschrift.*Kratzer|Kratzer.*keine gültige Gutschrift/s.test(await previewText()), 'Gutschrift als Vorschau');
  await click('.invoice-preview [data-close]');
  ok((await rows()).length === 1, 'keine Gutschrift gespeichert');
  await run('formModal.close()');
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  db.prepare("UPDATE invoices SET due_date = '2020-01-01' WHERE id = ?").run(inv.id);
  db.close();
  await run("window.saved = []; window.invoiceReceiptDownload = async (p, name, body) => { window.saved.push([p, name, body.level]); }");
  await run(`api('GET', 'invoices/reminder-list').then((data) => dunningDialog(data, data.items.find((x) => x.id === ${inv.id}), () => {}))`);
  ok(await page.waitFor("!!document.querySelector('#modal [data-preview]')"), 'Mahnfenster mit „Vorschau“');
  await page.check('1280 px', 'Mahnfenster', 1280);
  await click('#modal [data-preview]');
  ok(await page.waitFor(`JSON.stringify(window.saved) === '[["invoices/preview/reminder/${inv.id}?pdf=1","Vorschau_Mahnung.pdf",1]]'`), 'Mahnung: Vorschau als PDF');
  ok((await call('GET', `invoices/reminders/${inv.id}`)).length === 0, 'keine Mahnung gespeichert');
}
/** In the test mode the preview carries the test mark too, as the document will. @returns {Promise<void>} */
async function testMode(project) {
  await call('POST', 'invoices/test-mode', { action: 'start' });
  await issueWindow(project.id);
  await click('#modal [data-preview]');
  await previewText();
  const lines = await run("[...document.querySelector('.invoice-preview iframe').contentDocument.querySelectorAll('.testline')].map((e) => e.textContent)");
  ok(lines.join('|') === 'TEST, keine gültige Rechnung|VORSCHAU, keine gültige Rechnung', `beide Markierungen (${lines})`);
  await click('.invoice-preview [data-close]');
  await call('POST', 'invoices/test-mode', { action: 'finish', confirm: true });
}
/** A small invoice with a name but no address: the e-invoice buttons are off and say why, with the way there. @returns {Promise<void>} */
async function eInvoiceGaps() {
  const small = await call('POST', 'projects', { name: 'Anhänger', quote_for: 'Nachbar Nils', price_agreed: 12 });
  const doc = await call('POST', `invoices/project/${small.id}`, {});
  await page.open('#invoices', `!!document.querySelector('[data-receipt="${doc.id}"]')`);
  await click(`[data-receipt="${doc.id}"]`);
  ok(await page.waitFor("!!document.querySelector('#modal [data-bdl=xml]')"), 'Beleg offen');
  ok(await run("['xml', 'pdf?zugferd=1'].every((p) => document.querySelector(`#modal [data-bdl=\"${p}\"]`).disabled) && !document.querySelector('#modal [data-bdl=pdf]').disabled"),
    'E-Rechnungs-Knöpfe aus, PDF an');
  ok(await run("/Für die E-Rechnung \\(ZUGFeRD\\) fehlt noch etwas im Beleg: .*Anschrift des Kunden.*storniere/.test(document.querySelector('#modal').textContent)"),
    'der Grund steht vor dem Klick da');
  await page.check('1280 px', 'Beleg ohne Anschrift', 1280);
  await click('#modal a[href="#customers"]');
  ok(await page.waitFor("location.hash === '#customers' && !document.querySelector('#modal[open]')"), 'der Weg führt zu den Kunden');
}
/** Both windows at both widths, light and dark. @returns {Promise<void>} */
async function screens(edge, project) {
  await eachScreen(edge, async ({ tag, width }) => {
    await issueWindow(project.id);
    await page.check(tag, 'Rechnung stellen', width);
    await page.shot(`stellen-${tag.replace(/ /g, '-')}`);
    await click('#modal [data-preview]');
    await previewText();
    await page.check(tag, 'Vorschau', width);
    const wide = await run("(() => { const d = document.querySelector('.invoice-preview iframe').contentDocument.documentElement; return d.scrollWidth - d.clientWidth; })()");
    ok(wide <= 1, `${tag}: das Blatt passt in die Breite (${wide})`);
    const mail = await run(`(() => {
      const d = document.querySelector('.invoice-preview iframe').contentDocument, texts = d.createTreeWalker(d.querySelector('.top > div'), 4);
      let node; while ((node = texts.nextNode()) && !node.data.includes('@')) { /* on to the next line */ }
      const range = d.createRange(); range.selectNodeContents(node);
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
    })()`);
    ok(mail === 1, `${tag}: die Mailadresse steht in einer Zeile (${mail})`);
    await page.shot(`vorschau-${tag.replace(/ /g, '-')}`);
    await click('.invoice-preview [data-close]');
  });
}

try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await invoiceSetup(call);
  await setFeatures(call, { dunning: true });
  const customer = await call('POST', 'customers', { name: 'Erika Beispiel', street: 'Weg 2', zip: '12345', city: 'Ort' });
  /** @param {string} name @returns {Promise<any>} */
  const make = (name) => call('POST', 'projects', { name, customer_id: customer.id, price_agreed: 1234.57, stage: 'delivered' });
  const shown = await make('Messeschild mit langem Namen für die Werkstatt'), issued = await make('Halter');
  await edgeSession('edge-preview-', S, call, async (p, edge) => {
    page = p;
    await runParts([() => testMode(shown), () => invoiceRound(issued), followUps, eInvoiceGaps]); // the test mode only before the first real invoice
    await screens(edge, shown);
  });
} catch (e) {
  ok(false, `Fehler: ${e.stack}`);
  await S.stop();
}
