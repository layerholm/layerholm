// Compartments in the browser: the shelf view shows the rolls, mouse and finger drag them, tapping and the keyboard do the same without
// a drag, a taken compartment offers the swap, "Rückgängig" puts it back, and the roll card shows the way.
import './offline.mjs';
import { ok } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, screenShot } from './edge-page.mjs';
import { edgeClean, eachScreen, wait } from './edge-cdp.mjs';

/** Ask until true, at most five seconds. @param {function(): Promise<boolean>} check @returns {Promise<boolean>} */
async function until(check) {
  for (let i = 0; i < 100; i++) { if (await check()) return true; await wait(50); }
  return false;
}

requireEdge();
const { S, call } = await ownerServer();
const shelf = await call('POST', 'locations', { name: 'Regal', bins: 8, bin_columns: 4 });
await call('POST', 'locations', { name: 'Kiste' });
const shelved = [];
for (const [i, color] of ['Rot', 'Blau', 'Grün', 'Schwarz'].entries()) {
  shelved.push((await call('POST', 'spools', { manufacturer: 'Demo', material: 'PLA', color, location: 'Regal', ...(i < 3 ? { bin: i + 1 } : {}) })).id);
}
/** Compartment of a roll on the server. @param {number} id @returns {Promise<number|null>} */
const binOf = async (id) => (await call('GET', 'spools')).find((/** @type {any} */ s) => s.id === id).bin;

