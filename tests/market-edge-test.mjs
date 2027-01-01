// Market sales in the browser: pack, stand, count, preview, close and take back by clicking; both widths, light and dark.
// LAYERHOLM_SHOTS=<folder> writes a picture of every screen.
import crypto from 'node:crypto';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { edgeStop, edgeCookie, edgeOpen, edgeShot, edgeClean, eachScreen, ERROR_CATCHER } from './edge-cdp.mjs';
import { pageStart, open } from './product-edge-page.mjs';

const SHOTS = process.env.LAYERHOLM_SHOTS || '';
const { S, api, start, edge, run, click, until, save } = await pageStart('edge-market-');
/** A file name from a screen. @param {string} name @param {string} tag */
const shot = (name, tag) => edgeShot(edge, SHOTS, `${name}-${tag.replace(/ /g, '-')}`);
/** Check and picture the screen at both widths, light and dark. @param {string} name */
const screens = (name) => eachScreen(edge, async ({ tag, width }) => {
  await edgeClean(edge, ok, `${tag}: ${name}`, width);
  await shot(name, tag);
});
/** Type into the n-th field a selector finds. @param {string} selector @param {string} value @param {number} [n] */
const type = (selector, value, n = 0) => run(`(() => { const f = document.querySelectorAll(${JSON.stringify(selector)})[${n}];
  f.value = ${JSON.stringify(value)}; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
/** The markets on the server. */
const markets = async () => (await api('GET', 'products/markets')).body.markets;
/** The first variant. */
const red = async () => (await api('GET', 'products')).body.products[0].variants[0];
try {
  await api('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await api('PUT', 'settings', { usage_type: 'selling' });
  await setFeatures(api, { product_stock: true, labels: true, market_sales: true });
  const dose = (await api('POST', 'products', { name: 'Dose mit Schraubdeckel und langem Namen', variants: [{ name: 'Rot', color_hex: '#dd2222' },
    { name: 'Blau', color_hex: '#2222dd' }] })).body.id;
  for (const [i, v] of (await api('GET', 'products')).body.products[0].variants.entries()) {
    await api('POST', `products/${dose}/moves`, { variant_id: v.id, kind: 'opening', qty: [12, 7][i] });
  }
  await edgeCookie(edge, api.jar.a.split('; ')[0], S.H);
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
  await edgeOpen(edge, `${S.H}/#products`, 'document.querySelector("#mkt-add")');
  await run('window.confirm = () => true');

  await click('#mkt-add');
  ok(await until(`${open} && document.querySelector('#mkt-rows .mkt-row')`), '„＋ Markt“ öffnet die Kiste');
  await type('#modal [name=name]', 'Herbstmarkt Musterstadt');
  await type('#mkt-rows [data-k=qty]', '8');
  await type('#mkt-rows [data-k=price]', '4,50');
  await type('#mkt-rows [data-k=qty]', '5', 1);
  await type('#mkt-rows [data-k=price]', '3', 1);
  await screens('pack');
  await save();
  ok(await until('document.querySelector("[data-mkt^=close]")') && (await red()).market === 8, 'Speichern packt ein: 8 Rote auf dem Markt');
  await screens('page');

  // the pages to print open on their own and find their script and the way back
  const id = (await markets())[0].id;
  await edgeOpen(edge, `${S.H}/api/products/markets/${id}/list.html`, 'document.querySelector("table")');
  ok(await run(`new URL(document.querySelector('a').getAttribute('href'), location).pathname === '/'
    && [...document.scripts].some((s) => s.src === location.origin + '/print-page.js')`),
    'Packliste: Zurück und Druckskript zeigen an den Anfang');
  await screens('list');
  const tags = (await markets())[0].items.map((i) => i.id).join(',');
  await edgeOpen(edge, `${S.H}/api/labels/sheet.html?kind=price&ids=${tags}&format=62x29`, 'document.querySelector("svg")');
  await shot('tags', '1280 px light');
  ok(await run('[...document.querySelectorAll("svg")].some((s) => s.textContent.includes("4,50"))'), 'Preisschild zeigt den Preis');
  await edgeOpen(edge, `${S.H}/#products`, 'document.querySelector("[data-mkt^=close]")');
  await run('window.confirm = () => true');
  await click('[data-mkt^=close]');
  ok(await until(`${open} && document.querySelector('#modal [name^=rest_]')`), '„Abrechnen“ öffnet das Zählen');
  await type('#modal [name^=rest_]', '2');
  await type('#modal [name^=gifted_]', '1');
  await type('#modal [name^=rest_]', '0', 1);
  await type('#modal [name^=broken_]', '1', 1);
  await type('#modal [name=card]', '6');
  await click('#modal button[type=submit]');
  ok(await until('document.querySelector("#mkt-money")'), 'Vorschau nur mit Karte');
  const half = await run('document.querySelector("#mkt-money").innerText.replace(/\\s+/g, " ")');
  ok(/Gezählt: 6,00/.test(half) && /In die Einnahmen kommen 6,00 €, das gezählte Geld \(Bargeld leer, zählt als 0 €\)/.test(half), `nur Karte: ${half}`);
  await screens('preview-card-only');
  await click('#modal [data-close]');
  await until(`!${open}`);
  await click('[data-mkt^=close]');
  ok(await until(`${open} && document.querySelector('#modal [name=cash]')`), 'Zählen wieder offen');
  await type('#modal [name=cash]', '30');
  await type('#modal [name=card]', '6');
  await screens('count');
  await click('#modal button[type=submit]');
  ok(await until('document.querySelector("#mkt-money")'), 'Vorschau erscheint');
  const money = await run('document.querySelector("#mkt-money").innerText.replace(/\\s+/g, " ")');
  ok(/9 Stück/.test(money) && /34,50/.test(money) && /36,00/.test(money) && /1,50/.test(money), `Zahlen der Vorschau: ${money}`);
  ok((await red()).sold === 0, 'die Vorschau bucht nichts');
  await screens('preview');
  await save();
  ok(await waitUntil(async () => (await red()).sold === 5 && !!(await markets())[0].closed_at, 10000), '„Abschließen“ bucht');
  ok(await until('document.querySelector("[data-fold=mkt-past], [data-mkt^=undo]")'), 'abgerechneter Markt steht in der Liste');
  await run('document.querySelectorAll("#view details").forEach((d) => { d.open = true; })');
  await screens('closed');
  await click('[data-mkt^=next]');
  ok(await until(`${open} && document.querySelector('#mkt-rows [data-k=qty]').value === '2'`), '„Nächster Tag“ packt den Rest wieder ein');
  ok(await run(`(() => { const day = document.querySelector('#modal [name=date]').value; const d = new Date('${(await markets())[0].date}T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + 1); return day === d.toISOString().split('T')[0]; })()`), '„Nächster Tag“ nimmt den Tag danach');
  await click('#modal [data-close]');
  await until(`!${open}`);
  await run('document.querySelectorAll("#view details").forEach((d) => { d.open = true; })');
  await click('[data-mkt^=undo]');
  ok(await waitUntil(async () => (await red()).sold === 0 && (await red()).market === 8, 10000), '„Zurücknehmen“ wirkt');
  await until('document.querySelector("[data-mkt^=pack]")');
  await click('[data-mkt^=pack]');
  ok(await until(`${open} && document.querySelector('#mkt-rows [data-k=qty]').value === '8'`), '„Kiste ändern“ zeigt die Stückzahl');
  await click('#modal [data-delete]');
  ok(await waitUntil(async () => !(await markets()).length && (await red()).market === 0, 10000), 'Auspacken macht die Teile frei');
} finally {
  await edgeStop(start);
  S.stop();
}
