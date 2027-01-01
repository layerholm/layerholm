// Desiccant in the browser: the dialog of a dry box, the row on „Wartet auf dich“ with „Gewechselt“ and its step back, the price settings.
import './offline.mjs';
import { ok, setFeatures } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, screenShot } from './edge-page.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer();
await setFeatures(call, { desiccant: true, abrasive_wear: true, waiting_list: true });
const box = await call('POST', 'locations', { name: 'Trockenbox', is_dry: 1, desiccant: 'Silicagel', desiccant_g: 500, desiccant_at: '2026-01-01', desiccant_days: 30 });
/** Date of the last change on the server. @returns {Promise<string>} */
const changed = async () => (await call('GET', 'locations')).find((/** @type {any} */ l) => l.id === box.id).desiccant_at;

/** The three screens at both widths, light and dark. @param {any} page @param {any} edge */
async function looks(page, edge) {
  await eachScreen(edge, async ({ tag, width }) => {
    const name = tag.replaceAll(' ', '-');
    await page.open('#waiting', `document.querySelector('[data-wdone]')`);
    await edgeClean(edge, ok, `${tag}: waiting`, width);
    await screenShot(edge, `desiccant-waiting-${name}`);
    await page.open('#settings?g=stock&f=loc-list', `document.querySelector('#loc-list [data-ren="${box.id}"]')`);
    await page.inPage(`document.querySelector('#loc-list [data-ren="${box.id}"]').click()`);
    ok(await page.waitFor(`document.querySelector('[data-desiccant][open] [name=desiccant_at]')`), `${tag}: the dialog of the dry box shows the desiccant`);
    await page.inPage(`document.querySelector('[data-desiccant]').scrollIntoView({ block: 'center' })`);
    await edgeClean(edge, ok, `${tag}: dialog`, width);
    await screenShot(edge, `desiccant-dialog-${name}`);
  });
}

await edgeSession('edge-desiccant-', S, call, async (page, edge) => {
  await page.open('#waiting', `typeof state === 'object'`);
  await looks(page, edge);
  await page.open('#waiting', `document.querySelector('[data-wdone]')`);
  await page.inPage(`document.querySelector('[data-wdone]').click()`);
  ok(await page.waitFor(`!document.querySelector('[data-wdone]')`), '„Gewechselt“ takes the row away');
  ok(await changed() !== '2026-01-01', `the date is today (${await changed()})`);
  await page.inPage(`document.querySelector('.toast button, #toast button').click()`);
  ok(await page.waitFor(`document.querySelector('[data-wdone]')`), '„Rückgängig“ brings it back');
  ok(await changed() === '2026-01-01', `with the old date (${await changed()})`);
  await page.open('#settings?g=costs&f=set-form', `document.querySelector('[name=abrasive_wear_maint]')`);
  await page.inPage(`document.querySelector('[name=abrasive_wear_maint]').scrollIntoView({ block: 'center' })`);
  await screenShot(edge, 'wear-settings');
});
