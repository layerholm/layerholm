// The window of a print in Edge (headless, 127.0.0.1 only): a roll the print never used is taken out by „Entfernen“ or by 0 g; until saving
// the row is only crossed out and can be kept. EDGE_SHOTS=<folder> writes pictures. Without Edge: SKIPPED.
// Run: node tests/print-roll-remove-edge-test.mjs
import './offline.mjs';
import { ok } from './helpers.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { ownerServer, requireEdge, edgeSession } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer();
/** New opened roll with 500 g. @param {string} color @returns {Promise<number>} */
const spool = async (color) => (await call('POST', 'spools', { manufacturer: 'Acme', material: 'PLA', color, weight_g: 1000, price: 20, status: 'opened', remaining_g: 500 })).id;
const grey = await spool('Grau'), black = await spool('Schwarz');
const DAY = new Date().toLocaleDateString('sv');
/** Print of 17.5 g grey and 0.5 g black. @param {string} name @returns {Promise<number>} */
const print = async (name) => (await call('POST', 'prints', { name, date: DAY, duration_s: 600, items: [{ spool_id: grey, grams: 17.5 }, { spool_id: black, grams: 0.5 }] })).id;
/** Remainder of a roll. @param {number} id */
const left = async (id) => (await call('GET', 'spools')).find((s) => s.id === id).remaining_g;
/** The positions of a print. @param {number} id */
const booked = async (id) => (await call('GET', `prints?id=${id}`))[0].items.map((i) => [i.spool_id, i.grams]);
const OUT = "document.querySelectorAll('#modal [data-pi-out]')[1]";
/** Open the window of a print. @param {any} page @param {number} id */
const open = async (page, id) => ok(await page.open(`#printer?t=history&id=${id}`, `!!${OUT}`), 'window of the print');
/** Save the window and wait until it is closed. @param {any} page */
async function save(page) {
  await page.inPage("document.querySelector('#modal form [type=submit], #modal form .btn.primary').click()");
  ok(await page.waitFor("!document.querySelector('#modal[open]')"), 'saved');
}

/** Crossed out, kept again, both at all widths. @param {any} page @param {any} edge @param {number} id */
async function toggles(page, edge, id) {
  await eachScreen(edge, async ({ tag, width }) => {
    await open(page, id);
    await page.inPage(`${OUT}.scrollIntoView({ block: 'center' }), ${OUT}.click()`);
    const gone = await page.inPage(`[${OUT}.textContent, ${OUT}.closest('.pi-row').innerText.includes('geht zurück auf die Rolle')]`);
    ok(gone[0] === 'Doch behalten' && gone[1], `${tag}: the row says what happens (${gone})`);
    await page.check(tag, 'window of the print', width);
    await page.shot(`roll-remove-${tag.replace(/\W+/g, '-')}`);
    await page.inPage(`${OUT}.click()`);
    ok(await page.inPage(`!${OUT}.closest('.pi-gone') && ${OUT}.textContent === 'Entfernen'`), `${tag}: kept again`);
  });
}

await edgeSession('edge-rollout-', S, call, async (page, edge) => {
  const first = await print('Kalibrierung'), second = await print('Zweite');
  ok(await left(black) === 499, 'both prints took black');
  await toggles(page, edge, first);
  await open(page, first);
  await page.inPage(`${OUT}.click()`);
  await save(page);
  ok(JSON.stringify(await booked(first)) === JSON.stringify([[grey, 17.5]]) && await left(black) === 499.5,
    `„Entfernen“: ${JSON.stringify(await booked(first))}, ${await left(black)} g`);
  await open(page, second);
  await page.inPage("(() => { const f = document.querySelectorAll('#modal [data-pi-g]')[1]; f.value = '0'; f.dispatchEvent(new Event('input', { bubbles: true })); })()");
  await save(page);
  ok(JSON.stringify(await booked(second)) === JSON.stringify([[grey, 17.5]]) && await left(black) === 500,
    `0 g: ${JSON.stringify(await booked(second))}, ${await left(black)} g`);
});
