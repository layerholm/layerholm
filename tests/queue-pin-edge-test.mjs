// Fix a queue entry to a printer with one tap, in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark: the question with the
// reasons, "no" stores nothing, "yes" moves the plan, one tap releases it. Nothing is sent to a printer. EDGE_SHOTS=<folder> writes pictures.
// Without Edge: SKIPPED. Run: node tests/queue-pin-edge-test.mjs
import crypto from 'node:crypto';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { startTwoPrinterApp, waitQueueFit, testGcode, openEntryFolds } from './fake-moonraker.mjs';

requireEdge();
const PW = crypto.randomBytes(9).toString('hex');
const { A, B, s: S, call, pB } = await startTwoPrinterApp(PW);
/** The entry as the server has it. @returns {Promise<any>} */
const entry = async () => (await call('GET', 'queue/fit')).body[0];

/** Tap "Hier einplanen" on B and answer the question. @param {any} page @param {boolean} yes @returns {Promise<string>} the question */
async function tapHere(page, yes) {
  await openEntryFolds(page);
  await page.inPage(`(window.asked = [], window.confirm = (t) => (window.asked.push(t), ${yes}), true)`);
  await page.inPage(`document.querySelector('[data-qpin][data-p="${pB.id}"]').click()`);
  ok(await waitUntil(() => page.inPage('window.asked.length > 0'), 30000, 100), 'the app asks first');
  return page.inPage('window.asked[0]');
}

/** "No" keeps it free, "yes" fixes it, "release" frees it. @param {any} page @param {any} edge */
async function tapping(page, edge) {
  const question = await tapHere(page, false);
  ok(/Filament fehlt|keine passende Rolle/.test(question) && question.includes('keinen Druck'), `reasons in the question (${question})`);
  await page.settled();
  ok((await entry()).pinned === null, '"no": nothing stored');
  await tapHere(page, true);
  ok(await waitUntil(async () => (await entry()).pinned?.id === pB.id, 30000, 200), '"yes": fixed');
  ok(await page.waitFor("document.querySelector('.q-printers').closest('[data-qitem]').innerText.includes('Zuordnung lösen')"), 'the card offers to release');
  ok((await entry()).plan.every((p) => p.printer_id === pB.id), 'the plan is on B');
  await eachScreen(edge, async ({ tag, width }) => {
    ok(await page.open('#printer?t=queue', "!!document.querySelector('.tl-card') && !!document.querySelector('[data-qpin]')"), `${tag}: drawn`);
    await openEntryFolds(page);
    const text = await page.inPage("document.querySelector('[data-qitem]').innerText");
    ok(text.includes('Zugeordnet: Voron B') && text.includes('Hier einplanen'), `${tag}: says where (${text.slice(0, 300)})`);
    await page.check(tag, 'queue with a fixed entry', width);
    await page.shot(`queue-pin-${tag.replace(/ /g, '-')}`);
  });
  await page.inPage(`document.querySelector('[data-qpin][data-p=""]').click()`);
  ok(await waitUntil(async () => (await entry()).pinned === null, 30000, 200), 'one tap releases');
}

/** The fixed printer is switched off: the card says why nothing is planned and one tap releases. @param {any} page @param {any} edge */
async function switchedOff(page, edge) {
  await call('POST', `planned/${(await entry()).id}/pin`, { printer_id: pB.id, anyway: true });
  await call('PUT', `printers/${pB.id}`, { active: false });
  await eachScreen(edge, async ({ tag, width }) => {
    ok(await page.open('#printer?t=queue', "!!document.querySelector('[data-qpin]')"), `${tag}: drawn, switched off`);
    const text = await page.inPage("document.querySelector('[data-qitem]').innerText");
    ok(text.includes('Zugeordnet zu Voron B. Der ist nicht aktiv. Die App plant den Eintrag nicht ein.'), `${tag}: says why (${text.slice(0, 300)})`);
    ok(text.includes('Hier einplanen'), `${tag}: another printer can be chosen at once`);
    await page.check(tag, 'queue fixed to a switched-off printer', width);
    await page.shot(`queue-pin-off-${tag.replace(/ /g, '-')}`);
  });
  await page.inPage(`document.querySelector('[data-qpin][data-p=""]').click()`);
  ok(await waitUntil(async () => (await entry()).pinned === null, 30000, 200), 'switched off: one tap releases');
}

try {
  await setFeatures(call, { queue: true, queue_schedule: true, printer_timeline: true });
  await call('POST', 'planned/upload?name=Clip.gcode', testGcode(0.4), 'a', 'application/octet-stream');
  await waitQueueFit(call, 2);
  await edgeSession('edge-pin-', S, call, async (page, edge) => {
    ok(await page.open('#printer?t=queue', "!!document.querySelector('[data-qpin]')"), 'queue drawn');
    await tapping(page, edge);
    await switchedOff(page, edge);
    ok(A.got.length === 0 && B.got.length === 0, 'nothing was sent');
  });
} catch (err) {
  ok(false, `error: ${err.message}`);
  await S.stop();
} finally { A.srv.close(); B.srv.close(); }
