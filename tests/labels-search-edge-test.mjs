// Labels page (public/labels.js): a long list has a search and the storage location; "Alle" ticks only what is shown, and the chosen
// ones stay counted when they are filtered away. A short list looks as before. Without Edge: SKIPPED.
import './offline.mjs';
import { ok } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, screenSize } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer();
/** Add spools of one colour at one place. @param {string} color @param {string} location @param {number} n */
async function add(color, location, n) {
  for (let i = 0; i < n; i++) await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color, weight_g: 1000, status: 'new', location });
}
await add('Rot', 'Kiste 01', 3);
/* rows the list shows */
const shown = "document.querySelectorAll('#view label.item:not([hidden]) [data-labelid]').length";
/** Text of an element. */
const text = (/** @type {string} */ id) => `document.querySelector('${id}').textContent.trim()`;
const ready = "!!document.querySelector('#view [data-labelid]')";

/** Set a field and tell the page. @param {any} page @param {string} id @param {string} value */
const type = (page, id, value) => page.inPage(`(() => { const f = document.querySelector('${id}'); f.focus(); f.value = ${JSON.stringify(value)};
  f.dispatchEvent(new Event(f.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); })()`);
/** Tap an element. */
const click = (/** @type {any} */ page, /** @type {string} */ id) => page.inPage(`document.querySelector('${id}').click()`);

/** Search, location and "Alle" on the long list. @param {any} page */
async function choosing(page) {
  await page.open('#labels', ready);
  ok(await page.inPage("!document.querySelector('#label-q') && !document.querySelector('#label-loc')"), 'wenige Rollen: keine Suche');

  await add('Blau', 'Kiste 02', 9);
  await page.open('#labels', ready);
  await type(page, '#label-q', 'sunlu rot');
  ok(await page.inPage(shown) === 3, `Suche nach Hersteller und Farbe: ${await page.inPage(shown)}`);
  await type(page, '#label-q', 'Rolle 7');
  ok(await page.inPage(shown) === 1, `Suche nach der Nummer: ${await page.inPage(shown)}`);
  await type(page, '#label-q', '');
  await type(page, '#label-loc', 'Kiste 01');
  ok(await page.inPage(shown) === 3, `Lagerort: ${await page.inPage(shown)}`);
  await click(page, '#label-all');
  ok(await page.inPage(text('#label-n')) === '3', `„Alle“ wählt nur die gezeigten: ${await page.inPage(text('#label-n'))}`);
  await type(page, '#label-loc', 'Kiste 02');
  ok(await page.inPage(text('#label-n')) === '3', 'die Auswahl bleibt');
  ok(await page.inPage(text('#label-count')) === '9 von 12 gezeigt · 3 gewählt, davon 3 nicht gezeigt', await page.inPage(text('#label-count')));
}

/** Two printers with a unit of the same name: the choice names the printer. @param {any} page */
async function units(page) {
  for (const name of ['Werkbank', 'Regal']) {
    const printer = await call('POST', 'printers', { name, model: 'P1S' });
    await call('POST', 'ams_units', { name: 'AMS A', type: 'AMS 2 Pro', slots: 4, printer_id: printer.id });
  }
  await page.open('#labels', ready);
  const names = await page.inPage("[...document.querySelectorAll('#label-loc option')].map((o) => o.textContent).filter((t) => t.includes('AMS A')).sort().join('|')");
  ok(names === 'Regal · AMS A|Werkbank · AMS A', `Lagerort nennt den Drucker: ${names}`);
}

/** The window for new lids: the same search over the spools, ticked ones stay in sight. @param {any} page */
async function lids(page) {
  const rows = "[...document.querySelectorAll('#modal [data-lid]')].filter((r) => !r.hidden).length";
  await page.open('#stock', "!!document.querySelector('#b-caps') && state.spools.length === 12");
  await click(page, '#b-caps');
  ok(await page.waitFor("!!document.querySelector('#modal #lid-q')"), 'viele Rollen: Suche im Deckel-Fenster');
  ok(await page.inPage(rows) === 12, `alle Rollen ohne Deckel: ${await page.inPage(rows)}`);
  await type(page, '#lid-q', 'rot kiste 01');
  ok(await page.inPage(rows) === 3, `Suche nach Farbe und Ort: ${await page.inPage(rows)}`);
  await click(page, '#modal [data-lid]:not([hidden]) input');
  await type(page, '#lid-q', 'rolle 7');
  ok(await page.inPage(rows) === 2, `die angehakte Rolle bleibt sichtbar: ${await page.inPage(rows)}`);
  await page.inPage("document.querySelector('#modal').close()");
}

/** The words survive a new drawing and a reload. @param {any} page */
async function staying(page) {
  await type(page, '#label-q', 'blau');
  await page.inPage('route()');
  await page.settled();
  ok(await page.inPage("document.activeElement?.id === 'label-q' && document.activeElement.value === 'blau'"), 'neu gezeichnet: Wort und Cursor bleiben');
  await page.open('#labels', ready);
  ok(await page.inPage("document.querySelector('#label-q').value + '|' + document.querySelector('#label-loc').value") === 'blau|Kiste 02', 'nach Neuladen noch da');
  await type(page, '#label-q', 'gibt es nicht');
  ok(await page.inPage("!document.querySelector('#label-none-found').hidden"), 'ohne Treffer: „Nichts gefunden.“');
  await click(page, '#label-none');
}

await edgeSession('edge-labels-search-', S, call, async (page, edge) => {
  await screenSize(edge, 375, 812);
  await choosing(page);
  await staying(page);
  await lids(page);
  await units(page);
  await page.check('375 px', 'Etiketten', 375);
});
