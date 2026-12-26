// Settings that are no form on the settings page (tests/settings-fields-edge-test.mjs): storage location dialog, address of the QR codes and the
// display choices of this device with the dark look. Change, reload, compare.
import { ok } from './helpers.mjs';
import { settled } from './edge-cdp.mjs';

/** Page script: set a field and fire the events the app listens to. @param {string} selector @param {string} value @returns {string} */
const setScript = (selector, value) => `(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.value = ${JSON.stringify(value)};
  for (const type of ['input', 'change']) e.dispatchEvent(new Event(type, { bubbles: true })); })()`;
/** Page script: fold everything out. */
const UNFOLD = `document.querySelectorAll('details').forEach((d) => { d.open = true; })`;

/** Open the settings again from a blank page. @param {any} page @param {string} ready expression @returns {Promise<void>} */
async function reload(page, ready) {
  await page.open('#settings', `document.querySelector(${JSON.stringify(ready)})`);
  await page.inPage(UNFOLD);
}

/** A storage location: every field of its window. @param {any} page @param {any} edge @param {(p: string) => Promise<any>} get @returns {Promise<void>} */
async function location(page, edge, get) {
  await reload(page, '#loc-add');
  await page.inPage(`document.querySelector('#loc-add').click()`);
  await page.waitFor(`document.querySelector('#modal [name="capacity"]')`);
  await page.inPage(setScript('#modal [name="name"]', 'Probefach'));
  await page.inPage(setScript('#modal [name="capacity"]', '12'));
  await page.inPage(`document.querySelector('#modal [name="is_dry"]').checked = true; document.querySelector('#modal form').requestSubmit()`);
  await settled(edge, 400);
  const stored = (await get('locations')).find((l) => l.name === 'Probefach');
  ok(!!stored && Number(stored.capacity) === 12 && !!stored.is_dry, `Lagerort: auf dem Server ${JSON.stringify(stored)}`);
  await reload(page, `[data-ren="${stored.id}"]`);
  await page.inPage(`document.querySelector('[data-ren="${stored.id}"]').click()`);
  await page.waitFor(`document.querySelector('#modal [name="capacity"]')`);
  const shown = await page.inPage(`[...document.querySelectorAll('#modal [name="name"], #modal [name="capacity"]')].map((e) => e.value).join()
    + document.querySelector('#modal [name="is_dry"]').checked`);
  ok(shown === 'Probefach,12true', `Lagerort: nach dem Neuladen ${shown}`);
}

/** Address of the QR codes. @param {any} page @param {any} edge @param {(p: string) => Promise<any>} get @returns {Promise<void>} */
async function qrAddress(page, edge, get) {
  await reload(page, '#qr-base');
  await page.inPage(setScript('#qr-base', 'http://layerholm.test'));
  await page.inPage(`document.querySelector('#qr-base-save').click()`);
  await settled(edge, 400);
  ok((await get('settings')).qr_base === 'http://layerholm.test', 'QR-Adresse: auf dem Server gespeichert');
  await reload(page, '#qr-base');
  ok(await page.inPage(`document.querySelector('#qr-base').value`) === 'http://layerholm.test', 'QR-Adresse: nach dem Neuladen da');
}

/**
 * Dark look and the times of the automatic change (this device), default style for new devices (server).
 * @param {any} page
 * @param {any} edge
 * @param {(p: string) => Promise<any>} get
 * @returns {Promise<void>}
 */
async function display(page, edge, get) {
  await reload(page, '#view [data-theme="time"]');
  await page.inPage(`document.querySelector('#view [data-theme="time"]').click()`);
  await settled(edge, 400);
  await page.inPage(setScript('#stl-light', '07:15'));
  await page.inPage(setScript('#stl-dark', '19:45'));
  await page.inPage(setScript('#stl-default', 'night'));
  await settled(edge, 400);
  ok((await get('settings')).style_default === 'night', 'Stil für neue Geräte: auf dem Server gespeichert');
  await reload(page, '#stl-dark');
  const times = await page.inPage(`[document.querySelector('#stl-light').value, document.querySelector('#stl-dark').value,
    document.querySelector('#stl-default').value].join()`);
  ok(times === '07:15,19:45,night', `Zeiten und Stil nach dem Neuladen: ${times}`);
  await page.inPage(`document.querySelector('#view [data-theme="dark"]').click()`);
  await settled(edge, 400);
  await reload(page, '#view [data-theme="dark"]');
  const dark = await page.inPage(`document.documentElement.dataset.theme + ' ' + document.querySelector('#view [data-theme="dark"]').classList.contains('on')`);
  ok(dark === 'dark true', `dunkel bleibt nach dem Neuladen: ${dark}`);
}

/** The settings outside the forms. @param {any} page @param {any} edge @param {(p: string) => Promise<any>} get @returns {Promise<void>} */
export async function extraFields(page, edge, get) {
  await location(page, edge, get);
  await qrAddress(page, edge, get);
  await display(page, edge, get);
}
