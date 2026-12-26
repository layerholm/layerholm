// A window with a code or secret that is shown only once closes through its own button: not by Escape (also twice), back or the cross.
import { ok } from './helpers.mjs';
import { freshEdgeApp } from './edge-app.mjs';
import { APP_STARTED, edgeSession } from './edge-page.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';

const { app, call } = await freshEdgeApp();

/** Press Escape as the keyboard does. */
async function escape(edge) {
  const key = { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 };
  for (const type of ['keyDown', 'keyUp']) await edge.dispatch('Input.dispatchKeyEvent', { type, ...key });
}
/** How to open each window, and its element. */
const WINDOWS = [
  ['recovery code', "void backupCodeShow('AAAA-BBBB')", '.backup-code-dlg'],
  ['backup codes of two-factor', "authTwoFaPresentCodes(['1111', '2222'])", '#modal'],
  ['webhook secret', "interfaceWebhookShowSecret('s3cr3t-s3cr3t')", '#modal'],
];

/** Open the window over the page "More", reached from the stock page, so that back has somewhere to go. */
async function show(page, open, isOpen) {
  await page.open('#stock', APP_STARTED);
  await page.inPage("location.hash = '#more'");
  await page.settled();
  await page.inPage(open);
  await page.waitFor(isOpen);
}

/** Every way out but the own button leaves the window open. */
async function held(page, edge, [name, open, box]) {
  const isOpen = `!!document.querySelector('${box}[open]')`;
  await eachScreen(edge, async ({ tag, width }) => {
    await show(page, open, isOpen);
    await edgeClean(edge, ok, `${tag}: ${name}`, width);
    await page.shot(`once-${name.replaceAll(' ', '-')}-${tag.replaceAll(' ', '-')}`);
  });
  await show(page, open, isOpen);
  await escape(edge);
  await escape(edge);
  ok(await page.inPage(isOpen), `${name}: Escape twice leaves it open`);
  await page.inPage('history.back()');
  await page.settled();
  ok(await page.inPage(`${isOpen} && location.hash === '#more'`), `${name}: back leaves it open`);
  ok(!(await page.inPage(`document.querySelectorAll('${box} [data-close]').length`)), `${name}: no cross and no close button`);
  await page.inPage(`document.querySelector('${box} button[type=submit], ${box} button[value=ok]').click()`);
  if (name !== 'webhook secret') ok(await page.inPage(isOpen), `${name}: the button waits for the confirmation`);
  await page.inPage(`const c = document.querySelector('${box} input[type=checkbox]'); if (c) { c.checked = true; }`);
  await page.inPage(`document.querySelector('${box}[open] button[type=submit], ${box}[open] button[value=ok]')?.click()`);
  await page.waitFor(`!${isOpen}`);
  ok(true, `${name}: its own button closes it`);
}

await edgeSession('edge-once-', app, call, async (page, edge) => {
  for (const window of WINDOWS) await held(page, edge, window);
});
