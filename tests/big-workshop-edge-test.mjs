// The large workshop (tests/helpers-workshop.mjs, size "big": 12 printers, 20 multicolor units, 600 spools, 1500 prints, 30 queued)
// in Edge at 375 and 1280 px: the most used pages show their content within 2 s, without browser errors, sideways overflow,
// "undefined" or "NaN". No real device: every printer is a stand-in on a loopback address.
// Run: node tests/big-workshop-edge-test.mjs
import { ok, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession, screenSize, APP_STARTED } from './edge-page.mjs';
import { edgeLeave, settled } from './edge-cdp.mjs';
import { startPrinterFarm } from './helpers-workshop.mjs';

requireEdge();
const USABLE_MS = 2000;
/** [route, selector that shows the content of the page is there] */
const PAGES = [
  ['#stock', 'main .group-head'], ['#ams', 'main .pr-pick'], ['#printer', 'main .pr-pick'], ['#printer?t=record', 'main .card'],
  ['#printer?t=history', 'main .list .item, main .item'], ['#printer?t=queue', 'main select'], ['#glance', 'main .card'],
  ['#waiting', 'main .item'], ['#labels', 'main input[type=checkbox]'], ['#costs', 'main .item'], ['#archive', 'main input[type=search]'],
  ['#stocktaking', 'main .item'], ['#maintenance', 'main .chip'],
];

/**
 * Open one page and measure the time until its content is there.
 * @param {import('./edge-page.mjs').EdgeConnection} edge
 * @param {string} address
 * @param {string} selector
 * @returns {Promise<number>} milliseconds, or -1 when the content never came
 */
async function timeToContent(edge, address, selector) {
  await edgeLeave(edge);
  const start = performance.now();
  await edge.dispatch('Page.navigate', { url: address });
  const there = await waitUntil(() => edge.evalInPage(`Boolean(document.querySelector('${selector}')) && ${APP_STARTED}`), 30000, 50);
  return there ? Math.round(performance.now() - start) : -1;
}

const w = await startPrinterFarm('big');
ok(w.live, 'the stand-ins report to the app');
ok(w.spools.length === 600, `600 spools are in the stock (${w.spools.length})`);
const server = { H: w.s.H, stop: w.stop, log: w.s.log };

/** Open a page, wait for its content and until it stops moving. @param {any} edge @param {string} route @param {string} selector */
async function openPage(edge, route, selector) {
  ok(await timeToContent(edge, `${w.s.H}/${route}`, selector) >= 0, `${route} opened`);
  await settled(edge);
}

/** The dashboard of the large workshop: the printer that is off says so. */
async function glanceChecks(page, edge) {
  await screenSize(edge, 375, 812);
  await openPage(edge, '#glance', 'main .card');
  const off = await page.inPage(`[...document.querySelectorAll('main .item')].find((e) => e.textContent.includes('Prusa MK4 rechts'))?.textContent || ''`);
  ok(off.includes('Nicht verbunden') && !off.includes('Bereit'), `the printer that is off is not called ready (${off.trim()})`);
}

/** The nozzle list: a group says on which side its nozzles sit and what its number counts. */
async function nozzleChecks(page, edge) {
  await screenSize(edge, 375, 812);
  await openPage(edge, '#nozzles', 'main .group-head');
  const heads = await page.inPage(`[...document.querySelectorAll('main .group-head')].map((e) => e.innerText.replace(/\\s+/g, ' ')).join('|')`);
  ok(/H2D Werkstatt (links|rechts)/.test(heads), `an installed nozzle of the H2D names its side (${heads.slice(0, 200)})`);
  ok(/\d+ im Lager/.test(heads), 'the number of a group says that it counts the stock');
}

/** Twelve printer buttons on a phone: two columns, names whole, the troubled ones say so. */
async function printerButtonChecks(page, edge) {
  await screenSize(edge, 375, 812);
  await openPage(edge, '#printer', 'main .pr-pick');
  const bar = JSON.parse(await page.inPage(`JSON.stringify((() => { const box = document.querySelector('.pr-pick'), chips = [...box.children];
    return { height: box.getBoundingClientRect().height, columns: new Set(chips.map((c) => c.getBoundingClientRect().left)).size,
      cut: chips.filter((c) => c.scrollWidth > c.clientWidth).length,
      marked: chips.filter((c) => /pr-bad|pr-warn/.test(c.className)).map((c) => c.className + ' ' + c.innerText) }; })())`));
  ok(bar.columns === 2 && bar.cut === 0 && bar.height < 450, `two columns, nothing cut off (${bar.columns}, ${bar.cut}, ${Math.round(bar.height)} px)`);
  ok(bar.marked.some((t) => t.includes('pr-bad') && t.includes('Voron 2.4')), `the aborted print says so (${bar.marked.join(' | ')})`);
  ok(bar.marked.some((t) => t.includes('P1S') && t.includes('Meldung')), 'the open message says so');
  const looks = JSON.parse(await page.inPage(`JSON.stringify((() => { const left = (e) => Math.round(e.getBoundingClientRect().left);
    const tabs = [...document.querySelectorAll('.printer-nav button')];
    return { dots: new Set([...document.querySelectorAll('.pr-pick .pr-state')].map(left)).size,
      tabs: tabs.filter((b) => { const edge = b.getBoundingClientRect().right;
        return edge > innerWidth - 8 || [...b.children].some((e) => !e.hidden && e.getBoundingClientRect().right > edge - 3); }).map((b) => b.innerText) }; })())`));
  ok(looks.dots === 2, `the state dots stand in one line per column (${looks.dots})`);
  ok(looks.tabs.length === 0, `no tab and no number in it is cut off (${looks.tabs.join(' | ')})`);
}

