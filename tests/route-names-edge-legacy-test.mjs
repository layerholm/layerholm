// german-all: allow legacy names (old page addresses of earlier versions are the test subject)
// Route names in Edge (headless, DevTools protocol, 127.0.0.1 only) at 375 and 1280 px, light and dark:
//  - every page of the app opens under its English address without browser errors and without overflow,
//  - the old German addresses (printed labels, mails, bookmarks) are normalized to the English name and show the same page,
//  - clicks: bottom bar, tiles under More, sub navigation tabs of the printer area (route-names-clicks-edge-legacy-test.mjs).
// Usage: node tests/route-names-edge-legacy-test.mjs [pages|clicks] (default: pages). Two scripts, because both parts together reach the time limit on a busy computer.
// With EDGE_SHOTS=<folder> the test writes a PNG per case there. Without Edge: skipped.
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { allRoutes, eachScreen } from './edge-cdp.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H, { strictMode: true });
const VIEW = "document.getElementById('view') && document.getElementById('view').innerText.trim().length > 0";
/** Pages that need an id, a code or a platform to show anything: they are opened through the old addresses below. */
const NEEDS_PARAMS = new Set(['lid', 'spool', 'variety', 'compartment', 'nfc']);
/** Pages that forward to another address by design (the area page shows the tab). */
const FORWARDS = new Set(['print', 'print-tools', 'prints', 'queue']);
/** Old address → the address that must stand in the bar afterwards. @type {Array<[string, string]>} */
const OLD_ADDRESSES = [['#lager', '#stock'], ['#drucker?t=neu', '#printer?t=record'], ['#drucker?t=verlauf', '#printer?t=history'],
  ['#bestellmail', '#order-mail'], ['#waagebau', '#scale-kit'], ['#mehr', '#more']];
const PART = process.argv[2] || 'pages';
let page, spool, print;

/** Old addresses with an old query value: the address keeps the value, the page must show the same tab as under the new address. @type {Array<[string, string]>} */
const OLD_QUERIES = [['#einkauf?t=zettel', '#purchase?t=list'], ['#lagerwerkzeuge?t=preise', '#stock-tools?t=prices'],
  ['#druckstatistik?t=galerie', '#print-statistics?t=gallery'], ['#einstellungen?g=drucker', '#settings?g=printer']];
/** The start of the text of the open page (same page = same text). @returns {Promise<string>} */
const activeTab = () => page.inPage("document.getElementById('view').innerText.slice(0, 300)");
/**
 * Open every page by its English address.
 * @param {string} tag screen label
 * @param {number} width emulated width
 * @returns {Promise<void>}
 */
async function everyPage(tag, width) {
  for (const route of allRoutes().filter((r) => !NEEDS_PARAMS.has(r))) {
    const shown = await page.open(`#${route}`, VIEW);
    ok(shown, `${tag}: #${route} shows a page`);
    // source guard: the browser's address is compared; only the list of expected names comes from the ROUTES registrations
    if (!FORWARDS.has(route)) ok((await page.inPage('location.hash.split("?")[0]')) === `#${route}`, `${tag}: #${route} stays under its name`);
    await page.check(tag, `#${route}`, width);
  }
}
/**
 * The old addresses: the bar changes to the new name, the page shows up.
 * @param {string} tag screen label
 * @returns {Promise<void>}
 */
async function oldAddresses(tag) {
  const more = [['#deckel?no=1', '#lid?no=1'], [`#rolle?id=${spool.id}`, `#spool?id=${spool.id}`], [`#drucke?id=${print.id}`, `#prints?id=${print.id}`],
    [`#fach?code=A1`, `#compartment?code=A1`], [`#sorte?id=${spool.id}`, `#variety?id=${spool.id}`]];
  for (const [oldHash, wanted] of OLD_ADDRESSES) {
    ok(await page.open(oldHash, VIEW), `${tag}: ${oldHash} shows a page`);
    ok((await page.inPage('location.hash')) === wanted, `${tag}: ${oldHash} becomes ${wanted} (${await page.inPage('location.hash')})`);
  }
  for (const [oldHash, wanted] of OLD_QUERIES) {
    await page.open(oldHash, VIEW);
    await page.settled();
    const old = await activeTab();
    await page.open(wanted, VIEW);
    await page.settled();
    ok(old && old === await activeTab(), `${tag}: ${oldHash} shows the same page as ${wanted}`);
  }
  for (const [oldHash, wanted] of more) {
    ok(await page.open(oldHash, VIEW), `${tag}: ${oldHash} shows a page`);
    const hash = await page.inPage('location.hash');
    ok(hash === wanted || hash === '#stock' || hash.startsWith('#printer?t=history'), `${tag}: ${oldHash} no longer stays under the old name (${hash})`);
  }
}
/**
 * Click through the tabs of the bottom bar.
 * @param {string} tag screen label
 * @param {number} width emulated width
 * @returns {Promise<void>}
 */
