// The start page in Edge (headless, DevTools protocol, 127.0.0.1 only): printers first with bar and large remaining time, three entries of
// „Wartet auf dich“, quiet tiles in one card, forty printers stay a short tile, and an own order stays exactly as saved. 375 and 1280 px, light
// and dark. All data made up. EDGE_SHOTS=<folder> writes PNGs. Run: node tests/glance-layout-edge-test.mjs
import { ok, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession, ownerServer, APP_STARTED } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer();
await call('POST', 'demo/seed', {});
await setFeatures(call, { overview: true, printing: true, waiting_list: true, wishes: true, maintenance: true, queue: true, what_costs: true, product_stock: true,
  delivery_date: true, humidity: true, scale: true, shopping: true });
let page;

const READY = `${APP_STARTED} && !!document.querySelector('.glance-grid [data-tile]')`;
/** What the page shows: the tiles in document order, the lines of the quiet card, the waiting rows. */
const LOOK = `(() => { const grid = document.querySelector('.glance-grid'); return {
  order: [...grid.querySelectorAll(':scope > .glance-tile')].map((t) => t.dataset.tile || 'quiet'),
  quiet: [...grid.querySelectorAll('.glance-quiet-line')].map((l) => l.dataset.tile),
  waiting: grid.querySelectorAll('[data-tile="waiting"] .waiting-row').length,
  all: grid.querySelector('[data-tile="waiting"] a.btn')?.textContent || '',
  edit: (() => { const b = document.querySelector('#glance-edit'), r = b.getBoundingClientRect(); return { seen: b.checkVisibility(), h: r.height,
    below: r.top >= grid.getBoundingClientRect().bottom }; })() }; })()`;

/** Forty made-up printers instead of the real ones: the second one prints, the last three are troubled. */
const FORTY = `(() => { if (!window.realApi) window.realApi = window.api;
  const items = Array.from({ length: 40 }, (_, i) => ({ id: i + 1, name: 'Printer number ' + (i + 1) + ' with a rather long name in the hall', connected: true,
    state_label: i === 1 ? 'druckt' : 'bereit', percent: i === 1 ? 46 : null, remaining_min: i === 1 ? 83 : null, trouble: i > 36 }));
  window.api = async (m, u, b) => { const a = await window.realApi(m, u, b); if (u === 'glance') a.tiles.printers = { items }; return a; };
  return renderGlance().then(() => true); })()`;
/** The printer tile: rows that show, the fold and the large time. */
const PRINTERS = `(() => { const t = document.querySelector('[data-tile="printers"]');
  const rows = [...t.querySelectorAll('.item')].filter((r) => r.checkVisibility());
  const left = rows[0].querySelector('.glance-left b'), bar = rows[0].querySelector('.pr-bar i');
  return { shown: rows.length, first: rows.slice(0, 2).map((r) => r.querySelector('b').textContent.split(' ')[2]),
    fold: t.querySelector('.fold-kept > summary')?.textContent || '', height: t.getBoundingClientRect().height,
    time: left?.textContent || '', big: left ? parseFloat(getComputedStyle(left).fontSize) : 0,
    part: bar ? bar.getBoundingClientRect().width / bar.parentElement.getBoundingClientRect().width : 0 }; })()`;

/** Printers first, three waiting entries, the quiet card and the button to adjust. @param {{ tag: string, width: number }} screen */
async function defaultPage({ tag, width }) {
  await page.open('#glance', READY);
  await page.settled();
  const look = await page.inPage(LOOK);
  ok(look.order[0] === 'printers' && look.order[1] === 'waiting', `${tag}: Drucker zuerst, dann „Wartet auf dich“ (${look.order.slice(0, 3)})`);
  ok(look.waiting === 3 && /^Alle \d+ zeigen$/.test(look.all), `${tag}: drei Einträge und „Alle n zeigen“ (${look.waiting}, „${look.all}“)`);
  ok(look.order.at(-1) === 'quiet' && look.quiet.length >= 2 && look.quiet.every((id) => !look.order.includes(id)), `${tag}: Stilles in „Alles ruhig“ (${look.quiet})`);
  ok(look.edit.seen && look.edit.below && look.edit.h >= 44, `${tag}: „Kacheln anpassen“ sichtbar unter den Kacheln (${JSON.stringify(look.edit)})`);
  await page.check(tag, 'Startübersicht', width);
  await page.shot(`start-${tag.replace(/ /g, '-')}`);
  const total = Number(look.all.match(/\d+/)[0]);
  await page.inPage(`document.querySelector('[data-tile="waiting"] a.btn').click()`);
  ok(await page.waitFor(`document.querySelectorAll('.view .waiting-row').length === ${total}`), `${tag}: „Alle ${total} zeigen“ zeigt alle ${total}`);
}

