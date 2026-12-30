// Three small things in the browser (f13n-8, f13n-11, f13n-12), in Edge at 375 and 1280 px, light and dark:
// compartments and calendar entries work with the keyboard; the stocktaking lists lent spools apart instead of calling them
// missing; a jump into a hidden part of the settings leads to the switch, and the humidity page leads to the access fields.
// With EDGE_SHOTS=<folder> a PNG per state. Without Edge: skipped.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H);
let inPage, open, shot, check, waitFor, edge;

/** Press a key on the focused element (real events). @param {'Enter'|' '} key @returns {Promise<void>} */
async function press(key) {
  const code = key === 'Enter' ? 13 : 32;
  for (const type of ['keyDown', 'keyUp']) await edge.dispatch('Input.dispatchKeyEvent', { type, key, windowsVirtualKeyCode: code, ...(type === 'keyDown'
    ? { text: key === 'Enter' ? '\r' : ' ' } : {}) });
}
/** Go to a page and wait until it is drawn. @param {string} hash @param {string} ready @returns {Promise<boolean>} */
async function go(hash, ready) {
  await inPage(`document.querySelectorAll('dialog[open]').forEach((d) => d.close()); location.hash = ${JSON.stringify(hash)}`);
  return waitFor(ready);
}
/** Live graphic with the first unit of the app, as if the printer reported it */
const LIVE_GRAPHIC = `(async () => { const { units } = await amsLoadPage('static'), u = units[0];
  const trays = [1, 2, 3, 4].map((slot) => ({ slot, id: slot - 1, type: 'PLA', name: 'PLA', color: '#e53935', empty: false, remain: 80 }));
  const live = { enabled: true, status: 'connected', configured: true, printer: { id: 1, name: 'Probe' }, print: null, hms: [], ext: [],
    ams: [{ id: 0, name: u.name, temp: 24, humidity: 18, appU: u, trays }] };
  document.getElementById('ams-live-box').innerHTML = lvLiveAmsHtml(live, units);
  amsWireLiveBox(units, () => {});
})()`;
const dialogOpen = "document.querySelectorAll('dialog[open]').length === 1";