async function barClicks(tag, width) {
  await page.open('#stock', VIEW);
  const bar = await page.inPage("[...document.querySelectorAll('nav [data-tab]')].filter((a) => a.offsetParent).map((a) => a.getAttribute('href'))");
  ok(bar.length >= 4, `${tag}: bottom bar has ${bar.length} tabs`);
  for (const href of bar) {
    await page.inPage(`document.querySelector('nav [data-tab][href="${href}"]').click()`);
    await page.settled();
    ok((await page.inPage('location.hash.split("?")[0]')) === href && await page.inPage(VIEW), `${tag}: bar tab ${href} opens its page`);
    await page.check(tag, `bar ${href}`, width);
  }
}
/**
 * Click every tile under More.
 * @param {string} tag screen label
 * @param {number} width emulated width
 * @returns {Promise<void>}
 */
async function tileClicks(tag, width) {
  const tileReady = "document.querySelector('.menu-tile')";
  await page.open('#more', tileReady);
  const tiles = await page.inPage("[...document.querySelectorAll('.menu-tile')].map((a) => a.getAttribute('href'))");
  ok(tiles.length > 15, `${tag}: ${tiles.length} tiles under More`);
  for (const href of tiles) {
    await page.open('#more', tileReady);
    await page.inPage(`document.querySelector('.menu-tile[href="${href}"]').click()`);
    await page.settled();
    ok((await page.inPage('location.hash')).split('?')[0] === href.split('?')[0] && await page.inPage(VIEW), `${tag}: tile ${href} opens its page`);
    await page.check(tag, `tile ${href}`, width);
  }
}
/**
 * Click the tabs of the printer area.
 * @param {string} tag screen label
 * @param {number} width emulated width
 * @returns {Promise<void>}
 */
async function printerTabs(tag, width) {
  const ready = "document.querySelector('[data-dt]')";
  await page.open('#printer', ready);
  const tabs = await page.inPage("[...document.querySelectorAll('[data-dt]')].map((b) => b.dataset.dt)");
  ok(tabs.length >= 3, `${tag}: printer area has ${tabs.length} tabs (${tabs.join(', ')})`);
  for (const sn of tabs.filter((t) => t !== 'live')) {
    await page.inPage(`document.querySelector('[data-dt="${sn}"]').click()`);
    await page.settled();
    ok((await page.inPage('location.hash')) === `#printer?t=${sn}` && await page.inPage(VIEW), `${tag}: printer tab ${sn} opens its page`);
    await page.check(tag, `printer tab ${sn}`, width);
    await page.open('#printer', ready);
  }
}
/**
 * Click the sub navigation tabs above a page.
 * @param {string} tag screen label
 * @param {number} width emulated width
 * @param {string} start address of one page of the group
 * @returns {Promise<void>}
 */
async function subTabs(tag, width, start) {
  await page.open(start, "document.querySelector('[data-sn]')");
  const names = await page.inPage("[...document.querySelectorAll('[data-sn]')].map((b) => b.dataset.sn)");
  ok(names.length >= 2, `${tag}: ${start} has ${names.length} sub tabs (${names.join(', ')})`);
  for (const name of names) {
    await page.inPage(`document.querySelector('[data-sn="${name}"]').click()`);
    await page.settled();
    ok((await page.inPage('location.hash.split("?")[0]')) === `#${name}` && await page.inPage(VIEW), `${tag}: sub tab #${name} opens its page`);
    await page.check(tag, `sub tab ${name}`, width);
    await page.open(start, "document.querySelector('[data-sn]')");
  }
}
try {
  await call('POST', 'auth/setup', { name: 'owner', password: crypto.randomBytes(9).toString('hex') });
  spool = await call('POST', 'spools', { manufacturer: 'eSun', material: 'PLA', color: 'Red', price: 18, weight_g: 1000, status: 'new' });
  print = await call('POST', 'prints', { name: 'Vase', duration_s: 3600, items: [{ spool_id: spool.id, grams: 40 }] });
  await edgeSession('edge-routes-', S, call, async (p, edge) => {
    page = p;
    await eachScreen(edge, async ({ tag, width }) => {
      if (PART !== 'clicks') { await everyPage(tag, width); await oldAddresses(tag); }
      if (PART !== 'pages') { await barClicks(tag, width); await tileClicks(tag, width); await printerTabs(tag, width); await subTabs(tag, width, '#colors'); }
      await page.open('#stock', VIEW);
      await page.shot(`routes-${tag.replace(/ /g, '-')}`);
    });
  });
} catch (err) {
  ok(false, `Error: ${err.message}`);
  await S.stop();
}
