// The reminder to air the room in the browser: in the operator view and in the send dialog, closed with ✕ for this print. Both widths, light and
// dark. Fake Moonraker printers on 127.0.0.1, no real printer.
import './offline.mjs';
import crypto from 'node:crypto';
import { ok, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';
import { startTwoPrinterApp, testGcode, waitQueueFit, redSpoolOn } from './fake-moonraker.mjs';
import { closeWorld } from './batch-start-calls.mjs';

requireEdge();
const { A, B, s, call, pA } = await startTwoPrinterApp(crypto.randomBytes(9).toString('hex'));
await setFeatures(call, { queue: true, operator_view: true, tablet: true });
await call('POST', 'planned/upload?name=Holder.gcode', testGcode(0.4).replace('filament_type = PLA', 'filament_type = ABS'), 'a', 'application/octet-stream');
await waitQueueFit(call, 2);
await redSpoolOn(call, pA.id);
const card = `document.querySelector('.op-view .snote-fume')`;

/** The operator view and the send dialog. @param {any} page @param {any} edge */
async function screens(page, edge) {
  await eachScreen(edge, async ({ tag, width }) => {
    await page.open(`#tablet?p=${pA.id}`, card);
    await page.settled();
    await edgeClean(edge, ok, `${tag}: operator view`, width);
    await page.shot(`fume-operator-${tag.replaceAll(' ', '-')}`);
    await page.inPage(`document.querySelector('[data-op-start]').click()`);
    await page.waitFor(`document.querySelector('#modal .snote-fume')`);
    await page.settled();
    await edgeClean(edge, ok, `${tag}: send dialog`, width);
    await page.shot(`fume-send-${tag.replaceAll(' ', '-')}`);
    await page.inPage(`document.querySelector('#modal [data-close]').click()`);
  });
}

/** ✕ closes it for this print, also after the page is opened again. @param {any} page */
async function dismiss(page) {
  await page.open(`#tablet?p=${pA.id}`, card);
  await page.inPage(`document.querySelector('.op-view [data-fumeoff]').click()`);
  ok(await page.inPage(`!${card}`), '✕ closes the reminder');
  await page.open('#tablet?t=printer', `!document.querySelector('.op-view')`);
  await page.open(`#tablet?p=${pA.id}`, `document.querySelector('.op-view [data-op-start]')`);
  await page.settled();
  ok(await page.inPage(`!${card}`), 'it stays closed for this print');
}

await edgeSession('edge-fume-', { H: s.H, stop: () => closeWorld(s, [A, B]), log: s.log }, call, async (page, edge) => {
  await screens(page, edge);
  await dismiss(page);
});
