// "Where do I find the access code?": folded help on the card of a Bambu printer, in the setup wizard and in the help.
import './offline.mjs';
import { ok } from './helpers.mjs';
import { requireEdge, edgeSession, screenShot } from './edge-page.mjs';
import { eachScreen, edgeClean } from './edge-cdp.mjs';
import { twoMakers } from './two-makers.mjs';

requireEdge();
const { S, call } = await twoMakers();

/** Opens the printer cards around the Bambu help, so it is on screen. */
const OPEN_HELP = `(() => { const d = document.querySelector('[data-accesscode]:not([hidden])'); d.open = true;
  for (let e = d; e; e = e.parentElement) { if (e.tagName === 'DETAILS') e.open = true; e.hidden = false; } d.scrollIntoView({ block: 'center' }); })()`;

/** The folded help: there for a Bambu printer, hidden for another one. @param {any} page @param {any} edge @returns {Promise<void>} */
async function onTheCards(page, edge) {
  await eachScreen(edge, async ({ tag, width }) => {
    await page.open('#settings?g=printer', `document.querySelector('form[data-prn] details[data-accesscode]')`);
    await page.settled();
    const shown = JSON.parse(await page.inPage(`JSON.stringify([...document.querySelectorAll('form[data-prn]')].map((f) =>
      [f.iface.value, f.querySelector('[data-accesscode]').hidden]))`));
    ok(shown.length === 2 && shown.every(([iface, hidden]) => hidden === (iface !== 'bambu')), `help only on the Bambu card: ${JSON.stringify(shown)}`);
    await page.inPage(OPEN_HELP);
    ok(await page.inPage(`document.querySelector('[data-accesscode]:not([hidden])').offsetHeight`) > 100, `${tag}: the open help is on screen`);
    await edgeClean(edge, ok, `${tag}: printer cards with access code help`, width);
    await screenShot(edge, `access-code-card-${tag.replaceAll(' ', '-')}`);
    await page.open('#help?q=Zugangscode', `document.querySelector('#view').innerText.includes('Zugangscode')`);
    await page.inPage(`document.querySelectorAll('#view details').forEach((d) => { d.open = true; })`);
    ok(/X1 Carbon/.test(await page.inPage(`document.querySelector('#view').innerText`)), `${tag}: the help lists the models`);
    await edgeClean(edge, ok, `${tag}: help about the access code`, width);
    await page.shot(`access-code-help-${tag.replaceAll(' ', '-')}`);
  });
}

/** The setup wizard shows the help below a found Bambu printer. @param {any} page @returns {Promise<void>} */
async function wizard(page) {
  const text = await page.inPage(`(() => { document.body.insertAdjacentHTML('beforeend', '<div id="wz-found"></div>');
    authPick = { iface: 'bambu', ip: '127.0.0.9', name: 'A1' }; authWizardShowFoundPrinter();
    const help = document.querySelector('#wz-found [data-accesscode]'); const shown = help && !help.hidden && help.textContent;
    authPick = null; document.querySelector('#wz-found').remove(); return shown; })()`);
  ok(/Wo finde ich den Zugangscode/.test(text) && /X1 Carbon/.test(text), 'wizard: help below the found printer');
}

await edgeSession('edge-access-code-', S, call, async (page, edge) => {
  await onTheCards(page, edge);
  await wizard(page);
});
