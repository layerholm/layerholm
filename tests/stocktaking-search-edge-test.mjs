// Stocktaking start page (public/stocktaking.js): with many storage locations a search; with few it looks as before. Without Edge: SKIPPED.
import './offline.mjs';
import { ok } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, screenSize } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer();
/** Add one storage location. @param {string} name */
const place = (name) => call('POST', 'locations', { name });
await place('Regal 1 Fach 01');
const shown = "[...document.querySelectorAll('#view .card [data-loc]:not([hidden])')].map((b) => b.dataset.loc).join('|')";
const ready = "!!document.querySelector('#view .card [data-loc]')";

/** Type into the search. @param {any} page @param {string} word */
const type = (page, word) => page.inPage(`(() => { const f = document.querySelector('#i-q'); f.focus(); f.value = ${JSON.stringify(word)};
  f.dispatchEvent(new Event('input', { bubbles: true })); })()`);

/** Twelve locations. @param {any} page */
async function many(page) {
  await page.open('#stocktaking', ready);
  await type(page, 'kiste 03');
  ok(await page.inPage(shown) === 'Kiste 03', `Suche: ${await page.inPage(shown)}`);
  ok(await page.inPage("document.querySelector('#i-count').textContent") === '1 von 12 Lagerorten', 'sagt, wie viele');
  await page.inPage('route()');
  await page.settled();
  ok(await page.inPage("document.activeElement?.id === 'i-q' && document.activeElement.value === 'kiste 03'"), 'neu gezeichnet: Wort und Cursor bleiben');
  await page.open('#stocktaking', ready);
  ok(await page.inPage(shown) === 'Kiste 03', 'nach dem Neuladen noch gesucht');
  await type(page, 'gibt es nicht');
  ok(await page.inPage("document.querySelector('#i-count').textContent") === 'Kein Lagerort passt.', 'sagt, dass nichts passt');
  await type(page, '');
}

await edgeSession('edge-stocktaking-search-', S, call, async (page, edge) => {
  await screenSize(edge, 375, 812);
  await page.open('#stocktaking', ready);
  ok(await page.inPage("!document.querySelector('#i-q')"), 'ein Lagerort: keine Suche');
  for (let i = 1; i <= 11; i++) await place(`Kiste ${String(i).padStart(2, '0')}`);
  await many(page);
  await page.check('375 px', 'Inventur', 375);
});
