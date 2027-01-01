// Queue in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark: a locked printer, a priority entry and hints on one page.
// Checks no overflow and no errors; EDGE_SHOTS=<folder> writes the pictures. "✓ Gedruckt" counts one copy down (also on a double tap), the last one
// ticks the entry off, both with a notice and "Rückgängig". Without Edge: SKIPPED.
import crypto from 'node:crypto';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { startTwoPrinterApp, waitQueueFit, queueTestFile, openEntryFolds } from './fake-moonraker.mjs';

requireEdge();
/** Press "✓ Gedruckt" on an entry, then "Rückgängig" in the notice. @param {any} page @param {any} call @param {number} id @param {number} qty @returns {Promise<void>} */
async function printedAndBack(page, call, id, qty) {
  /** The entry as the server has it. @returns {Promise<any>} */
  const entry = async () => (await call('GET', 'planned')).body.items.find((i) => i.id === id);
  await call('PUT', `planned/${id}`, { qty });
  await page.open('#printer?t=queue', `!!document.querySelector('[data-qdone="${id}"]')`);
  await page.inPage(`(() => { const b = document.querySelector('[data-qdone="${id}"]'); b.click(); b.click(); })()`); // a double tap is one copy
  await waitUntil(() => page.inPage("!!document.querySelector('#toast .toast-undo')"), 30000, 100);
  const after = await entry(), notice = await page.inPage("document.querySelector('#toast span').textContent");
  const left = qty > 1 ? after.qty === qty - 1 && !after.done : !!after.done;
  const expected = qty > 1 ? `Einmal gedruckt, noch ${qty - 1}× in der Warteschlange` : 'Als gedruckt abgehakt';
  ok(left && notice === expected, `qty ${qty}: counted once (${after.qty}, ${after.done}, ${notice})`);
  await page.inPage("document.querySelector('#toast .toast-undo').click()");
  ok(await waitUntil(async () => { const e = await entry(); return e.qty === qty && !e.done; }, 30000, 100), `qty ${qty}: undone`);
}
const { A, B, s: S, call, pA } = await startTwoPrinterApp(crypto.randomBytes(9).toString('hex'));
try {
  await setFeatures(call, { queue: true });
  const first = (await queueTestFile(call, 0.4)).ids[0];
  const second = (await queueTestFile(call, 0.4)).ids[0];
  await waitQueueFit(call, 2);
  await call('POST', 'printer/lock', { id: pA.id, reason: 'Düse verstopft' });
  await call('PUT', `planned/${second}`, { priority: 2 });
  await call('PUT', `planned/${first}`, { hints: [{ pct: 40, text: 'Magnete einlegen' }] });
  await edgeSession('edge-queue-both-', S, call, async (page, edge) => {
    await eachScreen(edge, async ({ tag, width }) => {
      ok(await page.open('#printer?t=queue', "!!document.querySelector('.q-printers')"), `${tag}: Warteschlange steht`);
      await openEntryFolds(page);
      const text = await page.inPage('document.body.innerText');
      ok(text.includes('gesperrt: Düse verstopft') && text.includes('Magnete einlegen'), `${tag}: Sperre und Hinweis stehen zusammen im Text`);
      await page.check(tag, 'Warteschlange mit Sperre, Priorität und Hinweis', width);
      await page.shot(`queue-both-${tag.replace(/ /g, '-')}`);
    });
    await printedAndBack(page, call, first, 3);
    await printedAndBack(page, call, second, 1);
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
} finally { A.srv.close(); B.srv.close(); }
