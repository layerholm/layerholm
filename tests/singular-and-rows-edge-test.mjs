// One of something reads in the singular (p16a-6, p16a-7), and a line of controls keeps its distance (p16a-8): the upload button of the queue
// and „Öffnen mit“ do not touch, at 375 and 1280 px. Without Edge: skipped.
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';
import { requireEdge, edgeSession, APP_STARTED } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const server = await startServer(), call = client(server.H);
await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });

/** The sentences with the number one. @param {any} page @returns {Promise<void>} */
async function singular(page) {
  const texts = await page.inPage(`(() => {
    const quote = projectQuoteResultHtml({ printed: { count: 1, grams: 10, hours: 1 }, planned: { count: 0 } },
      { usePrinted: true, total: 1, gross: 1, base: 1, self: 1, net: 1, piece: 1, qty: 1, ext: { packaging: 0, fee: 0 } });
    const missing = shoppingListShopMissingPriceHtml([{ qty: 1, last_price: 2 }, { qty: 1 }], 'Posten');
    return [quote, missing]; })()`).catch((e) => [String(e)]);
  ok(/1 erfasster Druck ·/.test(texts[0]), `project calculation: „1 erfasster Druck“ (${texts[0].slice(0, 80)})`);
  ok(/Für 1 davon ist es nach deinem letzten Kauf/.test(texts[1] || ''), `shopping list: one price is singular (${texts[1]})`);
}
/** Room between the two controls of the queue's upload card. @param {any} page @param {string} tag @returns {Promise<void>} */
async function room(page, tag) {
  await page.open('#queue', `${APP_STARTED} && document.querySelector('#q-slicer')`);
  const gap = await page.inPage(`(() => { const a = document.querySelector('#q-up').closest('label').getBoundingClientRect(),
    b = document.querySelector('#q-slicer').closest('label').getBoundingClientRect();
    return b.top >= a.bottom ? b.top - a.bottom : b.left - a.right; })()`);
  ok(gap >= 6, `${tag}: room between upload button and „Öffnen mit“ (${gap} px)`);
  await page.shot(`queue-upload-${tag.replaceAll(' ', '-')}`);
  await page.check(tag, 'Warteschlange', Number.parseInt(tag, 10));
}

await edgeSession('edge-rows-', server, call, async (page, edge) => {
  await eachScreen(edge, async ({ tag }) => {
    await room(page, tag);
    await singular(page);
  });
});
