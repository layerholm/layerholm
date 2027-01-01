// The weighing window asks before a remainder far above the last one is saved, the edit window of a roll does not; the spool window shows the note of the scale with „undo“.
// Big test workshop, 375 and 1280 px, light and dark.
import './offline.mjs';
import { ok, setFeatures } from './helpers.mjs';
import { startPrinterFarm } from './helpers-workshop.mjs';
import { APP_STARTED, requireEdge, edgeSession, screenShot } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const w = await startPrinterFarm('big'), call = w.call;
await setFeatures(call, { waiting_list: true });
const spool = (await call('POST', 'spools', { manufacturer: 'Aaa', material: 'PLA', color: 'Rot', color_hex: '#c1121f', weight_g: 1000, status: 'opened',
  remaining_g: 320, tare_g: 200 })).body;
/** Remainder as stored. */
const stored = async () => (await call('GET', `spools/${spool.id}`)).body.remaining_g;
const QUESTION = 'Das sind 180 g mehr als vorher. Richtige Rolle?';

/** Open the stock and answer every question with `yes`; the questions are kept. @param {any} page @param {boolean} yes */
async function stock(page, yes) {
  await page.open('#stock', `${APP_STARTED} && state.spools.length > 600`);
  await page.inPage(`(window.asked = [], window.confirm = (t) => (window.asked.push(t), ${yes}), true)`);
}
/** Enter a new remainder in the weighing window and save. @param {any} page */
async function enter(page) {
  await page.inPage(`remainingEdit(state.spools.find((s) => s.id === ${spool.id}))`);
  await page.waitFor(`document.querySelector('#modal input[name=rest]')`);
  await page.inPage(`(() => { document.querySelector('#modal input[name=rest]').value = '500'; document.querySelector('#modal form').requestSubmit(); })()`);
  await page.settled();
}

/** Weighing window: no = nothing saved and the window stays, yes = saved. @param {any} page */
async function weighing(page) {
  await stock(page, false);
  await enter(page);
  ok((await page.inPage('window.asked[0]')) === QUESTION, `asks: ${await page.inPage('window.asked[0]')}`);
  ok(await stored() === 320 && await page.inPage(`Boolean(document.querySelector('#modal input[name=rest]'))`), '„no“ saves nothing and the window stays');
  await stock(page, true);
  await enter(page);
  ok(await stored() === 500, `„yes“ saves: ${await stored()}`);
  await call('PUT', `spools/${spool.id}`, { remaining_g: 320 });
}

/** Edit window: the user opened this roll, no question for the remainder field. @param {any} page */
async function editing(page) {
  await stock(page, false);
  await page.inPage(`spoolAction(${spool.id}, 'edit')`);
  await page.waitFor(`document.querySelector('#modal input[name=remaining_g]')`);
  await page.inPage(`(() => { document.querySelector('#modal input[name=remaining_g]').value = '500'; document.querySelector('#modal form').requestSubmit(); })()`);
  await page.settled();
  ok(await page.waitFor('!document.querySelector("#modal[open]")') && (await page.inPage('window.asked.length')) === 0 && await stored() === 500,
    'edit window of this very roll: saved without the question');
}

/** The spool window with the note of the scale. @param {any} page */
async function note(page) {
  await call('PUT', `spools/${spool.id}`, { remaining_g: 500 });
  await call('PUT', `spools/${spool.id}`, { heavier_from: 320 });
  await stock(page, true);
  await page.inPage(`cardShow(state.spools.find((s) => s.id === ${spool.id}))`);
  return page.waitFor(`document.querySelector('#modal [data-card=heavierUndo]')`);
}

await edgeSession('edge-weigh-heavier-', { H: w.s.H, stop: w.stop, log: w.s.log }, call, async (page, edge) => {
  await weighing(page);
  await editing(page);
  await eachScreen(edge, async ({ tag, width }) => {
    const file = tag.replaceAll(' ', '-');
    ok(await note(page), `${tag}: the window shows the note`);
    await page.check(tag, 'spool window with note', width);
    await screenShot(edge, `heavier-card-${file}`);
    await page.open('#waiting', `document.querySelector('#view').innerText.includes('mehr gespeichert')`);
    await page.check(tag, 'waiting list', width);
    await screenShot(edge, `heavier-waiting-${file}`);
  });
  ok(await note(page), 'note again');
  await page.inPage(`document.querySelector('#modal [data-card=heavierUndo]').click()`);
  await page.settled();
  ok(await stored() === 320, `„Rückgängig“ brings the old remainder back: ${await stored()}`);
});
