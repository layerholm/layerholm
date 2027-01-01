// Shopping list in Edge (headless, DevTools protocol, 127.0.0.1 only): on a phone one button „Auf den Einkaufszettel“ holds the ways onto the list and
// every one of them still works, a wide screen shows the buttons themselves, the price legend stands below the list. 375 and 1280 px, light and dark.
// All data made up. EDGE_SHOTS=<folder> writes PNGs. Run: node tests/shop-add-edge-test.mjs
import { ok } from './helpers.mjs';
import { requireEdge, edgeSession, ownerServer, APP_STARTED } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer();
await call('POST', 'shopping', { kind: 'spool', qty: 2, manufacturer: 'Sunlu', material: 'PLA', color: 'Rot', url: 'http://127.0.0.1:9/a' });
let page;

const WAYS = ['s-add-spool', 's-add-other', 's-add-group', 's-suggest', 's-color-alarm'];
const READY = `${APP_STARTED} && !!document.querySelector('.shop-item')`;
/** Which of the ways, the big button and the price tools show, and whether the legend stands below the last entry. */
const LOOK = `(() => { const seen = (id) => document.getElementById(id)?.checkVisibility() === true, more = document.querySelector('#s-add > .filt-btn');
  return { ways: ${JSON.stringify(WAYS)}.filter(seen), tools: ['s-check-all', 's-ship'].filter(seen), more: more?.checkVisibility() === true,
    text: more?.textContent.trim() || '', height: more?.getBoundingClientRect().height || 0, open: more?.getAttribute('aria-expanded'),
    legend: document.querySelector('.legend').getBoundingClientRect().top > [...document.querySelectorAll('.shop-item')].pop().getBoundingClientRect().bottom }; })()`;

/** How many buttons of the entry stand in each row. */
const ROWS = `(() => { const rows = new Map(); for (const b of document.querySelectorAll('.shop-item .item-btns > *')) { const y = Math.round(b.getBoundingClientRect().top);
  rows.set(y, (rows.get(y) || 0) + 1); } return [...rows.values()]; })()`;

/** A phone: closed at first, one tap shows all five, each opens its window, a redraw keeps it open. @param {string} tag */
async function phone(tag) {
  const closed = await page.inPage(LOOK), rows = await page.inPage(ROWS);
  ok(rows.length === 1 || rows.at(-1) > 1, `${tag}: kein Knopf des Eintrags steht allein in einer Zeile (${rows})`);
  ok(closed.more && !closed.ways.length && closed.tools.length === 2, `${tag}: ein Knopf statt fünf, Preise prüfen und Versandkosten bleiben (${closed.ways})`);
  ok(closed.text === 'Auf den Einkaufszettel' && closed.height >= 44 && closed.open === 'false', `${tag}: „${closed.text}“, ${closed.height} px`);
  await page.shot(`einkauf-zu-${tag.replace(/ /g, '-')}`);
  await page.inPage(`document.querySelector('#s-add > .filt-btn').click()`);
  const open = await page.inPage(LOOK);
  ok(open.ways.length === WAYS.length && open.open === 'true', `${tag}: ein Tipp zeigt alle fünf Wege (${open.ways})`);
  await page.shot(`einkauf-auf-${tag.replace(/ /g, '-')}`);
  await page.inPage('renderPurchase().then(() => true)');
  ok((await page.inPage(LOOK)).ways.length === WAYS.length, `${tag}: beim Auffrischen bleibt es offen`);
  for (const id of WAYS) {
    await page.inPage(`document.getElementById('${id}').click()`);
    ok(await page.waitFor("!!document.querySelector('#modal[open]')"), `${tag}: ${id} öffnet sein Fenster`);
    await page.inPage(`(document.querySelector('#modal').close(), true)`);
  }
  await page.inPage(`document.querySelector('#s-add > .filt-btn').click()`);
  ok(!(await page.inPage(LOOK)).ways.length, `${tag}: derselbe Knopf schließt wieder`);
}

/** Both widths: the legend below the list; wide the five buttons themselves. @param {{ tag: string, width: number }} screen */
async function onScreen({ tag, width }) {
  await page.open('#purchase', READY);
  await page.settled();
  ok((await page.inPage(LOOK)).legend, `${tag}: Preis-Ampel steht unter der Liste`);
  await page.check(tag, 'Einkaufszettel', width);
  if (width < 700) return phone(tag);
  const look = await page.inPage(LOOK);
  ok(!look.more && look.ways.length === WAYS.length, `${tag}: am PC fünf Knöpfe, kein Sammelknopf (${look.ways})`);
  await page.shot(`einkauf-${tag.replace(/ /g, '-')}`);
}

await edgeSession('edge-shop-add-', S, call, async (helpers, edge) => {
  page = helpers;
  await eachScreen(edge, onScreen);
  await eachScreen(edge, async ({ tag, width }) => {
    if (width >= 700) return;
    await page.open('#more', `${APP_STARTED} && !!document.querySelector('.menu-tile')`);
    await page.inPage(`(location.hash = '#purchase?f=s-suggest', true)`);
    ok(await page.waitFor(`document.getElementById('s-suggest')?.checkVisibility() === true`), `${tag}: „Zeig mir“ auf den Bestellvorschlag klappt auf`);
    await page.inPage(`document.querySelector('#s-add > .filt-btn').click()`);
  });
});
