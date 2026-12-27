// Sockets without power measurement from start to finish in Edge (headless, 127.0.0.1 only), at 375 and 1280 px, light and dark:
// choose a switch from Home Assistant (search field), add it, assign it, see "misst nicht" instead of watts, switch it,
// emergency stop. Home Assistant is a stand-in. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { haFake } from './power-unmeasured-plugs.mjs';

requireEdge();
/** State of a Home Assistant power sensor showing w watts. */
const power = (w) => ({ state: String(w), attributes: { unit_of_measurement: 'W', friendly_name: 'Trockner Steckdose Leistung' } });
const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`switch.device_${i}`, { state: 'off', attributes: { friendly_name: `Gerät Nummer ${i}` } }]));
const ha = await haFake({ ...many, 'switch.printer_plug_workshop_with_a_very_long_name': { state: 'on', attributes: { friendly_name: 'Drucker Steckdose Werkstatt' } },
  'light.hall': { state: 'off', attributes: { friendly_name: 'Flurlicht' } }, 'sensor.dryer_plug_power': power(12), 'switch.dryer_plug': { state: 'off' } });
const PRINTER_SWITCH = 'switch.printer_plug_workshop_with_a_very_long_name';
const S = await startServer();
const call = client(S.H, { strictMode: true });
const form = "document.querySelector('#pw-form')";
let page;

/** Open the dialog, search, tick the switch and take it over. @param {string} tag @returns {Promise<void>} */
async function pickSwitch(tag) {
  await page.inPage("document.querySelector('#pw-ha-pick').click()");
  ok(await page.waitFor("document.querySelector('#ha-plain-search')"), `${tag}: Auswahl mit Abschnitt „Nur schalten“`);
  const text = await page.inPage("document.querySelector('#modal').textContent.replace(/\\s+/g, ' ')");
  ok(/Nur schalten, ohne Messung \(32\)/.test(text), `${tag}: 30 Geräte, Drucker und Licht, ohne den Schalter am Leistungssensor`);
  await page.inPage("document.querySelector('#ha-plain').open = true");
  await page.inPage("(() => { const i = document.querySelector('#ha-plain-search'); i.value = 'werkstatt'; i.dispatchEvent(new Event('input')); })()");
  const shown = await page.inPage("[...document.querySelectorAll('.ha-plain-row')].filter((r) => !r.hidden).length");
  ok(shown === 1, `${tag}: Suche lässt einen Eintrag übrig (${shown})`);
  await page.inPage("document.querySelector('#ha-plain-search').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }))");
  ok(await page.inPage("document.querySelector('#modal').open"), `${tag}: Enter im Suchfeld schließt nichts`);
  await page.check(tag, 'Auswahl aus Home Assistant', Number(tag.split(' ')[0]));
  await page.shot(`ha-pick-${tag.replace(/ /g, '-')}`);
  await page.inPage(`(() => { document.querySelector('.ha-plain-row:not([hidden]) input').click(); document.querySelector('#modal form button[type=submit]').click(); })()`);
  ok(await page.waitFor(`${form}.strips.value.includes('ha:${PRINTER_SWITCH}')`), `${tag}: Schalter steht in der Liste`);
}

/** One screen: dialog, outlet list, power page, printer tile. @param {{ tag: string, width: number }} screen @returns {Promise<void>} */
async function checkScreen({ tag, width }) {
  await call('PUT', 'power/config', { strips: '', map: {} });
  ok(await page.open('#settings?g=power', "!!document.querySelector('#pw-ha-pick')"), `${tag}: Einstellungen Strom`);
  await pickSwitch(tag);
  await page.inPage(`${form}.requestSubmit()`);
  ok(await page.waitFor("document.querySelector('#pw-outlets select')"), `${tag}: Dose erscheint zum Zuordnen`);
  await page.inPage(`(() => { const s = document.querySelector('#pw-outlets select'); s.value = 'printer:1'; s.dispatchEvent(new Event('change')); ${form}.requestSubmit(); })()`);
  ok(await waitUntil(async () => (await call('GET', 'power/config')).map[`ha:${PRINTER_SWITCH}#0`] === 'printer:1', 8000, 200), `${tag}: als Drucker zugeordnet`);
  ok(await page.open('#settings?g=power&f=pw-outlets', "/misst nicht/.test(document.querySelector('#pw-outlets')?.innerText || '')"), `${tag}: Liste zeigt „misst nicht“`);
  const list = await page.inPage("document.querySelector('#pw-outlets').innerText");
  ok(!/\b0 W\b/.test(list), `${tag}: keine 0 W`);
  await page.inPage("document.querySelector('#pw-outlets').scrollIntoView()");
  await page.check(tag, 'Steckdosenliste', width);
  await page.shot(`outlets-${tag.replace(/ /g, '-')}`);
  const tile = await page.inPage("api('GET', 'printer/live').then((l) => printerTilesHtml({ l, nozzles: [], activeZ: null }))");
  ok(/misst nicht/.test(tile) && !/0 W/.test(tile), `${tag}: Kachel am Drucker zeigt „misst nicht“`);
  ok(await page.open('#power', "/misst nicht/.test(document.querySelector('#view').innerText)"), `${tag}: Seite Strom`);
  const view = await page.inPage("document.querySelector('#view').innerText");
  ok(/messen keinen Strom/.test(view) && !/0(,00)? kWh/.test(view), `${tag}: Seite Strom erklärt es und zeigt keine 0 kWh`);
  await page.check(tag, 'Seite Strom', width);
  await page.shot(`power-${tag.replace(/ /g, '-')}`);
}

try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await call('PUT', 'settings', { ha_url: ha.url, ha_token: 'secret' });
  await setFeatures(call, { emergency_stop: true, power_button: true, power_meter: true });
  await edgeSession('edge-unmeasured-', S, call, async (p, edge) => {
    page = p;
    await eachScreen(edge, checkScreen);
    await call('POST', 'printer/power', { on: true, id: 1 });
    ok(ha.states[PRINTER_SWITCH].state === 'on', 'Einschalten über die App schaltet den HA-Schalter');
    const stop = await call('POST', 'safety/emergency-stop');
    ok(stop.off === 1 && !stop.failed.length && ha.states[PRINTER_SWITCH].state === 'off', 'Notfall-Knopf schaltet die Dose ohne Messung aus');
    const dryer = 'ha:sensor.dryer_plug_power|switch.dryer_plug';
     await call('PUT', 'power/config', { strips: `ha:${PRINTER_SWITCH}\n${dryer}`, map: { [`ha:${PRINTER_SWITCH}#0`]: 'printer:1', [`${dryer}#0`]: 'dryer' } });
    // ?days=31: the page's own request is remembered for a minute
    const mixed = await page.inPage("api('GET', 'power/stats?days=31').then((s) => powerPageHtml(s))");
    ok(/Seit Anschluss/.test(mixed) && /nicht messen, fehlen/.test(mixed) && /misst nicht/.test(mixed), 'gemischt: Summe nur aus der Dose mit Messung, mit Hinweis');
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
}
ha.close();
