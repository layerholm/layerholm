// One entry for working out a price (public/more.js, router.js): the tile "Preis ausrechnen" shows the choice "Schnell rechnen" or
// "Für ein Projekt (Angebot)", the expense page is called "Ausgaben", the print cost settings "Preise für die Berechnung". The old
// addresses and words still work. Without Edge: SKIPPED.
import './offline.mjs';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { freshEdgeApp } from './edge-app.mjs';
import { edgeSession, screenSize } from './edge-page.mjs';
import { mouseClick } from './edge-mouse.mjs';

const S = await freshEdgeApp();
const title = "document.querySelector('#title').textContent";
const tabs = "[...document.querySelectorAll('#subnav [data-sn]')].map((b) => b.textContent).join('|')";

/** The choice behind the tile, both ways and the old addresses. @param {any} page @param {any} edge */
async function priceChoice(page, edge) {
  await page.open('#more', "!!document.querySelector('#view .menu-tile[href=\"#calculator\"]')");
  await mouseClick(page, edge, '#view .menu-tile[href="#calculator"]', 'Kachel Preis ausrechnen');
  await page.waitFor("!!document.querySelector('#subnav [data-sn]')");
  ok(await edge.evalInPage(`${tabs}.startsWith('Schnell rechnen|Für ein Projekt')`), `oben die Wahl: ${await edge.evalInPage(tabs)}`);
  ok(await edge.evalInPage(`${title} === 'Preis ausrechnen'`), 'Seite heißt Preis ausrechnen');
  await mouseClick(page, edge, '#subnav [data-sn="calculation"]', 'Für ein Projekt');
  ok(await page.waitFor("location.hash === '#calculation' && !!document.querySelector('#calc-add')"), 'der Weg fürs Projekt ist da');
  await mouseClick(page, edge, '#calc-add', 'Projekt anlegen');
  await page.waitFor("!!document.querySelector('#modal [name=name]')");
  await edge.evalInPage("(() => { const i = document.querySelector('#modal [name=name]'); i.value = 'Halter'; "
    + "i.dispatchEvent(new Event('input', { bubbles: true })); })()");
  await mouseClick(page, edge, '#modal button[type="submit"]', 'Projekt speichern');
  ok(await page.waitFor("!document.querySelector('#modal[open]')"), 'Fenster zu');
  ok((await S.call('GET', 'projects')).body.some((p) => p.name === 'Halter'), 'Projekt steht auf dem Server');
  await mouseClick(page, edge, '#subnav [data-sn="calculator"]', 'Schnell rechnen');
  ok(await page.waitFor("location.hash === '#calculator' && !!document.querySelector('#view #pf-manual')"), 'der Schnellrechner ist da');
  await page.open('#projects', "!!document.querySelector('#subnav [data-sn]')");
  ok(await edge.evalInPage(`${tabs}.endsWith('Projekte')`), 'Projekte bleiben als Reiter');
}

/** The expense page and its button, saved on the server. @param {any} page @param {any} edge */
async function expenses(page, edge) {
  await page.open('#costs', "!!document.querySelector('#add-exp')");
  ok(await edge.evalInPage(`${title} === 'Ausgaben eintragen' && ${tabs}.split('|').includes('Ausgaben')`), 'die Seite sagt, was man dort tut, der Reiter heißt Ausgaben');
  await mouseClick(page, edge, '#add-exp', '+ Ausgabe eintragen');
  await page.waitFor("!!document.querySelector('#modal [name=description]')");
  ok(await edge.evalInPage("document.querySelector('#add-exp').textContent.includes('Ausgabe eintragen')"), 'Knopf sagt Ausgabe');
  await edge.evalInPage("(() => { for (const [n, v] of [['description', 'Messingdüse'], ['category', 'Zubehör'], ['price', '9,50']]) { "
    + "const i = document.querySelector(`#modal [name=${n}]`); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); } })()");
  await mouseClick(page, edge, '#modal button[type="submit"]', 'Ausgabe speichern');
  ok(await page.waitFor("!document.querySelector('#modal[open]')"), 'Fenster zu');
  ok((await S.call('GET', 'expenses')).body.some((e) => e.description === 'Messingdüse' && e.price === 9.5), 'Ausgabe steht auf dem Server');
  const oldWord = 'Kosten';
  await page.open(`#help?q=${oldWord}`,"!!document.querySelector('#view a.menu-tile')");
  ok(await edge.evalInPage("[...document.querySelectorAll('#view a.menu-tile')].some((a) => a.getAttribute('href') === '#costs')"),
    'die Suche findet die Seite unter dem alten Wort');
}

/** The settings card has the new name, the old word finds it, the price field saves. @param {any} page @param {any} edge */
async function priceSettings(page, edge) {
  await page.open('#settings', "!!document.querySelector('#set-form')");
  const found = await edge.evalInPage("(() => { const i = document.querySelector('#set-search'); i.value = 'Druckkosten'; "
    + "i.dispatchEvent(new Event('input', { bubbles: true })); "
    + "return [...document.querySelectorAll('.set-grp')].filter((g) => !g.hidden).map((g) => g.querySelector('summary').textContent).join('#'); })()");
  ok(found.includes('Preise für die Berechnung'), `„Druckkosten“ findet die Gruppe: ${found.slice(0, 200)}`);
  ok(await edge.evalInPage("!document.querySelector('#view').textContent.includes('Einstellungen › Druckkosten')"), 'kein Verweis auf den alten Namen');
  await page.open('#settings?g=costs&f=set-form', "!!document.querySelector('#set-form [name=power_price]')");
  await page.settled();
  await mouseClick(page, edge, '#set-form [name="power_price"]', 'Feld Strompreis'); // the form remembers its values at the first touch
  await edge.evalInPage("(() => { const i = document.querySelector('#set-form [name=power_price]'); i.value = '0,37'; "
    + "i.dispatchEvent(new Event('input', { bubbles: true })); })()");
  await mouseClick(page, edge, '#set-form > button[type="submit"]', 'Preise speichern');
  ok(await waitUntil(async () => Number((await S.call('GET', 'settings')).body.power_price) === 0.37), 'der Preis steht auf dem Server');
}

await edgeSession('edge-price-', S.app, S.call, async (page, edge) => {
  await setFeatures(S.call, { calculator: true, projects: true, quotation: true, costs: true });
  await screenSize(edge, 375, 800);
  await priceChoice(page, edge);
  await expenses(page, edge);
  await priceSettings(page, edge);
});
