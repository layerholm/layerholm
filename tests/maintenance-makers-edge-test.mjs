// Maintenance with a maker's word: the page says where a value comes from and takes it over on a click.
import './offline.mjs';
import { ok, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen, edgeClean } from './edge-cdp.mjs';
import { twoMakers } from './two-makers.mjs';

requireEdge();
const { S, call, mk4 } = await twoMakers();
await setFeatures(call, { maintenance: true });
await call('POST', 'maintenance', { printer_id: mk4.id, title: 'Riemenspannung prüfen', every_days: 90 });
await call('POST', 'maintenance/suggest', { printer_id: mk4.id });

/** The task with this title on the page. @param {string} title @returns {string} expression */
const card = (title) => `[...document.querySelectorAll('#view .item')].find((e) => e.innerText.includes(${JSON.stringify(title)}))`;

/** The task list in every screen size. @param {any} page @param {any} edge @returns {Promise<void>} */
async function looks(page, edge) {
  await eachScreen(edge, async ({ tag, width }) => {
    await page.open('#maintenance', card('Riemenspannung'));
    await edgeClean(edge, ok, `${tag}: maintenance with maker values`, width);
    await page.shot(`maintenance-makers-${tag.replaceAll(' ', '-')}`);
  });
}

/** An account that may only look sees the maker's word, not the button. @param {any} page @returns {Promise<void>} */
async function onlyLooking(page) {
  /** Is the button shown? @returns {Promise<boolean>} */
  const offered = () => page.inPage(`getComputedStyle(${card('Riemenspannung')}.querySelector('[data-madopt]')).display !== 'none'`);
  await page.open('#maintenance', card('Riemenspannung'));
  await page.inPage(`me.role = 'view'; renderMaintenance()`);
  await page.settled();
  ok(!await offered(), 'view only: no button to take the value over');
  await page.open('#maintenance', card('Riemenspannung'));
  ok(await offered(), 'the owner sees it');
}

/** Offer, click, effect. @param {any} page @returns {Promise<void>} */
async function takeOver(page) {
  await page.open('#maintenance', card('Riemenspannung'));
  const before = await page.inPage(`${card('Riemenspannung')}.innerText`);
  ok(/alle 90 Tage \(Richtwert\)/.test(before) && /Prusa nennt: alle 200/.test(before), `old plan stays and gets the offer: ${before}`);
  const rails = await page.inPage(`${card('Führungen')}.innerText`);
  ok(/\(laut Prusa\)/.test(rails) && !/Übernehmen/.test(rails), `a new suggestion carries the maker value: ${rails}`);
  ok(/help\.prusa3d\.com\/article/.test(await page.inPage(`${card('Führungen')}.querySelector('a[target=_blank]').href`)), 'the link leads to the article');
  await page.inPage(`${card('Riemenspannung')}.querySelector('[data-madopt]').click()`);
  await page.waitFor(`/laut Prusa/.test(${card('Riemenspannung')}.innerText)`);
  const after = await page.inPage(`${card('Riemenspannung')}.innerText`);
  ok(!/Übernehmen/.test(after) && !/90 Tage/.test(after), `taken over: ${after}`);
}

await edgeSession('edge-makers-', S, call, async (page, edge) => {
  await looks(page, edge);
  await onlyLooking(page);
  await takeOver(page);
});
