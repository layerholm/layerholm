// Rating prints in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark: stars in the list, filter by stars and
// material, field "Bewertung" (rating) in the dialog (save), feature off = no stars and no filter row. Without Edge: skipped.
import crypto from 'node:crypto';
import { waitUntil, ok, startServer, client, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H, { strictMode: true });
let page, vase, clip;
const LIST = '#printer?t=history';
const TWO = "document.querySelectorAll('#d-list .item').length === 2";

/** Set input in the filter and trigger the change event. @param {string} id @param {string} value @returns {Promise<void>} */
async function setFilter(id, value) {
  await page.inPage(`(() => { const e = document.querySelector('${id}'); e.value = '${value}'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await page.settled();
}
/** List with stars and filter at one screen size. @param {string} tag @param {number} width @returns {Promise<void>} */
async function listAndFilter(tag, width) {
  const file = tag.replace(/ /g, '-');
  await page.inPage("localStorage.removeItem('printsUi')");
  ok(await page.open(LIST, TWO), `${tag}: Liste mit zwei Drucken`);
  const stars = await page.inPage("[...document.querySelectorAll('#d-list .stars')].map((e) => e.textContent).sort().join(',')");
  ok(stars === '★★★★★,★★☆☆☆', `${tag}: Sterne in der Liste (${stars})`);
  ok(await page.inPage("!!document.querySelector('#d-rating') && !!document.querySelector('#d-mat')"), `${tag}: Filterzeile steht`);
  await page.check(tag, 'Verlauf mit Sternen', width);
  await page.shot(`bewertung-liste-${file}`);
  await setFilter('#d-rating', '4');
  ok(await page.inPage("document.querySelectorAll('#d-list .item').length === 1 && document.querySelector('#d-list').textContent.includes('Vase')"),
    `${tag}: ab 4 Sternen: nur Vase`);
  await setFilter('#d-mat', 'PLA');
  ok(await page.inPage("document.querySelectorAll('#d-list .item').length === 0"), `${tag}: ab 4 Sternen und PLA: leer`);
  await page.shot(`bewertung-filter-${file}`);
  ok(await page.inPage("/Kein Druck passt zum Filter\\./.test(document.querySelector('#d-list').textContent)"), `${tag}: leer: der Filter findet nichts`);
  await page.check(tag, 'Filter ohne Treffer', width);
  await page.inPage("document.querySelector('[data-resetfilter]')?.click()");
  ok(await page.waitFor(`${TWO} && document.querySelector('#d-rating').value === '' && document.querySelector('#d-mat').value === ''`),
    `${tag}: „Filter zurücksetzen“ zeigt wieder beide Drucke`);
}
/** Dialog of a print: rating field present, save the value. @param {string} tag @param {number} width @returns {Promise<void>} */
async function dialog(tag, width) {
  await page.inPage("localStorage.removeItem('printsUi')");
  ok(await page.open(LIST, TWO), `${tag}: Filter zurückgesetzt`);
  await page.inPage("document.querySelector('#d-list .item').click()");
  ok(await page.waitFor("!!document.querySelector('#modal [name=rating]')"), `${tag}: Dialog hat das Feld Bewertung`);
  await page.check(tag, 'Dialog eines Drucks', width);
  await page.shot(`bewertung-dialog-${tag.replace(/ /g, '-')}`);
  await page.inPage("(() => { document.querySelector('#modal [name=rating]').value = '3'; document.querySelector('#modal form').requestSubmit(); })()");
  let saved = '';
  await waitUntil(async () => ['3,5', '2,3'].includes(saved = (await call('GET', 'prints')).map((p) => p.rating).sort().join(',')));
  ok(saved === '3,5' || saved === '2,3', `${tag}: Bewertung aus dem Dialog gespeichert (${saved})`);
  await call('PUT', `prints/${clip.id}`, { rating: 2 });
  await call('PUT', `prints/${vase.id}`, { rating: 5 });
}
try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  const petg = await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PETG', color: 'Weiß', price: 22, weight_g: 1000, status: 'new' });
  const pla = await call('POST', 'spools', { manufacturer: 'eSun', material: 'PLA', color: 'Rot', price: 18, weight_g: 1000, status: 'new' });
  vase = await call('POST', 'prints', { name: 'Vase', duration_s: 3600, items: [{ spool_id: petg.id, grams: 40 }] });
  clip = await call('POST', 'prints', { name: 'Clip', duration_s: 900, items: [{ spool_id: pla.id, grams: 5 }] });
  await call('PUT', `prints/${vase.id}`, { rating: 5 });
  await call('PUT', `prints/${clip.id}`, { rating: 2 });
  await edgeSession('edge-rating-', S, call, async (p, edge) => {
    page = p;
    await eachScreen(edge, async ({ tag, width }) => { await listAndFilter(tag, width); await dialog(tag, width); });
    await setFeatures(call, { print_rating: false });
    ok(await page.open(LIST, TWO), 'Funktion aus: Liste steht');
    ok(await page.inPage("!document.querySelector('#d-rating') && !document.querySelector('#d-list .stars')"), 'Funktion aus: keine Sterne, keine Filterzeile');
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
}
