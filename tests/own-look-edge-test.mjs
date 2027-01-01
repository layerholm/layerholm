// The look of the own device for accounts without admin right: light or dark and the style can be chosen, stay after a reload and touch nobody else;
// what counts for everybody (picture, style for new devices) is not offered. Also: the help leads to the chip „Ohne Gramm“ in the history.
import './offline.mjs';
import { ok } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, screenSize } from './edge-page.mjs';
import { edgeCookie } from './edge-cdp.mjs';
import { loginTestAccounts } from './roles-fixture.mjs';

requireEdge();
const { S, call } = await ownerServer();
await loginTestAccounts(call, 'Darstellung-Passwort-1');
await call('POST', 'prints', { name: 'Ohne Rolle', date: new Date().toISOString().slice(0, 10), duration_s: 3600, items: [] });
const before = (await call('GET', 'settings')).style_default;
const DARK = "document.documentElement.hasAttribute('data-dark')";
/** Is this element there and visible? @param {string} sel selector @returns {string} expression for the page */
const SEEN = (sel) => `!!document.querySelector('${sel}')?.checkVisibility()`;

/** Choose light, dark and a style as one account. @param {any} page @param {string} who @param {number} width */
async function choose(page, who, width) {
  await page.open('#settings?g=display&f=theme', SEEN('#set-display [data-theme="dark"]'));
  await page.inPage(`document.querySelector('#set-display [data-theme="light"]').click()`);
  ok(!await page.inPage(DARK), `${who} ${width}: light`);
  await page.inPage(`document.querySelector('#set-display [data-theme="dark"]').click()`);
  ok(await page.waitFor(DARK), `${who} ${width}: dark after a click`);
  await page.inPage(`document.querySelector('#set-display [data-style="paper"]').click()`);
  await page.settled();
  await page.check(`${who} ${width}`, 'own look', width);
  await page.shot(`own-look-${who}-${width}`);
  ok(!await page.inPage("!!document.querySelector('#stl-default, #bg-img, [data-gfx]')"), `${who} ${width}: nothing that counts for everybody`);
  await page.open('#stock', "document.querySelector('#view > *')");
  ok(await page.inPage(`${DARK} && document.documentElement.dataset.style === 'paper'`), `${who} ${width}: stays after a reload`);
}

await edgeSession('edge-own-look-', S, call, async (page, edge) => {
  for (const [who, jar] of [['workshop', 'w'], ['view', 'v']]) {
    await edgeCookie(edge, call.jar[jar], S.H);
    for (const width of [375, 1280]) {
      await screenSize(edge, width, 900);
      await choose(page, who, width);
    }
    await page.open('#printer?t=history&f=nograms', SEEN('[data-df="nograms"].on'));
    ok(await page.waitFor("!!document.querySelector('[data-df=\"nograms\"].jump-target')"), `${who}: the help leads to the chip`);
  }
  const after = (await call('GET', 'settings')).style_default;
  ok(after === before, `the style of the workshop is untouched (${before} → ${after})`);
});
