// "Leave out a failed part" in the browser: offer on the printer page only while a print runs, window with the plate from above and the list, a tap
// ticks a part, the question names printer and part, a "no" sends nothing, "yes" sends and the part shows as gone; the record form then proposes
// "partly good". Both widths, light and dark. No real printer.
import './offline.mjs';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession, declineQuestions } from './edge-page.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';
import { startSkipWorld } from './skip-world.mjs';

requireEdge();
const W = await startSkipWorld();
await setFeatures(W.call, { skip_objects: true });
ok(await W.followed(), 'both prints followed');
/** Open the window of one printer. @param {any} page @param {number} id */
async function openWindow(page, id) {
  await page.open(`#printer?p=${id}`, `document.querySelector('[data-skipopen="${id}"]')`);
  await page.settled();
  await page.inPage(`document.querySelector('[data-skipopen="${id}"]').click()`);
  await page.waitFor(`document.querySelector('#modal .skip-plate')`);
  await page.settled();
}
/** Tap a part in the picture. @param {any} page @param {string} key */
const tap = (page, key) => page.inPage(`document.querySelector('#modal [data-skippart="${key}"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
/** How often the command went to the printer */
const sent = () => W.fake.requests.filter((r) => r.print?.command === 'skip_objects').length;

/** The offer and the window on both widths, light and dark. @param {any} page @param {any} edge */
async function screens(page, edge) {
  await eachScreen(edge, async ({ tag, width }) => {
    await page.open(`#printer?p=${W.ids.bambu}`, `document.querySelector('[data-skipopen]')`);
    await page.settled();
    await page.shot(`skip-page-${tag.replaceAll(' ', '-')}`);
    await openWindow(page, W.ids.bambu);
    await tap(page, '632');
    await edgeClean(edge, ok, `${tag}: window`, width);
    await page.shot(`skip-window-${tag.replaceAll(' ', '-')}`);
    await page.inPage(`document.querySelector('#modal [data-close]').click()`);
  });
}

/** Tap, question, "no", "yes". @param {any} page */
async function leaveOut(page) {
  await openWindow(page, W.ids.bambu);
  await tap(page, '632');
  ok(await page.inPage(`document.querySelector('#modal .skip-list input[value="632"]').checked`), 'a tap on the picture ticks the list');
  const question = await declineQuestions(page);
  await page.inPage(`document.querySelector('#modal form').requestSubmit()`);
  await page.settled();
  const text = await question();
  ok(/P1S/.test(text) && /Ring/.test(text) && /nicht rückgängig/.test(text), `question names printer, part and that it stays: ${text}`);
  ok(sent() === 0, 'a "no" sends nothing');
  await page.inPage('window.confirm = () => true');
  await page.inPage(`document.querySelector('#modal form').requestSubmit()`);
  ok(await waitUntil(() => sent() === 1, 15000), 'the "yes" sends the command once');
  await page.waitFor(`!document.querySelector('#modal[open]')`);
  await openWindow(page, W.ids.bambu);
  ok(await page.inPage(`document.querySelector('#modal .skip-list input[value="632"]').disabled`), 'the part shows as left out');
  await page.inPage(`document.querySelector('#modal [data-close]').click()`);
}

/** The record form and the window of a print still to rate propose "partly good". @param {any} page */
async function proposals(page) {
  await page.open('#printer?t=record', `document.querySelector('#view').innerText.includes('Trio')`);
  await page.settled();
  await page.shot('skip-record-list');
  await page.inPage(`document.querySelector('#view .plate-pick[data-job]').click()`);
  await page.waitFor(`document.querySelector('#pf-parts') && !document.querySelector('#pf-parts').hidden`);
  ok(await page.inPage(`document.querySelector('[data-res="partial"]').classList.contains('on')`), 'the record form proposes "partly good"');
  ok(await page.inPage(`document.querySelector('#pf-pok').value + '/' + document.querySelector('#pf-ptot').value`) === '2/3', 'with 2 of 3 parts good');
  await page.shot('skip-record-form');
  const shown = await page.inPage(`JSON.stringify([printsSkipShown({ review: 1, success: 1, parts_skipped: 1, parts_count: 3, parts_total: null }),
    printsSkipShown({ review: 2, success: 1, parts_skipped: 1, parts_count: 3 }), printsSkipShown({ review: 1, success: 0, parts_skipped: 1, parts_count: 3 })])`);
  const [rate, running, aborted] = JSON.parse(shown);
  ok(rate.parts_ok === 2 && rate.parts_total === 3 && rate.success === 0 && rate.proposed, 'a print still to rate is proposed as partly good');
  ok(!running.proposed && !aborted.proposed, 'a running or aborted print is not');
}

await edgeSession('edge-skip-', { H: W.s.H, stop: W.stop, log: W.s.log }, W.call, async (page, edge) => {
  await screens(page, edge);
  await leaveOut(page);
  await proposals(page);
});
