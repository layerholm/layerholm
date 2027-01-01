// The send dialog in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark: something runs on the printer while the dialog is
// open → the start is refused with the reason, the tick "bed is free" is empty again, a new tick starts. Without Edge: SKIPPED.
// Run: node tests/send-bed-edge-test.mjs
import crypto from 'node:crypto';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { startTwoPrinterApp, testGcode, waitQueueFit, redSpoolOn, printOnce, statePolls } from './fake-moonraker.mjs';
import { closeWorld } from './batch-start-calls.mjs';

requireEdge();
const { A, B, s: S, call, pA } = await startTwoPrinterApp(crypto.randomBytes(9).toString('hex'));
/** Uploads that started a print. */
const starts = () => A.got.filter((g) => g.print).length;
/** Tick both boxes and press "Senden". @param {any} page */
const tickAndSend = (page) => page.inPage("(['bed_clear', 'own_risk'].forEach((n) => { const b = document.querySelector(`#modal [name=${n}]`); if (!b.checked) b.click(); }),"
  + " document.querySelector('#modal form').requestSubmit(), true)");

/** Open the dialog of the queue, let something run, send, then send again. @param {any} page @param {any} edge @param {any} at screen */
async function refusedThenSent(page, edge, { tag, width }) {
  ok(await page.open('#printer?t=queue', "!!document.querySelector('.q-printers')"), `${tag}: queue`);
  await page.inPage(`[...document.querySelectorAll('button')].find((b) => b.textContent.includes('An Voron A senden')).click()`);
  ok(await page.waitFor("!!document.querySelector('#modal [name=bed_clear]')"), `${tag}: dialog`);
  const before = starts();
  ok(await printOnce(A, 'complete', async () => false), `${tag}: a print at the device`);
  await statePolls(A);
  await tickAndSend(page);
  ok(await page.waitFor("document.body.innerText.includes('lief inzwischen ein anderer Druck')"), `${tag}: the reason is shown`);
  ok(await page.waitFor("!document.querySelector('#modal [name=bed_clear]').checked && !document.querySelector('#modal button[type=submit]').disabled"),
    `${tag}: the tick is empty again`);
  ok(starts() === before, `${tag}: nothing was started`);
  await page.check(tag, 'send dialog after the refusal', width);
  await page.shot(`send-bed-${tag.replaceAll(' ', '-')}`);
  await tickAndSend(page);
  ok(await waitUntil(() => starts() === before + 1, 30000, 100), `${tag}: after a new tick it starts`);
  ok(await printOnce(A, 'complete', async () => false), `${tag}: printed`);
  await statePolls(A);
}

try {
  await setFeatures(call, { queue: true });
  for (const name of ['Clip', 'Box', 'Hook', 'Knob', 'Cap', 'Pin']) await call('POST', `planned/upload?name=${name}.gcode`, testGcode(0.4), 'a', 'application/octet-stream');
  await waitQueueFit(call, 2);
  await redSpoolOn(call, pA.id);
  await edgeSession('edge-send-bed-', S, call, async (page, edge) => {
    await eachScreen(edge, (at) => refusedThenSent(page, edge, at));
  });
} catch (err) {
  ok(false, `error: ${err.message}`);
} finally {
  await closeWorld(S, [A, B]);
}