/** Tab-reachable things react to Enter and space. @param {string} tag @param {number} width @returns {Promise<void>} */
async function keyboard(tag, width) {
  await go('#ams', "document.getElementById('ams-live-box')");
  await inPage(LIVE_GRAPHIC); // a connected printer would need a real device: the graphic is drawn and wired like the page does it
  ok(await waitFor("document.querySelector('#ams-live-box .lv-hit')"), `${tag}: Grafik der Einheit gezeichnet`);
  ok(await inPage("(() => { const r = document.querySelector('#ams-live-box .lv-hit[data-ls=\"1\"]'); r.focus(); return document.activeElement === r && r.tabIndex === 0; })()"),
    `${tag}: ein Fach der Grafik lässt sich ansteuern`);
  await press('Enter');
  ok(await waitFor(dialogOpen), `${tag}: Enter öffnet das Fenster zum Fach`);
  await inPage("typeof calendarUi === 'object' && (calendarUi.view = 'month'); true");
  await go('#calendar', "document.querySelector('.calendar-it')");
  if (width < 700) { // a narrow month shows a bar with the number: Enter opens the day, the orders are there
    await inPage("document.querySelector('.calendar-count').focus()");
    await press('Enter');
    ok(await waitFor("!!document.querySelector('.view button.item.pick[data-kp]')"), `${tag}: Enter auf dem Balken zeigt den Tag`);
  }
  await inPage("document.querySelector('[data-kp]').focus()");
  await shot(`key-calendar-${tag.replace(/ /g, '-')}`);
  await press(' ');
  ok(await waitFor(dialogOpen), `${tag}: Leertaste öffnet den Auftrag aus dem Kalender`);
  await check(tag, 'Auftrag aus dem Kalender', width);
}
/** Lent spools in the stocktaking. @param {string} tag @param {number} width @returns {Promise<void>} */
async function stocktaking(tag, width) {
  await inPage("localStorage.clear()");
  await go('#more', "routerLastRoute === 'more'");
  await go('#stocktaking', "document.querySelector('[data-loc=\"Regal\"]')");
  ok(await inPage("document.querySelector('[data-loc=\"Regal\"]').innerText.includes('1 Rolle')"), `${tag}: der Lagerort zählt die verliehene Rolle nicht`);
  await inPage("document.querySelector('[data-loc=\"Regal\"]').click()");
  await waitFor("document.getElementById('i-done')");
  const text = await inPage("view.innerText");
  ok(/Verliehen[\s\S]*verliehen an Kim/i.test(text) && text.includes('0 von 1 gefunden'), `${tag}: Verliehenes steht getrennt`);
  await shot(`lent-check-${tag.replace(/ /g, '-')}`);
  await check(tag, 'Inventur mit verliehener Rolle', width);
  await inPage("document.getElementById('i-done').click()");
  await waitFor("document.getElementById('r-ok')");
  const end = await inPage("view.innerText");
  ok(end.includes('1 nicht gefunden') && end.includes('verliehen an Kim') && await inPage("document.querySelectorAll('[data-miss]').length === 1"),
    `${tag}: nur die fehlende Rolle lässt sich ausbuchen`);
  await shot(`lent-end-${tag.replace(/ /g, '-')}`);
}
/** Jumps into the settings. @param {string} tag @param {number} width @returns {Promise<void>} */
async function jumps(tag, width) {
  await go('#humidity', "document.querySelector('#view a[href*=\"pw-access\"]')");
  await inPage("document.querySelector('#view a[href*=\"pw-access\"]').click()");
  ok(await waitFor("document.querySelector('#pw-access')?.open && document.querySelector('[name=ha_url]').getClientRects().length > 0"),
    `${tag}: Luftfeuchte führt zu den Zugängen für Home Assistant`);
  await shot(`jump-access-${tag.replace(/ /g, '-')}`);
  await go('#more', "routerLastRoute === 'more'");
  await go('#settings?g=pv', "document.querySelector('[data-feat=pv]')");
  ok(await waitFor("document.querySelector('[data-feat=pv]').closest('label').getClientRects().length > 0"
    + " && document.getElementById('toast').innerText.includes('ausgeschaltet. Hier schaltest du sie ein')"),
    `${tag}: Sprung in einen ausgeschalteten Bereich zeigt den Schalter und sagt warum`);
  await shot(`jump-switch-${tag.replace(/ /g, '-')}`);
  await check(tag, 'Schalter statt ausgeblendetem Bereich', width);
}

await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
await setFeatures(call, { humidity: true, lent: true, board: true, calendar: true, pv: false, power_meter: false, heat_warning: false, homeassistant: false });
const unit = (await call('POST', 'ams_units', { name: 'AMS 1', type: 'AMS 2 Pro' })).body;
await call('POST', 'locations', { name: 'Regal' });
/** New spool of the maker “Probe”. @param {string} color @param {Record<string, any>} extra @returns {Promise<any>} */
const add = async (color, extra) => (await call('POST', 'spools', { manufacturer: 'Probe', material: 'PLA', color, weight_g: 1000, ...extra })).body;
await call('POST', 'ams/load', { unit_id: unit.id, slot: 1, spool_id: (await add('Rot', {})).id });
await add('Blau', { location: 'Regal' });
await add('Gelb', { location: 'Regal', lent_to: 'Kim' });
await call('POST', 'projects', { name: 'Vase', due_date: new Date().toISOString().slice(0, 10) });
/** All checks on all screens. @param {any} page helpers of the page @param {any} connection @returns {Promise<void>} */
async function onAllScreens(page, connection) {
  ({ inPage, open, shot, check, waitFor } = page);
  edge = connection;
  await eachScreen(edge, async ({ tag, width }) => {
    ok(await open(`${S.H}/#stock`, "document.getElementById('view')?.innerText.length > 0"), `${tag}: Lager geladen`);
    await keyboard(tag, width);
    await stocktaking(tag, width);
    await jumps(tag, width);
  });
}
await edgeSession('edge-lent-', S, call, onAllScreens);
