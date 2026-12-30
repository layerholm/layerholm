// The buttons above the roll list (public/stock.js): two ways to add, everything else behind "Werkzeuge ▾". The tools stay
// reachable through the search and "Lager-Werkzeuge", and "Auswählen" is visible and ends with one tap. Without Edge: SKIPPED.
import './offline.mjs';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { freshEdgeApp } from './edge-app.mjs';
import { edgeSession, screenSize } from './edge-page.mjs';
import { mouseClick } from './edge-mouse.mjs';

const S = await freshEdgeApp();
/** Is it drawn? @param {string} selector */
const shown = (selector) => `!!document.querySelector('${selector}')?.getClientRects().length`;
const above = "[...document.querySelectorAll('#view > .btn-row > .btn')].filter((b) => b.getClientRects().length)"
  + ".map((b) => b.childNodes[0].textContent.trim()).join('|')";
const listReady = "!!document.querySelector('#b-tools') && !!document.querySelector('#stock-list .group-head')";
const closeWindow = "document.querySelector('#modal[open]')?.close()";

/** Open the tools and tap one of them. @param {any} page @param {any} edge @param {string} selector @param {string} what */
async function tool(page, edge, selector, what) {
  await mouseClick(page, edge, '#b-tools', 'Werkzeuge');
  ok(await page.waitFor(shown(selector)), `${what}: unter „Werkzeuge“`);
  await mouseClick(page, edge, selector, what);
  ok(await edge.evalInPage("document.querySelector('#stock-tool-row') === null || document.querySelector('#stock-tool-row').hidden"),
    `${what}: die Werkzeuge gehen wieder zu`);
}

/** Three buttons only; the tools still work. @param {any} page @param {any} edge */
async function buttons(page, edge) {
  await page.open('#stock', listReady);
  await page.settled();
  const names = await edge.evalInPage(above);
  ok(names === '+ Ware einbuchen|+ Einzelne Rolle|Werkzeuge ▾', `nur drei Knöpfe: ${names}`);
  await tool(page, edge, '#b-space', 'Platz');
  ok(await page.waitFor("!!document.querySelector('#modal[open]')"), 'Fenster „Platz“ ist offen');
  await edge.evalInPage(closeWindow);
  await mouseClick(page, edge, '#add-single', 'Einzelne Rolle');
  ok(await page.waitFor("!!document.querySelector('#modal[open] [name=material]')"), 'Fenster für die neue Rolle');
  await edge.evalInPage(closeWindow);
}

/** Selecting is visible, books on the server and ends with one tap, also when the page is left. @param {any} page @param {any} edge */
async function selecting(page, edge) {
  await page.open('#stock', listReady);
  await page.settled();
  await tool(page, edge, '#b-sel', 'Auswählen');
  ok(await page.waitFor(`${shown('#sel-bar [data-sa="end"]')} && ${shown('#stock-list [data-sel]')}`), 'Leiste und Haken sind da');
  await mouseClick(page, edge, '#stock-list [data-sel]', 'Rolle anhaken');
  await mouseClick(page, edge, '#sel-bar [data-sa="dry"]', 'Heute getrocknet');
  ok(await waitUntil(async () => (await S.call('GET', 'spools')).body.some((s) => s.dried_at)), 'getrocknet steht auf dem Server');
  await mouseClick(page, edge, '#sel-bar [data-sa="end"]', 'Auswählen beenden');
  ok(await page.waitFor("!document.querySelector('#sel-bar') && !document.querySelector('#stock-list [data-sel]')"), 'ein Tipp beendet');
  await tool(page, edge, '#b-sel', 'Auswählen noch einmal');
  await tool(page, edge, '#stock-tool-row a[href="#stocktaking"]', 'Inventur');
  ok(await page.waitFor("location.hash === '#stocktaking' && !document.querySelector('#sel-bar')"), 'auf der Inventur keine Auswahlleiste');
}

/** The search and "Lager-Werkzeuge" lead to the same tools. @param {any} page @param {any} edge */
async function otherWays(page, edge) {
  const word = 'Farbmischer';
  await page.open(`#help?q=${word}`,"!!document.querySelector('#view a.menu-tile')");
  await mouseClick(page, edge, '#view a.menu-tile[href="#stock?do=mix"]', 'Suchtreffer Farbmischer');
  ok(await page.waitFor("location.hash === '#stock' && !!document.querySelector('#modal[open]')"), 'Farbmischer ist offen');
  await edge.evalInPage(closeWindow);
  await page.open('#stock-tools', "!!document.querySelector('#view a[href=\"#stock?do=select\"]')");
  await page.settled();
  await mouseClick(page, edge, '#view a[href="#stock?do=select"]', 'Auswählen aus Lager-Werkzeuge');
  ok(await page.waitFor("location.hash === '#stock' && !!document.querySelector('#sel-bar')"), 'Auswählen läuft');
  await page.open('#stock-tools', "!!document.querySelector('#view a[href=\"#stock?do=caps\"]')");
  await mouseClick(page, edge, '#view a[href="#stock?do=caps"]', 'QR-Codes aus Lager-Werkzeuge');
  ok(await page.waitFor("!!document.querySelector('#modal[open]')"), 'Fenster für die QR-Codes');
}

await edgeSession('edge-tools-', S.app, S.call, async (page, edge) => {
  await setFeatures(S.call, { bulk_actions: true, color_mixer: true, stocktake: true });
  for (const color of ['Rot', 'Blau']) {
    await S.call('POST', 'spools', { manufacturer: 'Polymaker', material: 'PLA', color, weight_g: 1000, status: 'opened' });
  }
  await screenSize(edge, 375, 800);
  await buttons(page, edge);
  await selecting(page, edge);
  await otherWays(page, edge);
});
