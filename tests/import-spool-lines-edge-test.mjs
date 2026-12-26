// p18f N1 in Edge (headless, 127.0.0.1 only), 375 and 1280 px, light and dark: the import window of the costs names the roll lines and leaves them out,
// the tick brings them back, "create" does what the tick says; the window of the stock import warns about roll lines already in the costs.
import { ok } from './helpers.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { ownerServer, edgeSession, requireEdge, APP_STARTED } from './edge-page.mjs';
import { clickOn } from './edge-click.mjs';

requireEdge();
const { S, call } = await ownerServer();
const COSTS = 'Datum;Kategorie;Beschreibung;Shop;Betrag €\r\n2026-02-01;Filament;Shop: 3 Rollen;Shop;60,00\r\n2026-02-02;Zubehör;Kleber;Laden;3,50';
const STOCK = 'Hersteller;Material;Farbe;Preis €\r\nA;PLA;Rot;20,00';
/** Open the import window for a file, as the file button does after the upload. */
const openImport = (page, kind, text) => page.inPage(`(async () => importDialog(await importPostFile('/api/import/file?name=x.csv&kind=${kind}',
  new Blob([${JSON.stringify(text)}]), 'application/octet-stream')))()`);
const PREVIEW = "document.querySelector('#imp-prev')?.innerText || ''";
/** Descriptions of all cost lines, sorted. */
const expenses = async () => (await call('GET', 'costs')).map((c) => c.description).sort().join(', ');
const BOX = "document.querySelector('#imp-spool-lines')";
/** Show the lower part of the import window (notes and examples) and take a picture of it. */
async function shotPreview(page, name) {
  await page.inPage("document.querySelector('#imp-prev').scrollIntoView({ block: 'end' })");
  await page.shot(name);
}

/** The window of the cost import on one screen: left out first, both rows without the tick. */
async function costsWindow(page, edge, { tag, width }) {
  await openImport(page, 'costs', COSTS);
  ok(await page.waitFor(`${BOX}?.checked`), `${tag}: the box for the roll lines is there and ticked`);
  const out = await page.inPage(PREVIEW);
  ok(/legt 1 /.test(out) && /1 Zeile über 60,00 € steht für Rollen/.test(out), `${tag}: left out with amount (${out})`);
  await page.check(tag, 'Kosten-Import', width);
  await shotPreview(page, `costs-${tag.replace(/\W+/g, '-')}`);
  await clickOn(edge, '#imp-spool-lines');
  ok(await page.waitFor(`/legt 2 /.test(${PREVIEW})`), `${tag}: without the tick both rows come`);
  ok(/zählt ihr Preis doppelt/.test(await page.inPage(PREVIEW)), `${tag}: and the note says what counts twice`);
  await page.inPage("document.querySelector('#modal').close()");
}

/** "Create" does what the tick says. */
async function creating(page, edge) {
  await openImport(page, 'costs', COSTS);
  await page.waitFor(BOX);
  await clickOn(edge, '#modal button[type=submit]');
  ok(await page.waitFor('/1 Rollen-Zeile ausgelassen/.test(document.body.innerText)') && await expenses() === 'Kleber', `ticked: only the other row (${await expenses()})`);
  await openImport(page, 'costs', COSTS);
  await page.waitFor(BOX);
  await clickOn(edge, '#imp-spool-lines');
  await page.waitFor(`/legt 1 /.test(${PREVIEW}) && /zählt ihr Preis doppelt/.test(${PREVIEW})`);
  await clickOn(edge, '#modal button[type=submit]');
  await page.waitFor(`!${BOX}`);
  ok(await expenses() === 'Kleber, Shop: 3 Rollen', `unticked: the roll line is created (${await expenses()})`);
}

await edgeSession('edge-imp-spools-', S, call, async (page, edge) => {
  ok(await page.open('#dash', APP_STARTED), 'the app stands');
  await eachScreen(edge, (screen) => costsWindow(page, edge, screen));
  await creating(page, edge);
  await openImport(page, 'spools', STOCK);
  ok(await page.waitFor(`/enthalten schon 1 Zeile über 60,00 € für Rollen/.test(${PREVIEW})`), `stock window warns (${await page.inPage(PREVIEW)})`);
  ok(await page.inPage("document.querySelector('#imp-spool-lines-row').hidden"), 'no box for the stock');
  await shotPreview(page, 'stock-warning');
});
