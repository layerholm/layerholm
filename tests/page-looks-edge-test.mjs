// Looks of several pages in Edge at 375 and 1280 px, light and dark, with the demo data: start page without the doubled wish tile, the day sheet,
// the timeline of the sample printers, money in the lists, finished parts as a shelf, the layer stack in empty lists, button widths, equal printer cards, long names.
// Run: node tests/page-looks-edge-test.mjs
import './offline.mjs';
import { ok, setFeatures, printersAsBefore } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, APP_STARTED } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer({ noPrinter: true });
await setFeatures(call, { overview: true, waiting_list: true, wishes: true, queue: true, printing: true, printer_link: true, printer_timeline: true,
  product_stock: true, library: true, repairs: true, tablet: true, customers: true, projects: true, delivery_date: true, costs: true });
// the empty record that installations before 29.12.2026 started with, first as then
await call('POST', 'printers', { name: 'Drucker' });
await printersAsBefore(S.data);
await call('POST', 'demo/seed', {});
const printers = await call('GET', 'printers');
await call('PUT', `printers/${printers[1].id}`, { ...printers[1], name: 'Werkstattdruckerkellerraum' });
await call('POST', 'printer/lock', { id: printers[1].id, reason: 'Düsenwechsel steht noch aus' });
await call('POST', 'products', { name: 'Kabelclip' });

/** Open a page and wait until the expression holds. @param {any} page @param {string} route @param {string} ready */
const open = async (page, route, ready) => ok(await page.open(`#${route}`, `${APP_STARTED} && !!document.querySelector(${JSON.stringify(ready)})`), `${route} opens`);
/** Widths of all matches. @param {any} page @param {string} selector @returns {Promise<number[]>} */
const widths = (page, selector) => page.inPage(`[...document.querySelectorAll('${selector}')].filter((e) => e.offsetParent).map((e) => Math.round(e.offsetWidth))`);

/** The start page shows three entries. While not every wish is among them the wish tile stays; then the others are put off. @param {any} page */
async function onlyWishesWaiting(page) {
  const others = (await call('GET', 'waiting')).items.filter((/** @type {any} */ i) => i.source !== 'wishes');
  if (!others.length) return;
  await open(page, 'glance', '[data-tile="waiting"] .waiting-row');
  ok(await page.inPage(`!!document.querySelector('[data-tile="wishes"]')`), 'not every wish among the three entries: the wish tile stays');
  for (const item of others) await call('POST', 'waiting/snooze', { key: item.key });
}

/** Start page, day sheet, queue. @param {any} page @param {string} tag @param {number} width @param {string} file */
async function lists(page, tag, width, file) {
  await onlyWishesWaiting(page);
  await open(page, 'glance', '[data-tile="waiting"] .waiting-row');
  ok(!(await page.inPage(`!!document.querySelector('[data-tile="wishes"]')`)), `${tag}: the wishes stand once, in „Wartet auf dich“`);
  await page.shot(`looks-glance-${file}`);
  await open(page, 'waiting', '.waiting-group.kind-wish .waiting-sign');
  await page.check(tag, 'day sheet', width);
  await page.shot(`looks-waiting-${file}`);
  await open(page, 'printer?t=queue', '.tl-card .tl-lane');
  ok(!(await page.inPage(`!!document.querySelector('.tl-folded')`)), `${tag}: the sample printers can be planned, the timeline shows them`);
  await page.check(tag, 'queue', width);
  await page.shot(`looks-queue-${file}`);
  await open(page, 'projects', '[data-pj] .price-box small');
  await page.shot(`looks-projects-${file}`);
  await open(page, 'customers', '[data-customerid] .price-box small');
  await page.shot(`looks-customers-${file}`);
  await open(page, 'costs', '#view > *');
  ok(await page.inPage(`document.querySelector('.topbar h1').textContent.includes('Ausgaben eintragen')`), `${tag}: the costs page has its own name`);
}

/** Without the samples only the record that was never set up is left: it has no refresh button. @param {any} page */
async function notSetUp(page) {
  await call('POST', 'demo/remove', {});
  await open(page, 'home', '#view > *');
  await open(page, 'printer', '.topbar h1');
  ok(await page.waitFor(`document.querySelector('#view').textContent.includes('Noch kein Drucker eingerichtet') && !document.querySelector('#live-refresh')`),
    'a printer that is not set up: the page says so, no lone refresh button');
}

/** Printer tab, finished parts, repairs. @param {any} page @param {string} tag @param {number} width @param {string} file */
async function cards(page, tag, width, file) {
  const phone = width < 700;
  await open(page, 'printer', '.pr-pick .chip.on');
  ok(!(await page.inPage(`document.querySelector('.pr-pick .chip.on').textContent.startsWith('Drucker')`)), `${tag}: the empty record is not the chosen one`);
  const buttons = await widths(page, '.pc-cap .btn.block, a.pc-cap, .pc-cap .btn-row > .btn');
  ok(buttons.length > 2 && buttons.every((w) => (phone ? w > 300 : w <= 320)), `${tag}: buttons ${phone ? 'full width' : 'at most 320 px'} (${buttons})`);
  await page.check(tag, 'printer', width);
  await page.shot(`looks-printer-${file}`);
  await open(page, 'products', '[data-prodid]');
  const add = await widths(page, '#prod-add');
  ok(phone ? add[0] > 300 : add[0] <= 320, `${tag}: „+ Produkt“ ${add}`);
  ok(!phone || await page.inPage(`!!document.querySelector('.prod-noimg .il-stack') && parseFloat(getComputedStyle(document.querySelector('.prod-free b')).fontSize) > 28`),
    `${tag}: shelf with placeholder and large free number`);
  await page.check(tag, 'finished parts', width);
  await page.shot(`looks-products-${file}`);
  await open(page, 'repairs', '.empty .il-stack');
  await page.shot(`looks-repairs-${file}`);
  if (phone) return;
  await open(page, 'tablet', '.tab-ptile .ams-live');
  const heights = await page.inPage(`[...document.querySelectorAll('.tab-ptile')].map((t) => [t.offsetTop, t.offsetHeight])`);
  ok(heights.every(([top, h]) => heights.every(([t2, h2]) => t2 !== top || h2 === h)), `${tag}: printer cards of one row are equally high (${JSON.stringify(heights)})`);
  await page.shot(`looks-tablet-${file}`);
}

/** The chips with a long name and lock reason stay on the page in the contrast style. @param {any} page @param {any} edge */
async function longName(page, edge) {
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('uiPref', JSON.stringify({ style: 'contrast' }))" });
  await eachScreen(edge, async ({ tag, width }) => {
    if (width > 700) return;
    await open(page, 'printer', '.pr-pick .chip');
    const out = await page.inPage(`[...document.querySelectorAll('.pr-pick .chip')].filter((c) => c.getBoundingClientRect().right > innerWidth
      || c.getBoundingClientRect().left < 0 || c.scrollWidth > c.clientWidth + 1).map((c) => c.textContent)`);
    ok(!out.length, `${tag}: contrast style: a long printer name stays in its chip ${JSON.stringify(out)}`);
    await page.check(tag, 'contrast printer', width);
    await page.shot(`looks-contrast-${tag.replaceAll(' ', '-')}`);
  });
}

await edgeSession('edge-page-looks-', S, call, async (page, edge) => {
  await eachScreen(edge, async ({ tag, width }) => {
    const file = tag.replaceAll(' ', '-');
    await lists(page, tag, width, file);
    await cards(page, tag, width, file);
  });
  await longName(page, edge);
  await notSetUp(page);
});
