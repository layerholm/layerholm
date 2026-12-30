// Design findings of audit run 2 (gl4), measured in a real browser (Edge headless, 127.0.0.1 only). Without Edge: SKIPPED. EDGE_SHOTS=<folder> writes PNGs.
import { allFeatures, seed } from './every-button.mjs';
import { startFakeMoonraker } from './fake-moonraker.mjs';
import { requireEdge, edgeSession, screenSize, APP_STARTED } from './edge-page.mjs';
import { startWithApp } from './gateway-helpers.mjs';
import { ok } from './helpers.mjs';

requireEdge();
const h = await startWithApp('lh-design2-');
const { call, app } = h;
const printer = await startFakeMoonraker('design2');
let page, edge;

/** A page that has been drawn. @param {string} route @param {string} [ready] */
const shown = (route, ready = "!!document.querySelector('#view').children.length && !document.querySelector('#view .spinner')") =>
  page.open(route, `${APP_STARTED} && ${ready}`);

/** Style glass: a tab that was never open has the same colour as one that was (it has no class attribute yet). */
async function glassTabs() {
  await screenSize(edge, 1280, 900);
  await shown('#stock');
  for (const style of ['glass', 'mac']) {
    const colors = await page.inPage(`(() => { document.documentElement.dataset.style = '${style}';
      const tab = document.querySelector('.tabbar a[data-tab="purchase"]'); tab.style.transition = 'none';
      tab.removeAttribute('class'); const never = getComputedStyle(tab).color;
      tab.setAttribute('class', ''); return [never, getComputedStyle(tab).color]; })()`);
    ok(colors[0] === colors[1], `${style}: tab colour does not depend on a former visit (${colors})`);
  }
  await page.inPage('delete document.documentElement.dataset.style');
}

/** A closed subsection takes its own buttons along (a card with its own heading, drawn later, is not one of them); only a button that sends the whole form stays outside. */
async function foldedButtons() {
  await screenSize(edge, 375, 900);
  await shown('#settings', "!!document.querySelector('.sub-fold') && !!document.querySelector('#usage-guest-save')");
  const loose = await page.inPage(`[...document.querySelectorAll('.set-grp .sub-fold')].map((d) => d.nextElementSibling)
    .filter((n) => n && !n.matches('.sub-fold') && !n.querySelector('.section-title, h3, b') && (n.matches('button[type="button"]')
      || n.querySelector('button[type="button"], a.btn'))).map((n) => n.textContent.trim().slice(0, 60))`);
  ok(!loose.length, `no buttons of a closed subsection left outside (${loose.join(' | ')})`);
  ok(await page.inPage("!!document.querySelector('#usage-guest-save').closest('.sub-fold')"), 'the button "Speichern" belongs to "Texte für Gäste"');
  const seen = await page.inPage(`(() => { const box = document.querySelector('#usage-guest-save').closest('.sub-fold');
    for (let d = box.parentElement; d; d = d.parentElement) if (d.tagName === 'DETAILS') d.open = true;
    box.open = false; const closed = document.querySelector('#usage-guest-save').checkVisibility();
    box.open = true; return [closed, document.querySelector('#usage-guest-save').checkVisibility()]; })()`);
  ok(!seen[0] && seen[1], `it shows only with the subsection open (${seen})`);
}

/** Phone: the project list fits, PC: it stays a table. */
async function boardList() {
  await call('POST', 'projects', { name: 'Vereinsschild für den Schützenverein Musterstadt', due_date: '2026-12-31' });
  for (const width of [375, 1280]) {
    await screenSize(edge, width, 900);
    await shown('#board', "!!document.querySelector('[data-tv=\"list\"]')");
    await page.inPage("document.querySelector('[data-tv=\"list\"]').click()");
    ok(await page.waitFor("!!document.querySelector('.salesboard-list tr[data-tp]')"), `${width}: list drawn`);
    const m = await page.inPage(`(() => { const b = document.querySelector('.salesboard-list'); 
      return [b.scrollWidth, b.clientWidth, getComputedStyle(b.querySelector('tr[data-tp]')).display]; })()`);
    ok(m[0] <= m[1] + 1, `${width}: nothing cut off at the right (${m})`);
    ok(m[2] === (width === 375 ? 'grid' : 'table-row'), `${width}: ${m[2]}`);
    await page.shot(`board-${width}`);
  }
}

/** Half a PC window: the drawing of the printer leaves room for the values; big values stay in one line. */
async function sizes() {
  await screenSize(edge, 900, 900);
  await shown('#printer', "!!document.querySelector('.view .pr-svg')");
  const high = await page.inPage("document.querySelector('.view .pr-svg').getBoundingClientRect().height");
  ok(high <= 321, `900 px: drawing ${Math.round(high)} px high`);
  await page.shot('printer-900');
  await screenSize(edge, 375, 900);
  await shown('#year-review', "!!document.querySelector('.ledger-big')");
  const broken = await page.inPage(`[...document.querySelectorAll('.ledger-big')].filter((b) => { const r = document.createRange(); r.selectNodeContents(b);
    return b.scrollWidth > b.clientWidth + 1 || new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1; }).map((b) => b.textContent)`);
  ok(!broken.length, `375: every value of the year in one line (${broken.join(' | ')})`);
  const wide = await page.inPage("[...document.querySelectorAll('.ledger-tile')].filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.textContent)");
  ok(!wide.length, `375: no text runs out of its tile (${wide.join(' | ')})`);
  await page.shot('year-375');
}

/** Pictures of the pages without a measured rule. */
async function pictures() {
  for (const [route, name] of [['#inflow', 'inflow'], ['#goods-receipt', 'goods'], ['#stock', 'stock']]) {
    for (const width of [375, 1280]) { await screenSize(edge, width, 900); await shown(route); await page.check(`${width}`, name, width); await page.shot(`${name}-${width}`); }
  }
}

try {
  await seed(h, printer); await allFeatures(h);
  await edgeSession('edge-design2-', app, call, async (p, e) => {
    page = p; edge = e;
    for (const check of [glassTabs, foldedButtons, boardList, sizes, pictures]) await check();
  });
} catch (err) { ok(false, `Fehler: ${err.message}`); } finally { await h.gateway.stop(); printer.srv.close(); }
