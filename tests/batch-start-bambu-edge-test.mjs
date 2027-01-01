// The question about the build plate in the batch window, in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark: without
// the answer the window stays and nothing is sent, with it the file goes to the Bambu stand-in. Without Edge: SKIPPED.
// Run: node tests/batch-start-bambu-edge-test.mjs
import { ok, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { startBambuBatch } from './batch-start-bambu.mjs';

requireEdge();
const world = await startBambuBatch();
const { s: S, call, fake, id } = world;
/** Open the batch window from the queue and tick the bed. @param {any} page */
async function openTicked(page) {
  ok(await page.open('#printer?t=queue', "!!document.querySelector('[data-batch-open]')"), 'queue page');
  await page.inPage("document.querySelector('[data-batch-open]').click()");
  ok(await page.waitFor(`!!document.querySelector('[name=plate_${id}]')`), 'the window asks about the plate');
  await page.inPage(`(document.querySelector('[name=bed_${id}]').click(), document.querySelector('[name=own_risk]').click(), true)`);
}
/** Press the submit button of the window. @param {any} page */
const submit = (page) => page.inPage("document.querySelector('[name=own_risk]').closest('form').requestSubmit()");

try {
  ok(await waitUntil(async () => (await call('GET', 'queue/batch')).body.printers.length === 1, 30000, 300), 'a proposal');
  ok(await waitUntil(async () => (await call('GET', `printer/live?id=${id}`)).body.ams?.length === 1, 30000, 100), 'the AMS is reported');
  await edgeSession('edge-batch-bambu-', S, call, async (page, edge) => {
    await eachScreen(edge, async ({ tag, width }) => {
      await openTicked(page);
      await submit(page);
      ok(await page.waitFor("document.body.innerText.includes('Bestätige die Druckplatte')"), `${tag}: no start without the answer`);
      await page.check(tag, 'plate question in the batch window', width);
      await page.shot(`batch-plate-${tag.replace(/ /g, '-')}`);
      await page.inPage('formModal.close()');
    });
    ok(!Object.keys(fake.stored).length, 'nothing was sent so far');
    await openTicked(page);
    await page.inPage(`(document.querySelector('[name=plate_${id}]').click(), true)`);
    await submit(page);
    ok(await waitUntil(() => Object.keys(fake.stored).length === 1, 30000, 100), 'with the answer the file goes to the printer');
  });
} catch (err) {
  ok(false, `error: ${err.message}`);
} finally {
  await world.stop();
}