const READY = `document.querySelector('.bins-grid [data-bins-roll]')`;
/** The empty compartment with this number. @param {number} n @returns {string} selector */
const cell = (n) => `#bins-shelf [data-drop="${n}"] .bins-free`;
/** A roll in the shelf view. @param {number} id @returns {string} selector */
const chip = (id) => `[data-bins-roll="${id}"]`;
/** Middle of an element, after scrolling there (`still` = where it is now). @param {any} page @param {string} selector @param {boolean} [still] */
const middle = (page, selector, still = false) => page.inPage(`(() => { const e = document.querySelector(${JSON.stringify(selector)});
  if (!${still}) e.scrollIntoView({ block: 'center' });
  const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);

/** Drag with the mouse. @param {any} page @param {any} edge @param {string} from @param {string} to */
async function mouseDrag(page, edge, from, to) {
  const a = await middle(page, from), b = await middle(page, to, true);
  /** One mouse event. @param {string} type @param {number[]} at */
  const send = (type, [x, y]) => edge.dispatch('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: 1, clickCount: 1 });
  await send('mousePressed', a);
  await send('mouseMoved', [a[0] + 12, a[1] + 4]);
  await send('mouseMoved', b);
  await send('mouseReleased', b);
  await page.settled();
}

/** Drag with a finger: hold, then move. @param {any} page @param {any} edge @param {string} from @param {string} to */
async function fingerDrag(page, edge, from, to) {
  const a = await middle(page, from), b = await middle(page, to, true);
  /** One touch event. @param {string} type @param {number[]} [at] */
  const send = (type, at) => edge.dispatch('Input.dispatchTouchEvent', { type, touchPoints: at ? [{ x: at[0], y: at[1] }] : [] });
  await send('touchStart', a);
  await wait(450); // the hold that starts a drag (bins.js), a real time of the finger
  await send('touchMove', [a[0] + 8, a[1] + 8]);
  await send('touchMove', b);
  await send('touchEnd');
  await page.settled();
}

/** Both widths, light and dark. @param {any} page @param {any} edge */
async function looks(page, edge) {
  await eachScreen(edge, async ({ tag, width }) => {
    await page.open('#stock', READY);
    await edgeClean(edge, ok, `${tag}: compartments`, width);
    await page.shot(`bins-shelf-${tag.replaceAll(' ', '-')}`);
  });
  await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await page.open('#stock', READY);
}

/** Drag, step back, swap. @param {any} page @param {any} edge */
async function withMouse(page, edge) {
  await mouseDrag(page, edge, chip(shelved[0]), cell(5));
  ok(await binOf(shelved[0]) === 5, `mouse: the roll lies in 5 (${await binOf(shelved[0])})`);
  await page.inPage(`document.querySelector('.toast button, #toast button').click()`);
  await page.settled();
  ok(await binOf(shelved[0]) === 1, `"Rückgängig" puts it back (${await binOf(shelved[0])})`);
  await page.inPage('(window.asked = [], window.confirm = (t) => (window.asked.push(t), true), true)');
  await mouseDrag(page, edge, chip(shelved[0]), chip(shelved[1]));
  ok(/Tauschen\?/.test(await page.inPage('window.asked[0] || ""')), 'the app asks before it swaps');
  ok(await binOf(shelved[0]) === 2 && await binOf(shelved[1]) === 1, `onto a taken compartment: swapped (${await binOf(shelved[0])}, ${await binOf(shelved[1])})`);
}

/** Without a drag: tapping, then the keyboard. @param {any} page @param {any} edge */
async function withoutDrag(page, edge) {
  await page.inPage(`document.querySelector('${chip(shelved[3])}').click()`);
  await page.settled();
  await page.shot('bins-picked');
  await page.inPage(`document.querySelector('${cell(7)}').click()`);
  await page.settled();
  ok(await binOf(shelved[3]) === 7, `tapping: the loose roll lies in 7 (${await binOf(shelved[3])})`);
  for (const target of [chip(shelved[3]), cell(8)]) {
    await page.inPage(`document.querySelector('${target}').focus()`);
    for (const type of ['keyDown', 'keyUp']) {
      await edge.dispatch('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : undefined });
    }
    await page.settled();
  }
  ok(await binOf(shelved[3]) === 8, `keyboard: the roll lies in 8 (${await binOf(shelved[3])})`);
}

/** Finger on a phone. @param {any} page @param {any} edge */
async function withFinger(page, edge) {
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: 375, height: 800, deviceScaleFactor: 1, mobile: true });
  await edge.dispatch('Emulation.setTouchEmulationEnabled', { enabled: true });
  await page.open('#stock', READY);
  await fingerDrag(page, edge, chip(shelved[2]), cell(4));
  ok(await binOf(shelved[2]) === 4, `finger: the roll lies in 4 (${await binOf(shelved[2])})`);
  await edge.dispatch('Emulation.setTouchEmulationEnabled', { enabled: false });
}

/** Card with the way, list of places, dialog of a place. @param {any} page @param {any} edge */
async function cardAndPlace(page, edge) {
  await page.open('#stock', READY);
  await page.inPage(`spoolAction(${shelved[0]}, 'card')`);
  ok(await page.waitFor(`document.querySelector('#card-moves .item')`), 'the card shows the way of the roll');
  await page.inPage(`document.querySelector('#card-moves').closest('details').open = true; document.querySelector('#card-moves').scrollIntoView()`);
  await page.shot('bins-card-375');
  await page.open(`#compartment?code=B${shelf.id}-3`, `document.querySelector('.bins-cell.mark')`);
  ok(await page.inPage(`document.querySelector('.bins-cell.mark').dataset.drop`) === '3', 'the label of a compartment marks it');
  await page.open('#settings?g=stock&f=loc-list', `document.querySelector('#loc-list [data-lbins]')`);
  await page.shot('bins-locations-375');
  await page.inPage(`document.querySelector('[data-ren="${shelf.id}"]').click()`);
  ok(await page.waitFor(`document.querySelector('[name=bin_columns]')`), 'the dialog of a place has the two numbers');
  await page.inPage(`document.querySelector('[name=bin_columns]').scrollIntoView({ block: 'center' })`);
  await screenShot(edge, 'bins-dialog-375');
  await edgeClean(edge, ok, 'dialog of the place', 375);
}

/** Stocktaking: a roll found here and booked over counts as scanned. @param {any} page */
async function stocktaking(page) {
  await page.open('#stocktaking', `document.querySelector('#view [data-loc="Kiste"]')`);
  await page.inPage(`document.querySelector('#view [data-loc="Kiste"]').click()`);
  await page.waitFor(`document.querySelector('#i-code')`);
  await page.inPage(`window.confirm = () => true; document.querySelector('#i-code').value = '#${shelved[2]}'; document.querySelector('#i-codeform').requestSubmit()`);
  ok(await until(async () => (await call('GET', `spoolusage/${shelved[2]}`)).moves[0]?.way === 'scan'), 'booked over in the stocktaking: the way says scanned');
}

await edgeSession('edge-bins-', S, call, async (page, edge) => {
  await page.open('#stock', `typeof stockUi === 'object'`);
  await page.inPage(`stockUi.locs = ['Regal']; store.set('stockUi', stockUi)`);
  await looks(page, edge);
  await withMouse(page, edge);
  await withoutDrag(page, edge);
  await withFinger(page, edge);
  await cardAndPlace(page, edge);
  await stocktaking(page);
});
