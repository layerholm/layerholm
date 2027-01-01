// Month and year review in the browser: the summary picture with one big number and the colours, the tile „Strecke“, saving as an image on the
// device. The picture holds no amounts and no names of prints or customers. Phone and desktop, light and dark.
import './offline.mjs';
import { ok } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen, edgeCookie } from './edge-cdp.mjs';
import { loginTestAccounts } from './roles-fixture.mjs';
import { spoolCreate } from './mqtt-stub.mjs';

requireEdge();
const { S, call } = await ownerServer();
const day = new Date().toISOString().slice(0, 10), year = day.slice(0, 4);
/** A spool of a colour. @param {string} color @param {string} hex @param {string} material */
const newSpool = (color, hex, material) => spoolCreate(async (...a) => ({ body: await call(...a) }), { manufacturer: 'Acme', color, color_hex: hex, material });
const colors = [['Schwarz', '#111111', 'PLA', 640], ['Weiß', '#ffffff', 'PLA', 310], ['Rot', '#d11a1a', 'PETG', 190], ['Blau', '#1a4fd1', 'ABS', 120],
  ['Grün', '#1a9b3c', 'PLA', 60], ['Gelb', '#f2c200', 'PLA', 30]];
let total = 0;
for (const [color, hex, material, grams] of /** @type {[string, string, string, number][]} */ (colors)) {
  const spool = await newSpool(color, hex, material);
  await call('POST', 'prints', { name: `Geschenk für Familie Beispiel ${color}`, date: day, duration_s: 7200, items: [{ spool_id: spool.id, grams }] });
  total += grams;
}

/** Every text the summary picture writes. @param {any} page @param {string} label @returns {Promise<string>} */
const written = (page, label) => page.inPage(`(() => { const texts = [], proto = CanvasRenderingContext2D.prototype, plain = proto.fillText;
  proto.fillText = function (t, ...rest) { texts.push(t); return plain.call(this, t, ...rest); };
  reviewPictureDraw(document.createElement('canvas'), window.sumData, ${JSON.stringify(label)});
  proto.fillText = plain; return texts.join('|'); })()`);
/** The names of files the page saves, collected instead of downloaded. @param {any} page */
const catchSaving = (page) => page.inPage(`(window.saved = [], HTMLAnchorElement.prototype.click = function () { window.saved.push(this.download); }, true)`);

/** One review page. @param {any} page @param {string} route @param {string} api @param {{ tag: string, width: number }} screen */
async function looked(page, route, api, { tag, width }) {
  await page.open(`#${route}`, `document.querySelector('[data-sum]')?.width === 600`);
  await page.settled();
  await page.check(tag, route, width);
  await page.shot(`${route}-${tag.replaceAll(' ', '-')}`);
  await page.inPage(`api('GET', '${api}').then((r) => (window.sumData = r, true))`);
  const texts = await written(page, 'Zeitraum');
  ok(/1,35\skg\|Filament verdruckt/.test(texts), `${tag}: ${route}: the picture leads with the weight (${texts})`);
  ok(/Schwarz\s47\s%.*sonstige Farben\s\d+\s%/.test(texts) && /Strecke \(ca\.\)/.test(texts) && /\d\s?k?m\|Strecke/.test(texts), `${tag}: ${route}: colours and distance`);
  ok(!/€|Beispiel|Geschenk/.test(texts), `${tag}: ${route}: no amounts, no names on the picture`);
}

/** What the focused element is: the attribute of a tile. */
const FOCUSED = `document.activeElement?.getAttribute('data-mropen')`;

/** The cards of the month as tiles: every card is there, two columns on the phone and three or four on the PC, a tap or Enter opens the picture
 * with its save button, closing gives the focus back.
 * @param {any} page
 * @param {any} edge
 * @param {{ tag: string, width: number }} screen */
async function monthTiles(page, edge, { tag, width }) {
  const seen = await page.inPage(`(() => { const all = [...document.querySelectorAll('[data-mropen]')], boxes = all.map((t) => t.getBoundingClientRect());
    return { ids: all.map((t) => t.dataset.mropen).join(), columns: new Set(boxes.map((b) => Math.round(b.left))).size, low: Math.min(...boxes.map((b) => b.height)),
      height: Math.round(document.querySelector('.mr-grid').getBoundingClientRect().height), buttons: all.every((t) => t.tagName === 'BUTTON'),
      said: all[0].innerText.replace(/\\s+/g, ' '), pictures: document.querySelectorAll('.mr-grid canvas').length }; })()`);
  ok(seen.ids === 'prints,hours,filament,distance,costs,favourite,longest,success', `${tag}: all cards are tiles (${seen.ids})`);
  ok(width < 600 ? seen.columns === 2 : seen.columns >= 3 && seen.columns <= 4, `${tag}: columns ${seen.columns}`);
  ok(seen.buttons && seen.low >= 44 && !seen.pictures, `${tag}: buttons of at least 44 px without big pictures (${seen.low})`);
  ok(seen.height < (width < 600 ? 800 : 400), `${tag}: the tiles stay compact (${seen.height} px)`);
  ok(/6 6 davon gelungen Bild ansehen/.test(seen.said), `${tag}: number, line under it, what a tap does (${seen.said})`);
  await cardWindow(page, edge, { tag, width });
}

