// A fresh installation has no printer: the pages say what to do, and the printer picked in the setup wizard gets its card, once, with its address.
import './offline.mjs';
import { ok } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession } from './edge-page.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer({ noPrinter: true });
const PICK = { type: 'bambu', ip: '127.0.0.9', serial: '0948AB000000001', model: 'H2C', name: 'H2C' };
/** Names of the printers on the server. @returns {Promise<string[]>} */
const names = async () => (await call('GET', 'printers')).map((/** @type {any} */ p) => p.name);

/** The pages about printers without one. @param {any} page @param {any} edge @returns {Promise<void>} */
async function withoutPrinter(page, edge) {
  await eachScreen(edge, async ({ tag, width }) => {
    for (const [route, ready] of [['settings', '#prn-add'], ...['printer', 'ams', 'nozzles', 'calculator', 'analysis'].map((r) => [r, '#view > *'])]) {
      await page.open(`#${route}`, `document.querySelector(${JSON.stringify(ready)})`);
      await edgeClean(edge, ok, `${tag}: ${route} without a printer`, width);
      if (route !== 'settings') await page.shot(`first-printer-${route}-${tag.replaceAll(' ', '-')}`);
    }
  });
  for (const route of ['printer', 'ams']) {
    await page.open(`#${route}`, `document.querySelector('#view a[href*="settings"]')`);
    ok(/Noch kein Drucker eingerichtet/.test(await page.inPage(`document.querySelector('#view').innerText`)), `${route}: says that a printer is missing and leads to its card`);
  }
  await page.open('#settings', `document.querySelector('#prn-add')`);
  ok((await page.inPage(`document.querySelector('#prn-add').textContent`)).trim() === '+ Drucker hinzufügen', 'the button does not speak of a further printer');
  ok((await names()).length === 0, 'looking around creates none');
}

/** Picked in the wizard: one card, open, with address and serial number. @param {any} page @returns {Promise<void>} */
async function pickedInWizard(page) {
  await page.inPage(`sessionStorage.setItem('pfPick', ${JSON.stringify(JSON.stringify(PICK))})`);
  await page.open('#settings', `document.querySelector('form[data-prn] [name="ip"]')?.value === '${PICK.ip}'`);
  await page.settled();
  ok(await page.inPage(`document.querySelector('form[data-prn] [name="serial"]').value`) === PICK.serial, 'serial number is in the card');
  ok(await page.inPage(`sessionStorage.getItem('pfPick')`) === null, 'the pick is used up');
  ok((await names()).length === 1, `exactly one printer: ${await names()}`);
  ok(await page.inPage('leaveUnsaved()'), 'the filled card counts as unsaved until it is stored');
  await page.open('#settings', `document.querySelector('form[data-prn]')`);
  await page.settled();
  ok((await names()).length === 1, 'reloading adds no second one');
}

await edgeSession('edge-first-printer-', S, call, async (page, edge) => {
  await withoutPrinter(page, edge);
  await pickedInWizard(page);
});
