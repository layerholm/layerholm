// Operator view in Edge (headless, 127.0.0.1 only) with a fake printer that has finished: ticking "take it off" also settles the point
// in "Wartet auf dich", taking the tick back brings it back; settled elsewhere, step 1 only asks to check the bed.
// EDGE_SHOTS=<folder> writes pictures. Without Edge: SKIPPED. Run: node tests/operator-plate-edge-test.mjs
import crypto from 'node:crypto';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession, screenSize } from './edge-page.mjs';
import { startTwoPrinterApp, waitQueueFit, testGcode, redSpoolOn, printOnce, endTwoPrinterApp } from './fake-moonraker.mjs';

requireEdge();
const app = await startTwoPrinterApp(crypto.randomBytes(9).toString('hex'));
const { A, s: S, call, pA } = app;
const STEP = "document.querySelector('[data-op-tick=part]')";
const TAKE = 'abnehmen', CHECK = 'Prüfen, dass das Druckbett leer';
/** Largest distance in px between the button of the view and the button above it */
const NEAR = 10;
/** Distances of the first button to the button above it and to the tile below (null: the tiles stand side by side) */
const GAPS = `(() => { const tiles = [...document.querySelectorAll('.tab-ptile')].map((t) => t.getBoundingClientRect());
  const own = document.querySelector('.tab-ptile .op-btn').getBoundingClientRect();
  const note = document.querySelector('.tab-ptile [data-pnote-edit]').getBoundingClientRect();
  return [Math.round(own.top - note.bottom), tiles[1].top > tiles[0].top ? Math.round(tiles[1].top - own.bottom) : null]; })()`;
/** The point of the finished printer in "Wartet auf dich". @returns {Promise<any>} */
const point = async () => (await call('GET', 'waiting')).body.items.find((x) => x.clear === pA.id);
/** Text of step 1. @param {any} page */
const step = (page) => page.inPage(`${STEP}.closest('li').innerText`);
/** Open the view anew. @param {any} page */
const open = async (page) => ok(await page.open(`#tablet?p=${pA.id}`, `!!${STEP}`), 'operator view');
/** The button stands at its own tile. @param {any} page @param {any} edge */
async function tiles(page, edge) {
  for (const width of [375, 1280]) {
    await screenSize(edge, width, 900);
    ok(await page.open('#tablet?t=printer', "document.querySelectorAll('.tab-ptile .op-btn').length === 3"), 'tiles of the tablet');
    const [above, below] = await page.inPage(GAPS);
    ok(above <= NEAR && (below === null || below >= 2 * above), `${width} px: the button belongs to its tile (${above} px above, ${below} px to the next tile)`);
    await page.shot(`tablet-tiles-${width}`);
  }
}

try {
  await setFeatures(call, { queue: true, operator_view: true, tablet: true, waiting_list: true });
  await call('POST', 'planned/upload?name=Clip.gcode', testGcode(0.4), 'a', 'application/octet-stream');
  await waitQueueFit(call, 1);
  await redSpoolOn(call, pA.id);
  ok(await printOnce(A, 'complete', async () => false), 'A printed');
  ok(await waitUntil(async () => !!(await point()), 30000, 300), 'the finished print waits');
  await edgeSession('edge-plate-', S, call, async (page, edge) => {
    await screenSize(edge, 375, 900);
    await open(page);
    ok((await step(page)).includes(TAKE), 'step 1 asks to take the part off');
    await page.inPage(`${STEP}.click()`);
    ok(await waitUntil(async () => !(await point()), 10000, 200), 'the tick settles the point in "Wartet auf dich"');
    await open(page);
    ok((await step(page)).includes(TAKE) && await page.inPage(`${STEP}.checked`), 'the own tick stays as it was');
    await page.inPage(`${STEP}.click()`);
    ok(await waitUntil(async () => !!(await point()), 10000, 200), 'taking the tick back brings the point back');
    await call('POST', 'waiting/cleared', { key: (await point()).key });
    await page.inPage('sessionStorage.clear()');
    for (const width of [375, 1280]) {
      await screenSize(edge, width, 900);
      await open(page);
      const text = await step(page);
      ok(text.includes(CHECK) && !text.includes(TAKE), `${width} px: ticked off elsewhere, only the bed is checked (${text})`);
      await page.check(`${width} px`, 'operator view', width);
      await page.shot(`operator-cleared-${width}`);
    }
    await tiles(page, edge);
  });
} catch (err) {
  ok(false, `error: ${err.message}`);
  await S.stop();
} finally {
  endTwoPrinterApp(app);
}