/** The window of one card: opened with Enter, read aloud in full, saved, closed.
 * @param {any} page
 * @param {any} edge
 * @param {{ tag: string, width: number }} screen */
async function cardWindow(page, edge, { tag, width }) {
  await page.inPage(`document.querySelector('[data-mropen="costs"]').focus()`);
  for (const type of ['keyDown', 'keyUp']) await edge.dispatch('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await page.waitFor(`document.querySelector('#modal[open] canvas[data-mrc="costs"]')?.width === 600`);
  await page.settled();
  await page.check(tag, 'card window', width);
  await page.shot(`card-${tag.replaceAll(' ', '-')}`);
  const label = await page.inPage(`document.querySelector('#modal canvas').getAttribute('aria-label')`);
  ok(/^Kosten: .*€, .*Strom/.test(label), `${tag}: the reader hears every line of the picture (${label})`);
  await catchSaving(page);
  await page.inPage(`document.querySelector('#modal [data-mrsave="costs"]').click()`);
  await page.waitFor('window.saved.length === 1');
  ok(/^layerholm-\d{4}-\d\d-costs\.png$/.test(await page.inPage('window.saved[0]')), `${tag}: the single card is saved`);
  await page.inPage(`document.querySelector('#modal [data-close]').click()`);
  await page.waitFor(`!document.querySelector('#modal[open]')`);
  ok(await page.inPage(FOCUSED) === 'costs', `${tag}: the focus is back on the tile`);
}

/** "Nur ansehen" opens the tiles and saves, as before. @param {any} page @param {any} edge */
async function viewerMay(page, edge) {
  await loginTestAccounts(call, 'Lese-Passwort-123');
  await edgeCookie(edge, call.jar.v, S.H);
  await page.open('#stock', `document.querySelector('#view')`);
  await page.open('#monthreview', `document.querySelector('[data-mropen="prints"]')`);
  const shown = (/** @type {string} */ sel) => page.inPage(`(() => { const b = document.querySelector('${sel}'); return !!b && b.offsetParent !== null; })()`);
  ok(await shown('[data-mropen="prints"]'), 'Nur ansehen sees the tiles');
  await page.inPage(`document.querySelector('[data-mropen="prints"]').click()`);
  await page.waitFor(`document.querySelector('#modal[open] [data-mrsave="prints"]')`);
  ok(await shown('#modal [data-mrsave="prints"]'), 'and may save the picture');
}

await edgeSession('edge-review-picture-', S, call, async (page, edge) => {
  await eachScreen(edge, async (screen) => {
    await looked(page, 'year-review', `review?year=${year}`, screen);
    const tiles = await page.inPage(`[...document.querySelectorAll('.ledger-tile')].map((t) => t.innerText.replace(/\\s+/g, ' ')).join('|')`);
    ok(/ca\. [\d,]+ (k?m) Strecke etwa \d+ Fußballfelder lang/.test(tiles), `${screen.tag}: tile Strecke (${tiles.slice(0, 160)})`);
    ok(!/Filament verdruckt \d/.test(tiles), `${screen.tag}: the distance no longer hides below the weight`);
    await looked(page, 'monthreview', 'monthreview', screen);
    await monthTiles(page, edge, screen);
  });
  await page.open('#year-review', `document.querySelector('[data-sum]')?.width === 600`);
  await catchSaving(page);
  await page.inPage(`document.querySelector('[data-sumsave]').click()`);
  await page.waitFor('window.saved.length === 1');
  ok(await page.inPage('window.saved[0]') === `layerholm-${year}.png`, 'the year is saved as an image');
  const png = await page.inPage(`document.querySelector('[data-sum]').toDataURL()`);
  if (process.env.EDGE_SHOTS) (await import('node:fs')).writeFileSync(`${process.env.EDGE_SHOTS}/picture-year.png`, png.split(',')[1], 'base64');
  await viewerMay(page, edge);
});