/** Forty printers: five rows, the running and the troubled ones among them, the rest folded and still there after a redraw. @param {{ tag: string }} screen */
async function fortyPrinters({ tag }) {
  await page.open('#glance', READY);
  await page.inPage(FORTY);
  await page.settled();
  const short = await page.inPage(PRINTERS);
  ok(short.shown === 5 && /^Noch 35 Drucker$/.test(short.fold.trim()), `${tag}: fünf Drucker, der Rest zugeklappt (${short.shown}, „${short.fold.trim()}“)`);
  ok(short.first[0] === '2' && short.first[1] === '38', `${tag}: laufender zuerst, dann die gestörten (${short.first})`);
  const time = short.time.replaceAll('\u00a0', ' ');
  ok(time === '1 h 23 min' && short.big > 20 && Math.abs(short.part - 0.46) < 0.03, `${tag}: große Restzeit und Balken bei 46 % (${JSON.stringify(short)})`);
  ok(short.height < 600, `${tag}: die Kachel bleibt kurz (${Math.round(short.height)} px)`);
  await page.shot(`start-40-${tag.replace(/ /g, '-')}`);
  await page.inPage(`document.querySelector('[data-tile="printers"] .fold-kept > summary').click()`);
  ok((await page.inPage(PRINTERS)).shown === 40, `${tag}: aufgeklappt stehen alle 40 da`);
  await page.inPage('renderGlance().then(() => true)');
  ok((await page.inPage(PRINTERS)).shown === 40, `${tag}: beim Auffrischen bleibt es offen`);
  await page.inPage(`(sessionStorage.clear(), window.api = window.realApi, true)`);
}

/** An own order with a hidden tile: exactly that, no quiet card. */
async function ownOrder() {
  const available = (await call('GET', 'glance')).available;
  const order = [...available].reverse(), hidden = ['stock_total'];
  await call('PUT', 'glance/layout', { order, hidden });
  await page.open('#glance', READY);
  await page.settled();
  const look = await page.inPage(LOOK);
  const want = order.filter((id) => !hidden.includes(id));
  ok(!look.quiet.length && look.order.join() === want.filter((id) => look.order.includes(id)).join(), `Eigene Ordnung gilt unverändert (${look.order})`);
  ok(look.order.length >= want.length - 3 && !look.order.includes('stock_total'), 'ausgeblendet bleibt ausgeblendet, sonst fehlt nur Doppeltes');
  ok(look.waiting === 3, 'auch hier drei Einträge');
  await page.inPage(`document.querySelector('#glance-edit').click()`);
  ok(await page.waitFor(`document.querySelectorAll('.glance-edit-row').length === ${available.length}`), '„Kacheln anpassen“ zeigt alle Kacheln');
  await page.inPage(`document.querySelector('#glance-done').click()`);
}

/** „Standardordnung“ asks first, forgets only the own choice on the server and brings „Alles ruhig“ back. */
async function backToStandard() {
  await call('POST', 'users', { name: 'work', password: 'Password-for-the-test-9', role: 'workshop' });
  await call('POST', 'auth/login', { name: 'work', password: 'Password-for-the-test-9' }, 'w');
  await call('PUT', 'glance/layout', { hidden: ['stock_total'] }, 'w');
  await page.open('#glance', READY);
  await page.inPage(`document.querySelector('#glance-edit').click()`);
  ok(await page.waitFor(`document.querySelector('#glance-standard')?.getBoundingClientRect().height >= 44`), 'Knopf „Standardordnung“ beim Anpassen');
  await page.inPage(`(window.asked = [], window.confirm = (q) => { window.asked.push(q); return false; }, document.querySelector('#glance-standard').click(), true)`);
  ok(await page.inPage('window.asked.length === 1') && (await call('GET', 'glance')).layout.own, 'Rückfrage, bei „Abbrechen“ bleibt die eigene Ordnung');
  await page.inPage(`(window.confirm = () => true, document.querySelector('#glance-standard').click(), true)`);
  ok(await page.waitFor(`!document.querySelector('#glance-standard') && !!document.querySelector('#glance-done')`), 'danach gibt es den Knopf nicht mehr');
  const mine = (await call('GET', 'glance')).layout;
  ok(!mine.own && !mine.hidden.length && mine.order[0] === 'printers', `der Server hat die eigene Wahl vergessen (${mine.order.slice(0, 2)})`);
  ok((await call('GET', 'glance', undefined, 'w')).layout.own, 'die Wahl des anderen Kontos bleibt');
  await page.inPage(`document.querySelector('#glance-done').click()`);
  ok(await page.waitFor(`!!document.querySelector('.glance-quiet-line')`), '„Alles ruhig“ ist wieder da');
}

await edgeSession('edge-glance-layout-', S, call, async (helpers, edge) => {
  page = helpers;
  await eachScreen(edge, defaultPage);
  await eachScreen(edge, fortyPrinters);
  await ownOrder();
  await backToStandard();
});
