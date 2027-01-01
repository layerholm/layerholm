// Shopping list › Farb-Alarm in the big test workshop: add an alarm, see it in the order suggestion, delete it again. 375 and 1280 px, light and dark.
import './offline.mjs';
import { ok, setFeatures } from './helpers.mjs';
import { startPrinterFarm } from './helpers-workshop.mjs';
import { APP_STARTED, requireEdge, edgeSession, screenShot } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const w = await startPrinterFarm('big'), call = w.call;
await setFeatures(call, { shopping: true });
const LONG = 100000;
/** The alarms as stored. */
const stored = async () => (await call('GET', 'settings')).body.color_alarms || [];

/** Open the window. @param {any} page */
async function dialog(page) {
  await page.open('#purchase', `document.querySelector('#s-color-alarm') && ${APP_STARTED}`);
  await page.inPage(`document.querySelector('#s-color-alarm').click()`);
  await page.waitFor(`document.querySelector('#modal select[name=color]')`);
}

/** Add one alarm through the window. @param {any} page */
async function add(page) {
  await dialog(page);
  await page.inPage(`(() => { const m = document.querySelector('#modal'); m.querySelector('[name=material]').value = 'PLA';
    m.querySelector('[name=color]').value = 'Schwarz'; m.querySelector('[name=min]').value = '${LONG}'; m.querySelector('form').requestSubmit(); })()`);
  await page.settled();
  ok((await stored()).length === 1, `alarm stored: ${JSON.stringify(await stored())}`);
  await page.inPage(`document.querySelector('#s-suggest').click()`);
  ok(await page.waitFor(`document.querySelector('#modal')?.innerText.includes('Farb-Alarm PLA Schwarz')`), 'the order suggestion names the alarm');
}

await edgeSession('edge-color-alarm-', { H: w.s.H, stop: w.stop, log: w.s.log }, call, async (page, edge) => {
  await add(page);
  await eachScreen(edge, async ({ tag, width }) => {
    const file = tag.replaceAll(' ', '-');
    await dialog(page);
    await page.check(tag, 'colour alarm window', width);
    await screenShot(edge, `alarm-window-${file}`);
    await page.open('#purchase', `document.querySelector('#s-suggest') && ${APP_STARTED}`);
    await page.check(tag, 'shopping list', width);
    await page.inPage(`document.querySelector('#s-suggest').click()`);
    await page.waitFor(`document.querySelector('#modal [data-osel]')`);
    await page.check(tag, 'order suggestion', width);
    await screenShot(edge, `alarm-suggestion-${file}`);
  });
  await dialog(page);
  await page.inPage(`document.querySelector('#modal [data-alarm-del]').click()`);
  await page.settled();
  ok((await stored()).length === 0, 'the cross deletes the alarm');
});
