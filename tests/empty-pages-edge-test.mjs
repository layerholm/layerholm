// Empty pages say what belongs there and how to start; with a filter set they say "nothing found" and clear the filter.
import { ok } from './helpers.mjs';
import { freshEdgeApp } from './edge-app.mjs';
import { APP_STARTED, edgeSession } from './edge-page.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';

const { app, call } = await freshEdgeApp();
await call('PUT', 'settings', { ui: { features: { archive: true, scale: true } } });

/** Text of the element, empty while it is missing. @param {string} selector */
const text = (selector) => `(document.querySelector('${selector}') || {}).innerText || ''`;
/** Route, list element, what an empty database says there. */
const PAGES = [
  ['#costs', '#exp-list', 'Ausgaben'],
  ['#archive', '#arch-list', 'Druckdateien'],
  ['#settings-list?l=scale', '#el-box', 'Messungen'],
  ['#settings-list?l=profile', '#el-box', 'Filamentprofile'],
];

/** Empty database: a sentence, no bare "nothing found". */
async function emptyPages(page, edge) {
  await eachScreen(edge, async ({ tag, width }) => {
    for (const [route, box, word] of PAGES) {
      await page.open(route, `${APP_STARTED} && (${text(box)}).trim().length > 0`);
      await page.settled();
      const shown = await page.inPage(text(box));
      ok(shown.includes(word) && !shown.includes('Nichts gefunden'), `${tag} ${route}: ${shown.replaceAll('\n', ' ')}`);
      await edgeClean(edge, ok, `${tag} ${route}`, width);
      await page.shot(`empty-${route.replaceAll(/[^a-z]+/g, '-')}-${tag.replaceAll(' ', '-')}`);
    }
  });
}

/** A search without a hit offers to clear it. */
async function filtered(page) {
  await call('POST', 'expenses', { date: new Date().toISOString().slice(0, 10), category: 'Sonstiges', description: 'Kleber', price: 3 });
  await page.open('#costs', `${APP_STARTED} && document.querySelector('#k-q')`);
  await page.inPage("document.querySelector('#k-q').value = 'xyz'; document.querySelector('#k-q').dispatchEvent(new Event('input'))");
  await page.waitFor(`(${text('#exp-list')}).includes('Nichts gefunden')`);
  await page.inPage("document.querySelector('#exp-list [data-resetfilter]').click()");
  await page.waitFor(`!(${text('#exp-list')}).includes('Nichts gefunden') && document.querySelector('#k-q').value === ''`);
  ok(true, 'costs: "clear filter" brings the entries back');
}

await edgeSession('edge-empty-', app, call, async (page, edge) => {
  await emptyPages(page, edge);
  await filtered(page);
});
