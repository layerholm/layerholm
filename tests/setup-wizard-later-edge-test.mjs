// The setup wizard shows what is stored and saves only what was tapped or confirmed; Escape means "later": nothing typed is lost
// and a line at the top brings the wizard back.
import { ok } from './helpers.mjs';
import { freshEdgeApp } from './edge-app.mjs';
import { APP_STARTED, edgeSession } from './edge-page.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';

const { app, call } = await freshEdgeApp();

/** Title of the open window, empty without one. */
const TITLE = "(document.querySelector('#modal[open] .m-head') || {}).innerText || ''";
/** Press the main button of the wizard. */
const NEXT = "document.querySelector('#modal[open] button[type=submit]').click()";
/** The line that brings the wizard back. */
const BANNER = "!document.querySelector('#setup-banner').hidden";
/** The preselected usage type. */
const CHOSEN = "document.querySelector('input[name=\"wz-usage_type\"]:checked').value";
/** The stored settings. @returns {Promise<Record<string, any>>} */
const settings = async () => (await call('GET', 'settings')).body;

/** Open the app and wait for the wizard. */
async function wizard(page, step) {
  await page.open('#stock', `${APP_STARTED} && document.querySelector('#add-single')`);
  await page.waitFor(`(${TITLE}).includes('(${step}/5)')`);
  await page.settled();
}

/** Step 1 saves nothing by opening; after a reload it shows the stored choice. */
async function storedChoice(page) {
  await page.open('#stock', APP_STARTED);
  await page.inPage("sessionStorage.setItem('setupWizard', '1')");
  await wizard(page, 1);
  ok(!(await settings()).usage_type, 'opening step 1 stores no usage type');
  await call('PUT', 'settings', { usage_type: 'friends', gateway_guest_address: 'http://gateway.test:3100' });
  await wizard(page, 1);
  ok((await page.inPage(CHOSEN)).match(/friend|freunde/i), `after a reload the stored choice is shown: ${await page.inPage(CHOSEN)}`);
  ok((await page.inPage("document.querySelector('#wz-gateway-address').value")) === 'http://gateway.test:3100', 'the stored gateway address is shown');
  ok((await settings()).usage_type.match(/friend|freunde/i), 'and it is still the stored one');
}

/** Escape puts the wizard aside; resuming brings back step and typed values. */
async function later(page, edge) {
  await page.inPage("document.querySelector('input[name=\"wz-gateway-reach\"][value=\"outside\"]').click()");
  await page.inPage("document.querySelector('#wz-gateway-address').value = 'https://typed.test'");
  await page.inPage("document.querySelector('#modal').requestClose()");
  await page.waitFor(BANNER);
  ok(!(await page.inPage(TITLE)), 'the window is closed');
  await eachScreen(edge, async ({ tag, width }) => {
    await page.open('#stock', `${APP_STARTED} && ${BANNER}`);
    await edgeClean(edge, ok, `${tag}: line after "later"`, width);
    await page.shot(`wizard-later-${tag.replaceAll(' ', '-')}`);
  });
  await page.inPage("document.querySelector('#setup-resume').click()");
  await page.waitFor(`(${TITLE}).includes('(1/5)')`);
  ok((await page.inPage("document.querySelector('#wz-gateway-address').value")) === 'https://typed.test', 'the typed address is back');
  ok(await page.inPage("document.querySelector('input[name=\"wz-gateway-reach\"][value=\"outside\"]').checked"), 'the chosen reach is back');
  ok(!(await page.inPage(BANNER)), 'the line is gone while the wizard is open');
}

/** A typed password survives "later" in memory only; the cross ends the setup for good. */
async function passwordAndEnd(page) {
  // "from outside" is still chosen: leaving step 1 asks first
  await page.inPage('window.asked = 0; window.confirm = () => { window.asked += 1; return true; }');
  for (const step of [2, 3, 4]) {
    await page.inPage(NEXT);
    await page.waitFor(`(${TITLE}).includes('(${step}/5)')`);
  }
  ok((await page.inPage('window.asked')) === 1, 'the wizard asked once before it opens to the internet');
  await page.inPage("document.querySelector('input[name=\"pw1\"]').value = 'Geheim-Geheim-99'");
  await page.inPage("document.querySelector('#modal').requestClose()");
  await page.waitFor(BANNER);
  ok(!(await page.inPage('JSON.stringify([{ ...localStorage }, { ...sessionStorage }])')).includes('Geheim'), 'the password is not stored');
  await page.inPage("document.querySelector('#setup-resume').click()");
  await page.waitFor(`(${TITLE}).includes('(4/5)')`);
  ok((await page.inPage("document.querySelector('input[name=\"pw1\"]').value")) === 'Geheim-Geheim-99', 'the typed password is back');
  await page.inPage("document.querySelector('#modal[open] [data-close]').click()");
  await page.settled();
  await page.open('#stock', APP_STARTED);
  await page.settled();
  ok(!(await page.inPage(BANNER)) && !(await page.inPage(TITLE)), 'the cross ends the setup: no line and no wizard after a reload');
}

await edgeSession('edge-wizard-later-', app, call, async (page, edge) => {
  await storedChoice(page);
  await later(page, edge);
  await passwordAndEnd(page);
});
