// Two windows in the browser, with real clicks: deleting a storage location asks where its rolls lie (another place, a free slot, or none),
// and the purchase receipt shares out the price of a combo over the printer and its AMS.
// Screenshots at 375 and 1280 px, light and dark (EDGE_SHOTS). Without Edge: SKIPPED.
import './offline.mjs';
import { ok, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession, ownerServer, APP_STARTED } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer();
/** Create a place. @param {string} name @returns {Promise<any>} */
const place = (name) => call('POST', 'locations', { name });
/** Create a spool in a place. @param {string} color @param {string} location @returns {Promise<any>} */
const spool = (color, location) => call('POST', 'spools', { manufacturer: 'Marke', material: 'PLA', color, weight_g: 1000, location });
/** @type {any} page helpers of the running session */
let page;
const OPEN = `document.querySelector('#modal').open`;

/** Click an element once it is there. @param {string} selector */
async function click(selector) {
  await page.waitFor(`document.querySelector('${selector}')`);
  await page.inPage(`document.querySelector('${selector}').click()`);
  await page.settled();
}
/** Type into a field. @param {string} selector @param {string} value */
const type = (selector, value) => page.inPage(`(() => { const f = document.querySelector('${selector}');
  f.value = '${value}'; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
/** Open the storage settings. */
const list = () => page.open('#settings?g=stock&f=loc-list', `${APP_STARTED} && document.querySelector('#loc-list [data-ldel]')`);
/** Open the window for deleting a place and choose where the rolls go. @param {any} l @param {string} to */
async function remove(l, to) {
  await list();
  await click(`#loc-list [data-ldel="${l.id}"]`);
  ok(await page.waitFor(`${OPEN} && document.querySelector('#modal [name="to"]')`), `${l.name}: the window asks where the rolls are`);
  await page.inPage(`document.querySelector('#modal [name="to"]').value = '${to}'`);
  await click('#modal button[type=submit]');
  await page.waitFor(`!${OPEN}`);
}
/** Is the place gone? @param {any} l */
const gone = async (l) => !(await call('GET', 'locations')).some((x) => x.id === l.id);

/** The three answers: another place, a slot, not known; the last one is undone. @param {{ shelf: any, box: any, slot: any, unit: any, single: any, two: any[] }} it */
async function deletePlaces({ shelf, box, slot, unit, single, two }) {
  await remove(slot, `slot:${unit.id}:3`);
  const fed = await call('GET', `spools/${single.id}`);
  ok(await gone(slot) && fed.ams_unit_id === unit.id && fed.ams_slot === 3, `the roll is in slot 3, the place is gone: ${fed.ams_slot}`);
  await remove(box, '');
  /** Places of the two rolls. */
  const lying = async () => (await Promise.all(two.map((s) => call('GET', `spools/${s.id}`)))).map((s) => s.location);
  ok(await gone(box) && (await lying()).every((l) => l === null), 'both rolls stay without a place');
  await click('.toast-undo');
  await waitUntil(async () => (await lying()).every((l) => l === 'Box'));
  ok((await lying()).join() === 'Box,Box' && !await gone(box), 'undone: both rolls lie in the box again');
  await remove(box, String(shelf.id));
  ok((await lying()).join() === 'Regal,Regal', 'moved to the chosen place');
}

/** Open the receipt window of the printer. @param {any} printer */
async function openReceipt(printer) {
  await page.open('#settings?g=printer', `${APP_STARTED} && document.querySelector('[data-receiptedit="printer:${printer.id}"]')`);
  await click(`[data-receiptedit="printer:${printer.id}"]`);
  await page.waitFor(`document.querySelector('#receipt-split')`);
  await click('#receipt-split summary');
}
/** Share out 1200 € over a printer (1000 €) and its AMS (500 €), save, read it back. @param {any} printer @param {any} unit */
async function splitCombo(printer, unit) {
  await openReceipt(printer);
  ok(await page.inPage(`document.querySelector('#receipt-split-total').value`) === '1200,00', 'the price of the combo is taken from the printer');
  ok(await page.inPage(`document.querySelector('#receipt-split-take').disabled`), 'nothing to take over yet');
  await type(`[data-receipt-split="printer:${printer.id}"]`, '1000');
  await type(`[data-receipt-split="ams:${unit.id}"]`, '500');
  const shown = await page.inPage(`document.querySelector('#receipt-split-out').textContent`);
  ok(/800,00/.test(shown) && /400,00/.test(shown), `the shares are shown: ${shown}`);
  await click('#receipt-split-take');
  await click('#modal button[type=submit]');
  await page.waitFor(`!${OPEN}`);
  const { items } = await call('GET', 'purchase-receipts');
  /** Price of a device on its receipt. */
  const price = (kind, id) => items.find((i) => i.kind === kind && i.id === id).price;
  ok(price('printer', printer.id) === 800 && price('ams', unit.id) === 400, `saved: ${price('printer', printer.id)} and ${price('ams', unit.id)}`);
  const costs = (await call('GET', 'insights')).by_printer.printers.find((p) => p.id === printer.id);
  ok(JSON.stringify(costs).includes('1200'), `the costs of the printer are still 1200 €: ${JSON.stringify(costs).slice(0, 200)}`);
}

/** Both windows on all screens. @param {any} edge @param {any} shelf @param {any} printer */
async function looks(edge, shelf, printer) {
  await eachScreen(edge, async ({ tag, width, dark }) => {
    const name = `${width}-${dark ? 'dark' : 'light'}`;
    await list();
    await click(`#loc-list [data-ldel="${shelf.id}"]`);
    await page.waitFor(OPEN);
    await page.check(tag, 'Lagerort löschen', width);
    await page.shot(`place-delete-${name}`);
    await openReceipt(printer);
    await type('#receipt-split-extra', '100');
    await page.inPage(`document.querySelector('#receipt-split').scrollIntoView({ block: 'start' })`);
    await page.check(tag, 'Combo aufteilen', width);
    await page.shot(`combo-split-${name}`);
  });
}

/** All steps in one session. @param {any} helpers @param {any} edge */
async function steps(helpers, edge) {
  page = helpers;
  const printer = await call('POST', 'printers', { name: 'P3C', model: 'P1S', price: 1200 });
  const unit = await call('POST', 'ams_units', { name: 'AMS A', type: 'AMS 2 Pro', slots: 4, printer_id: printer.id });
  const [shelf, box, slot] = [await place('Regal'), await place('Box'), await place('P3C AMS Fach 3')];
  const it = { shelf, box, slot, unit, single: await spool('Rot', slot.name), two: [await spool('Blau', 'Box'), await spool('Grün', 'Box')] };
  await deletePlaces(it);
  await splitCombo(printer, unit);
  await looks(edge, shelf, printer);
}

await edgeSession('edge-place-combo-', S, call, steps);
