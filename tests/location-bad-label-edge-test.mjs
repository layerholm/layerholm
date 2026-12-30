// A mistyped QR label in the window of a storage location: nothing is saved, neither the new place nor the change, and the window stays open.
import './offline.mjs';
import { ok } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, APP_STARTED } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer();
await call('POST', 'locations', { name: 'Regal' });
/** Name and capacity of the places. @returns {Promise<string[]>} */
const places = async () => (await call('GET', 'locations')).map((/** @type {any} */ l) => `${l.name}:${l.capacity ?? ''}`);

/** Fill the window of a place and press save. @param {any} page @param {string} place object for locationsEdit @param {Record<string, string>} typed */
async function save(page, place, typed) {
  await page.open('#settings', `${APP_STARTED} && typeof locationsEdit === 'function'`);
  await page.inPage(`(window.told = [], window.plainToast = window.plainToast || toast, window.toast = (t) => (window.told.push(t), window.plainToast(t)), true)`);
  await page.inPage(`loadSuggest().then(() => locationsEdit(${place}, () => {})).then(() => true)`);
  await page.waitFor(`document.querySelector('#modal[open] [name="qr_codes"]')`);
  await page.inPage(`(Object.entries(${JSON.stringify(typed)}).forEach(([n, v]) => { document.querySelector('#modal [name="' + n + '"]').value = v; }), true)`);
  await page.inPage(`(document.querySelector('#modal form').requestSubmit(), true)`);
  await page.waitFor('window.told.length > 0');
  return page.inPage('window.told.join(" ")');
}

await edgeSession('edge-location-label-', S, call, async (page) => {
  const before = await places();
  const told = await save(page, '{}', { name: 'Kiste', qr_codes: 'K-2, falsch_1' });
  ok(/„FALSCH_1“ ist kein gültiges Etikett/.test(told), `new place: says which label: ${told}`);
  ok(String(await places()) === String(before), `new place: not created: ${await places()}`);
  await save(page, 'locById(1)', { capacity: '7', qr_codes: 'too-long-123' });
  ok(String(await places()) === String(before), `saved place: unchanged: ${await places()}`);
  ok(await save(page, '{}', { name: 'Kiste', qr_codes: 'K-2' }) === 'Gespeichert' && (await places()).length === before.length + 1, 'a good label saves');
});
