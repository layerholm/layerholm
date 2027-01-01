// The pages "Ausgaben & Verbrauch" and "Druckstatistik": the key figures large on top with the comparison, the rest folded and still reachable.
// Invented test data only, own server with an empty temp data folder on 127.0.0.1.
import './offline.mjs';
import { ok } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';
import { seededOwner } from './statistics-compare-data.mjs';

requireEdge();
const { S, call } = await seededOwner();
const FOLDS = ['prints', 'usage', 'reach', 'spend', 'printers', 'bought', 'warranty'];
/** Text of all large tiles. */
const TILES = "[...document.querySelectorAll('.stats-main .stat')].map((e) => e.innerText.replace(/\\s+/g, ' ')).join(' | ')";

/** Overview page: tiles, notes, folds; a fold opens and stays open after another period. @param {any} page @param {string} tag @returns {Promise<void>} */
async function overviewPage(page, tag) {
  await page.open('#analysis', "document.querySelector('.stats-main')");
  await page.settled();
  const tiles = await page.inPage(TILES);
  ok(/Ausgaben/.test(tiles) && /Erfolgsquote/.test(tiles) && /Filament gedruckt/.test(tiles), `${tag}: six tiles (${tiles})`);
  const open = await page.inPage("document.querySelectorAll('.fold-kept[open]').length");
  ok(open === 0, `${tag}: everything else is folded (${open} open)`);
  await page.shot(`analysis-${tag.replaceAll(' ', '-')}`);
}

/** Print statistics: tiles, rolls, open work below the charts. @param {any} page @param {string} tag @returns {Promise<void>} */
async function statisticsPage(page, tag) {
  await page.open('#print-statistics', "document.querySelector('.stats-main')");
  await page.settled();
  const text = await page.inPage("document.querySelector('#view').innerText");
  ok(/im Lager/.test(text) && /Warteschlange/.test(text), `${tag}: open work and stock are still there`);
  await page.shot(`statistics-${tag.replaceAll(' ', '-')}`);
}

/** The effect of a click: a month compares with the month before, an opened part stays open. @param {any} page @returns {Promise<void>} */
async function monthAndFolds(page) {
  await page.open('#analysis', "document.querySelector('.stats-main')");
  await page.inPage("(document.querySelector('[data-fold=\"analysis-prints\"] > summary').click(), true)");
  await page.inPage("(() => { const s = document.querySelector('#view select'); s.value = 'month'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()");
  ok(await page.waitFor("/„Davor“/.test(document.querySelector('#view').innerText) && document.querySelector('.stats-main .stat-change')"), 'month: compared');
  const tiles = await page.inPage(TILES);
  ok(/2 Drucke 100 % mehr als davor/.test(tiles), `this month 2 prints against 1 in the same days before (${tiles})`);
  ok(await page.inPage("document.querySelector('[data-fold=\"analysis-prints\"]').open"), 'the opened part stays open after the change');
  for (const id of FOLDS.filter((f) => f !== 'prints')) {
    const has = await page.inPage(`(() => { const d = document.querySelector('[data-fold="analysis-${id}"]');
      if (!d) return ''; d.querySelector('summary').click(); return d.innerText; })()`);
    ok(has === '' || has.length > 10, `${id}: opens with content`);
  }
  await page.shot('analysis-month-all-open');
  await page.inPage("(() => { const s = document.querySelector('#view select'); s.value = 'all'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()");
  ok(await page.waitFor("!/„Davor“/.test(document.querySelector('#view').innerText) && !document.querySelector('.stats-main .stat-change')"), 'all: no comparison');
  await page.inPage("(() => { const s = document.querySelector('#view select'); s.value = '6m'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()");
}

/** Every style of the app shows the tiles without overflow. @param {any} page @param {any} edge @returns {Promise<void>} */
async function everyStyle(page, edge) {
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: 375, height: 900, deviceScaleFactor: 1, mobile: true });
  await page.open('#analysis', "document.querySelector('.stats-main')");
  for (const style of ['glass', 'compact', 'contrast', 'workshop', 'win', 'mac', 'material', 'night', 'paper']) {
    await page.inPage(`(document.documentElement.dataset.style = '${style}', true)`);
    await edgeClean(edge, ok, `style ${style}`, 375);
    await page.shot(`style-${style}`);
  }
}

await edgeSession('edge-statistics-compare-', S, call, async (page, edge) => {
  await monthAndFolds(page);
  await everyStyle(page, edge);
  await eachScreen(edge, async ({ tag, width }) => {
    for (const [name, run] of /** @type {const} */ ([['overview', overviewPage], ['statistics', statisticsPage]])) {
      await page.inPage('(sessionStorage.clear(), true)');
      await run(page, tag);
      await edgeClean(edge, ok, `${tag}: ${name}`, width);
    }
  });
});