/** The list view of the units names the printer they sit on. */
async function amsListChecks(page, edge) {
  await screenSize(edge, 375, 812);
  await openPage(edge, '#ams', 'main [data-av="static"]');
  await page.inPage('document.querySelector(`[data-av="static"]`).click()');
  ok(await page.waitFor(`document.querySelector('.ams-head')`), 'the list view is there');
  const heads = await page.inPage(`[...document.querySelectorAll('.ams-head')].map((e) => e.innerText).join('|')`);
  ok(heads.split('|').every((h) => h.includes('H2D Werkstatt')), `every unit card names its printer (${heads.slice(0, 120)})`);
}

/** The queue of the large workshop: the recommended printer on the card, all printers behind the bar; open folds survive a reload. */
async function queueChecks(page, edge) {
  await screenSize(edge, 375, 812);
  await openPage(edge, '#printer?t=queue', 'main [data-qitem]');
  const screens = await page.inPage('document.documentElement.scrollHeight / 812');
  ok(screens < 12, `queue at 375 px: fewer than 12 screens (${screens.toFixed(1)})`);
  const card = JSON.parse(await page.inPage(`JSON.stringify((() => { const c = document.querySelector('[data-qitem]');
    const fold = c.querySelector('.fold-kept');
    return { open: [...c.querySelectorAll('.q-printers > .small')].filter((e) => e.checkVisibility()).length,
      send: [...c.querySelectorAll('[data-qsend]')].filter((e) => e.checkVisibility()).length, fold: fold.querySelector('summary').textContent.trim(),
      isOpen: fold.open, lead: c.querySelector('.q-lead').innerText }; })())`));
  ok(card.open === 0 && card.lead.includes('Empfohlen:') && !card.isOpen, `only the recommended printer is named, the list is folded (${card.open})`);
  ok(card.send <= 1, `at most one send button on the card (${card.send})`);
  ok(/^12 Drucker/.test(card.fold), `the folding bar says how many printers it holds (${card.fold})`);
  ok(card.lead.includes('PLA'), 'the card says which filament the recommended printer lacks');
  const later = await page.inPage(`document.querySelector('[data-fold="queue-later"] > summary')?.textContent.trim() || ''`);
  ok(later === '20 weitere Einträge', `entries after the tenth are folded with their number (${later})`);
  ok(await page.inPage(`!document.querySelector('[data-fold="timeline"]').open`), 'the text list under the bars is folded');
  await page.inPage(`document.querySelector('[data-qitem] .fold-kept > summary').click()`);
  ok(await page.inPage(`document.querySelectorAll('[data-qitem]')[0].querySelectorAll('.fold-kept[open] .small > b').length >= 11`), 'one tap shows all printers');
  ok((await page.inPage(`document.querySelector('[data-qitem] .q-printers').innerText`)).includes('Zum Drucken tauschen'), 'and the swap suggestions');
  await openPage(edge, '#printer?t=queue', 'main [data-qitem]');
  ok(await page.inPage(`document.querySelector('[data-qitem] .fold-kept').open && !document.querySelectorAll('[data-qitem]')[1].querySelector('.fold-kept').open`),
    'the opened block stays open after a reload, the others stay folded');
  await lateEntryCheck(page);
}

/** A tap on a bar of an entry that is folded away opens the fold and shows the card. */
async function lateEntryCheck(page) {
  ok(await page.waitFor(`document.querySelector('.tl-seg[data-tl-open]')`), 'the bars are there');
  const shown = await page.inPage(`(() => { const late = document.querySelectorAll('[data-qitem]')[20]; timelineOpen(document.querySelector('main'), late.dataset.qitem);
    return late.getClientRects().length > 0 && document.activeElement === late; })()`);
  ok(shown, 'a tap in the timeline reaches an entry in the folded part');
}
await edgeSession('edge-workshop-', server, w.call, async (page, edge) => {
  await glanceChecks(page, edge);
  await nozzleChecks(page, edge);
  await printerButtonChecks(page, edge);
  await amsListChecks(page, edge);
  await queueChecks(page, edge);
  for (const width of [375, 1280]) {
    await screenSize(edge, width, 812);
    for (const [route, selector] of PAGES) {
      const ms = await timeToContent(edge, `${w.s.H}/${route}`, selector);
      ok(ms >= 0 && ms <= USABLE_MS, `${width} px: ${route} usable within ${USABLE_MS} ms (${ms} ms)`);
      await settled(edge);
      await page.check(`${width} px`, route, width);
    }
  }
});
