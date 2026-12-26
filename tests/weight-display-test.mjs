// Weights of small rolls: below 1 kg every page shows whole grams ("50 g"), never a rounded "0,1 kg" or "0,05 kg", and the server delivers kg to
// the gram. Sample rolls of 50 g next to 250 and 1000 g: stock, statistics, reviews, empty spools and the paper
// label, the pages in Edge (headless, 127.0.0.1 only). Without Edge the page part is SKIPPED.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { EDGE } from './edge-cdp.mjs';
import { edgeSession } from './edge-page.mjs';
import { FEATURES } from '../layerholm/lib/core/features.js';
import { printOn } from './print-helper.mjs';

const S = await startServer();
const call = client(S.H);
const DAY = new Date().toISOString().slice(0, 10);
const MONTH = DAY.slice(0, 7);
/** A kg value below 1 written out, e.g. "0,1 kg". */
const SMALL_KG = /(?<![\d.,])0,\d+[ -]kg/g;
/** New spool. @param {number} weight @param {object} [more] @returns {Promise<any>} */
const addSpool = async (weight) =>
  (await call('POST', 'spools', { manufacturer: 'Unger', material: 'PLA', color: `W${weight}`, weight_g: weight, price: 2, purchase_date: DAY })).body;
/** Body of a GET. @param {string} route @returns {Promise<any>} */
const get = async (route) => (await call('GET', route)).body;

/**
 * Visible text of a page, all sections unfolded, plus everything drawn on canvases (month review cards).
 * @param {any} page
 * @param {any} edge
 * @param {string} route
 * @returns {Promise<string>}
 */
async function textOf(page, edge, route) {
  await page.open(`#${route}`, "document.readyState === 'complete' && !!document.querySelector('#view')?.children.length");
  await page.waitFor("!document.querySelector('.loading, .spinner') && !document.querySelector('#view').innerText.includes('lädt')");
  await edge.evalInPage("document.querySelectorAll('details').forEach((d) => { d.open = true; })");
  return (await edge.evalInPage("document.querySelector('#view').innerText + ' ' + (window.__drawn || []).join(' ')")).replace(/\u00a0/g, ' ');
}

/**
 * Every page shows the expected weights and no kg value below 1.
 * @param {any} page
 * @param {any} edge
 * @param {Array<[string, RegExp]>} wanted route and what it has to show
 * @returns {Promise<void>}
 */
async function checkPages(page, edge, wanted) {
  for (const [route, expected] of wanted) {
    const text = await textOf(page, edge, route);
    const small = text.match(SMALL_KG);
    if (process.env.WEIGHT_DEBUG) console.log(route, text);
    ok(expected.test(text) && !small, `#${route}: zeigt ${expected}${small ? `, aber auch ${small.join(', ')}` : ''}${expected.test(text) ? '' : ` … ${text.slice(0, 300)}`}`);
  }
}

/** Server figures with only the 50 g sample used. @returns {Promise<void>} */
async function figures() {
  const month = await get(`monthreview?month=${MONTH}`);
  ok(month.kg === 0.012, `Monatsrückblick: 12 g sind 0,012 kg, nicht auf 10 g gerundet (${month.kg})`);
  const year = await get('review');
  ok(year.kg === 0.012 && year.bought.kg === 0.05, `Jahresrückblick: verdruckt 0,012, gekauft 0,05 kg (${year.kg} / ${year.bought.kg})`);
  const statistics = await get('printplus/overview?period=6m');
  ok(statistics.total.kg === 0.012, `Druckstatistik: 0,012 kg (${statistics.total.kg})`);
  const id = (await get('spools'))[0].id;
  for (const route of [`labels/label.svg?id=${id}`, `labels/item.svg?kind=spool&id=${id}`]) {
    const answer = await call('GET', route);
    ok(answer.status === 200 && /Unger/.test(answer.text) && !answer.text.match(SMALL_KG), `Etikett der Probe ohne gerundetes Kilogramm (${route}: ${answer.status})`);
  }
}

try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, Object.fromEntries(FEATURES.map((f) => [f.key, true])));
  const sample = await addSpool(50);
  await printOn(call, 'Klein', DAY, { items: [{ spool_id: sample.id, grams: 12 }] });
  await figures();
  await call('POST', 'emptyspools', { manufacturer: 'Unger', name: 'Mini', size_g: 50, count: 1 });
  await call('POST', 'emptyspools', { manufacturer: 'Sunlu', name: 'Viertel', size_g: 250, count: 1 });
  await call('POST', 'emptyspools', { manufacturer: 'Sunlu', name: 'Kilo', size_g: 1000, count: 1 });
  const session = EDGE ? edgeSession : null;
  if (session) {
    await session('edge-weight-', S, call, async (page, edge) => {
      await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: `window.__drawn = []; const draw = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) { window.__drawn.push(String(text)); return draw.call(this, text, ...rest); };` });
      await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: 375, height: 900, deviceScaleFactor: 1, mobile: true });
      // only the sample in stock and printed
      await checkPages(page, edge, [['glance', /38 g/], ['analysis', /12 g/], ['print-statistics', /12 g/], ['monthreview', /12 g/], ['year-review', /12 g/],
        ['badges', /12 g von 1 kg/],
        ['empty-spools', /50 g[\s\S]*250 g|250 g[\s\S]*50 g/]]);
      await addSpool(250);
      await addSpool(1000);
      await checkPages(page, edge, [['glance', /1,3 kg/], ['empty-spools', /1 kg/], ['year-review', /1,3 kg/]]);
    });
  } else {
    console.log('SKIPPED: Edge nicht gefunden');
    await S.stop();
  }
} catch (err) {
  ok(false, `Fehler: ${err.stack || err.message}`);
  await S.stop();
}
