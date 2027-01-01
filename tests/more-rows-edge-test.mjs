// „Mehr“ in Edge (headless, DevTools protocol, 127.0.0.1 only): one row per target without its explanation, in columns on a wide screen with the
// headings in one line, and the search still finds every page by the words of the old explanations. 375, 768 and 1280 px, light and dark.
// EDGE_SHOTS=<folder> writes PNGs. Run: node tests/more-rows-edge-test.mjs
import { ok, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession, ownerServer, screenSize, APP_STARTED } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer();
await setFeatures(call, { overview: true, waiting_list: true, wishes: true, invoicing: true, calculator: true, labels: true, nfc: true, qr: true });
let page;

const READY = `${APP_STARTED} && !!document.querySelector('#more-menu .menu-tile')`;
/** The rows of the menu: texts left over, height, order below each other, columns and the top of each column's first heading. */
const LOOK = `(() => { const rows = [...document.querySelectorAll('#more-menu .menu-grid .menu-tile')].filter((t) => t.checkVisibility());
  const boxes = rows.map((r) => r.getBoundingClientRect());
  const groups = [...document.querySelectorAll('#more-menu > .menu-group')].map((g) => g.getBoundingClientRect());
  const lefts = [...new Set(groups.map((g) => Math.round(g.left)))];
  return { rows: rows.length, explained: rows.filter((r) => r.querySelector('.muted')).length, low: boxes.filter((b) => b.height < 44).length,
    width: new Set(boxes.map((b) => Math.round(b.left))).size, columns: lefts.length,
    heads: new Set(groups.slice(0, lefts.length).map((g) => Math.round(g.top))).size, top: document.querySelectorAll('.menu-top .menu-tile').length }; })()`;
/** Words of the menu's explanations the search does not know for their page. */
const LOST = `(() => { const index = helpBuildIndex(), lost = [];
  for (const [go, , , text] of [...MORE_TOP, ...MORE_MENU.flatMap(([, tiles]) => tiles)]) {
    const found = index.pages.find((p) => p.go === go);
    for (const word of helpQueryWords(text)) if (go !== '#help' && !found?.s.includes(word)) lost.push(go + ' ' + word);
  }
  return lost; })()`;

/** One screen. @param {{ tag: string, width: number }} screen */
async function onScreen({ tag, width }) {
  await page.open('#more', READY);
  await page.settled();
  const look = await page.inPage(LOOK);
  ok(look.rows > 10 && !look.explained && !look.low && look.top === 4, `${tag}: eine Zeile je Ziel, 44 px, vier Knöpfe oben (${JSON.stringify(look)})`);
  ok(width < 900 ? look.width === 1 : look.columns === 3 && look.heads === 1, `${tag}: ${width < 900 ? 'untereinander' : 'Spalten, Überschriften auf einer Höhe'}`);
  await page.check(tag, 'Mehr', width);
  await page.shot(`mehr-${tag.replace(/ /g, '-')}`);
}

await edgeSession('edge-more-rows-', S, call, async (helpers, edge) => {
  page = helpers;
  await eachScreen(edge, onScreen);
  await screenSize(edge, 768, 1024);
  await onScreen({ tag: '768 px light', width: 768 });
  const lost = await page.inPage(LOST);
  ok(!lost.length, `die Suche kennt jedes Wort der alten Erklärsätze (${lost.slice(0, 12)})`);
  await page.inPage(`(() => { const q = document.querySelector('#more-q input'); q.value = 'XRechnung'; q.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  ok(await page.waitFor(`!!document.querySelector('#more-hits a[href="#invoices"]') && document.querySelector('#more-menu').hidden
    && !document.querySelector('#more-menu').checkVisibility()`), '„XRechnung“ findet die Rechnungen, das Menü weicht den Treffern');
  await page.open('#more', READY);
  await page.inPage(`document.querySelector('#more-menu .menu-tile[href="#colors"]').click()`);
  ok(await page.waitFor(`location.hash === '#colors'`), 'eine Zeile führt auf ihre Seite');
});
