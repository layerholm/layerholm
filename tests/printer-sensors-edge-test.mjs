// Sensors from Home Assistant on a printer in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark: pick them in the settings
// with real clicks (search, label, order, save), see them on the printer page, the workshop tablet and the dashboard, a dash when Home
// Assistant stops answering, HTML in names stays text. Home Assistant is a stand-in. Without Edge: SKIPPED.
import { ok, setFeatures, waitUntil, lineRead } from './helpers.mjs';
import { requireEdge, edgeSession, ownerServer } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { clickOn } from './edge-click.mjs';
import { startFakeHaStates, haState, FAKE_HA_TOKEN } from './fake-ha-states.mjs';

requireEdge();
const ha = await startFakeHaStates([
  haState('sensor.room', '22.5', { unit_of_measurement: '°C', friendly_name: 'Raum <img src=x onerror="window.__xss=1">' }, 300e3),
  haState('binary_sensor.door', 'on', { device_class: 'door', friendly_name: 'Tür Werkstatt mit einem sehr langen Namen ohne Ende' }),
  haState('sensor.dead', 'unavailable', { friendly_name: 'Kaputt' }),
]);
const { S, call } = await ownerServer();
let page;
const LABEL = '<i>Tür</i>';

/** Value into the field, with the event a person causes. @param {string} selector @param {string} value */
const type = (selector, value) => page.inPage(`(() => { const el = document.querySelector(${JSON.stringify(selector)});
  el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
/** Stored sensors of the printer. @param {number} pid @returns {any} */
const stored = (pid) => JSON.parse(lineRead(S.data, 'SELECT ha_sensors FROM printers WHERE id = ?', pid).ha_sensors || '[]');

/** Open the dialog on the printer card with a click. @param {string} tag @param {any} edge @param {number} pid */
async function openPicker(tag, edge, pid) {
  ok(await page.open('#settings?g=printer', `!!document.querySelector('[data-psense-pick="${pid}"]')`), `${tag}: button on the printer card`);
  // two printers (the first one comes with the installation): the cards are folded, open this one (the page remembers it)
  if (!await page.inPage(`document.querySelector('[data-prnfold="${pid}"]').open`)) await clickOn(edge, `[data-prnfold="${pid}"] > summary`);
  await clickOn(edge, `[data-psense-pick="${pid}"]`);
  ok(await page.waitFor("!!document.querySelector('[data-psense-add]')"), `${tag}: list from Home Assistant`);
}
/** Search, add two, label and reorder, save. @param {string} tag @param {number} width @param {any} edge @param {number} pid */
async function pick(tag, width, edge, pid) {
  await openPicker(tag, edge, pid);
  await type('#psense-search', 'raum');
  ok(await page.inPage("document.querySelectorAll('[data-psense-add]').length === 1"), `${tag}: search narrows the list`);
  await clickOn(edge, '[data-psense-add="sensor.room"]');
  await type('#psense-search', '');
  await clickOn(edge, '[data-psense-add="binary_sensor.door"]');
  await type('[data-psense-label="1"]', LABEL);
  await clickOn(edge, '[data-psense-move="1"][data-by="-1"]');
  ok(await page.inPage(`document.querySelector('[data-psense-label="0"]').value === ${JSON.stringify(LABEL)}`), `${tag}: moved up with its label`);
  await clickOn(edge, '[data-psense-add="sensor.dead"]');
  await clickOn(edge, '[data-psense-drop="2"]');
  await page.check(tag, 'dialog to pick sensors', width);
  await page.shot(`sensors-dialog-${tag.replace(/ /g, '-')}`);
  await clickOn(edge, '#modal form button[type=submit]');
  ok(await waitUntil(async () => stored(pid).length === 2), `${tag}: saved`);
  ok(JSON.stringify(stored(pid)) === JSON.stringify([{ entity: 'binary_sensor.door', label: LABEL }, { entity: 'sensor.room', label: '' }]),
    `${tag}: in the chosen order (${JSON.stringify(stored(pid))})`);
}
/** The values on the three pages. @param {string} tag @param {number} width @param {number} pid */
async function shown(tag, width, pid) {
  const box = `document.querySelector('[data-psense="${pid}"]')`;
  for (const [route, what] of [[`#printer?t=live&p=${pid}`, 'printer page'], ['#tablet', 'workshop tablet'], ['#glance', 'dashboard']]) {
    ok(await page.open(route, `${box}?.innerText.includes('22,5 °C')`), `${tag}: ${what} shows the value`);
    const text = await page.inPage(`${box}.innerText`);
    // the age grows while the test runs: five minutes old at the start
    ok(text.includes(`${LABEL}: Offen`) && text.includes('Raum <img') && /22,5 °C · seit ([5-9]|1\d) Min\./.test(text),
      `${tag}: ${what}: words, time, HTML as text (${text.replace(/\n/g, ' | ')})`);
    ok(await page.inPage("!window.__xss && !document.querySelector('.psense img, .psense i')"), `${tag}: ${what}: no element from a name`);
    await page.check(tag, what, width);
    await page.shot(`sensors-${what.replace(/ /g, '-')}-${tag.replace(/ /g, '-')}`);
  }
}
/** Home Assistant stops answering: the next poll puts dashes. @param {string} tag @param {number} width @param {number} pid */
async function broken(tag, width, pid) {
  ha.mode = 500;
  await page.open('#stock', '!location.hash.includes("printer")');
  ok(await page.open(`#printer?t=live&p=${pid}`, "document.querySelector('.psense')?.innerText.includes('antwortet mit 500')"), `${tag}: dash with the reason`);
  ok(await page.inPage("!document.querySelector('.psense').innerText.includes('22,5')"), `${tag}: no old value`);
  await page.check(tag, 'printer page without Home Assistant', width);
  await page.shot(`sensors-broken-${tag.replace(/ /g, '-')}`);
  ha.mode = 'ok';
}
/** The connection can be entered with only this function on. @param {any} edge */
async function access(edge) {
  await setFeatures(call, { power_meter: false });
  ok(await page.open('#settings?g=power&f=pw-access', "!!document.querySelector('#pw-access [name=ha_url]')"), 'access fields without power metering');
  ok(await page.inPage("!document.querySelector('[data-grp=power]').hidden"), 'the group is shown');
  await setFeatures(call, { power_meter: true });
}
try {
  await setFeatures(call, { printer_sensors: true, overview: true, tablet: true });
  await call('PUT', 'settings', { ha_url: ha.url, ha_token: FAKE_HA_TOKEN });
  const pid = (await call('POST', 'printers', { name: 'Voron A' })).id;
  await edgeSession('edge-sensors-', S, call, async (p, edge) => {
    page = p;
    await eachScreen(edge, async ({ tag, width }) => {
      await pick(tag, width, edge, pid);
      // the answer is kept for 20 seconds: the earlier dash of the last screen size must be gone first
      await waitUntil(async () => (await call('GET', 'printer/sensors')).printers[pid]?.[0].text === 'Offen', 40000, 500);
      await shown(tag, width, pid);
      await broken(tag, width, pid);
      await call('POST', 'printer/sensors', { id: pid, sensors: [] });
    });
    await access(edge);
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
} finally { ha.stop(); }
