// Settings › print costs › "Strompreis nach Zeit" in Edge at 375 and 1280 px with real clicks: choose the mode, add a time window,
// save (the server has it), test a sensor without access, and the electricity page names the price that counts.
import { ok, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession, ownerServer } from './edge-page.mjs';
import { clickOn } from './edge-click.mjs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startFakeTasmota } from './fake-tasmota.mjs';

requireEdge();
const { S, call } = await ownerServer();
await setFeatures(call, { power: true });
// a stand-in socket on the printer and two hours of history, so the electricity page has something to price
const plug = await startFakeTasmota();
await call('PUT', 'power/config', { strips: plug.address, map: { [`${plug.address}#0`]: 'printer' } });
const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
db.prepare('INSERT INTO power_log (hour, key, role, wh, printing_wh) VALUES (?, ?, ?, ?, ?)')
  .run(new Date().toISOString().slice(0, 13), 'x', 'printer', 500, 500);
db.close();
const FORM = '#tariff-form';

/** Value into a field of the form, with the events a person causes. @param {any} page @param {string} selector @param {string} value */
const type = (page, selector, value) => page.inPage(`(() => { const el = document.querySelector(${JSON.stringify(selector)});
  el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
/** Stored settings. @returns {Promise<any>} */
const stored = () => call('GET', 'settings');

/** Choose "by time", add a window with a click, fill it and save. @param {any} page @param {any} edge @param {number} width */
async function checkWindows(page, edge, width) {
  const tag = `${width} px`;
  ok(await page.open('#settings?g=costs&f=tariff-form', `document.querySelector('${FORM}')`), `${tag}: Formular da`);
  ok(await page.inPage(`[...document.querySelectorAll('[data-tariff-part]')].every((e) => e.hidden)`), `${tag}: ab Werk ein Preis, nichts aufgeklappt`);
  await type(page, `${FORM} [name=power_price_mode]`, 'time');
  await clickOn(edge, '#tariff-add');
  ok(await page.waitFor(`document.querySelector('[data-tariff-row]')`), `${tag}: Klick legt ein Zeitfenster an`);
  await type(page, '[data-tariff-from]', '22:00');
  await type(page, '[data-tariff-to]', '06:00');
  await type(page, '[data-tariff-price]', '0,20');
  await clickOn(edge, `${FORM} button[type=submit]`);
  ok(await page.waitFor(`/Jetzt gilt/.test(document.querySelector('#tariff-state').innerText)`), `${tag}: Stand nach dem Speichern`);
  const st = await stored();
  ok(st.power_price_mode === 'time' && st.power_windows?.[0]?.price === 0.2, `${tag}: gespeichert (${JSON.stringify(st.power_windows)})`);
  await page.settled();
  await page.check(tag, 'Strompreis nach Uhrzeit', width);
  for (const value of ['light', 'dark']) {
    await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
    await page.shot(`tariff-time-${width}-${value}`);
  }
}

/** Sensor test without access, removing a window, the electricity page. @param {any} page @param {any} edge @param {number} width */
async function checkSensorAndPage(page, edge, width) {
  const tag = `${width} px`;
  await type(page, `${FORM} [name=power_price_mode]`, 'ha');
  await type(page, `${FORM} [name=ha_price_entity]`, 'sensor.electricity_price');
  await clickOn(edge, '#tariff-test');
  ok(await page.waitFor(`/eintragen/.test(document.querySelector('#tariff-state').innerText)`), `${tag}: Test ohne Zugang sagt, was fehlt`);
  await page.check(tag, 'Sensor aus Home Assistant', width);
  await page.shot(`tariff-ha-${width}`);
  await type(page, `${FORM} [name=power_price_mode]`, 'time');
  await clickOn(edge, '[data-tariff-remove]');
  ok(await page.inPage(`!document.querySelector('[data-tariff-row]')`), `${tag}: Zeitfenster entfernt`);
  ok(await page.open('#power', `/dann galt/.test(document.querySelector('#view').innerText)`), `${tag}: Stromseite nennt den Preis je Stunde`);
  ok(await page.inPage(`/Grundpreis/.test(document.querySelector('#view').innerText)`), `${tag}: Zählerstand mit dem Grundpreis`);
  await page.settled();
  await page.check(tag, 'Stromseite mit Zeitpreis', width);
  await page.shot(`tariff-power-${width}`);
}

await edgeSession('edge-tariff-', S, call, async (page, edge) => {
  for (const [width, height] of [[375, 812], [1280, 900]]) {
    await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
    await call('PUT', 'settings', { power_price: 0.4, power_price_mode: 'single', power_windows: [] });
    await checkWindows(page, edge, width);
    await checkSensorAndPage(page, edge, width);
  }
});
plug.srv.close();
