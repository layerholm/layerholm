// Settings › Power while a socket does not answer, in Edge at 375 and 1280 px with real clicks: saving keeps its device, the row
// says so and can be changed, the question "which printer" can be answered, and the emergency stop switches it once it is back.
// Tasmota sockets and the second printer are stand-ins, no real devices.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { clickOn } from './edge-click.mjs';
import { startFakeTasmota } from './fake-tasmota.mjs';
import { startFakeMoonraker, addFakePrinter } from './fake-moonraker.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H, { strictMode: true });
const moon = await startFakeMoonraker('second');
const plugs = [];
let page, edge, two;
/** Stored assignment. @returns {Promise<Record<string, string>>} */
const stored = async () => (await call('GET', 'power/config')).map;
const SAVE = '#pw-form button[type=submit]';
/** Note in the page when a PUT has been answered */
const WATCH_SAVE = `(() => { window.__saved = false; const real = window.__api || (window.__api = window.api);
  window.api = async (m, ...r) => { const out = await real(m, ...r); if (m === 'PUT' && r[0] === 'power/config') window.__saved = true; return out; }; })()`;
/** Field of a socket. @param {{ address: string }} plug @returns {string} */
const field = (plug) => `#pw-outlets select[data-pwkey="${plug.address}#0"]`;
/** Is the field on screen (its group opened)? @param {{ address: string }} plug @returns {string} */
const shown = (plug) => `document.querySelector(${JSON.stringify(field(plug))})?.getClientRects().length`;

/** Click "Speichern" and wait until the server has answered. @returns {Promise<void>} */
async function save() {
  await page.inPage(WATCH_SAVE);
  await clickOn(edge, SAVE);
  ok(await page.waitFor('window.__saved'), 'Speichern meldet Erfolg');
}
/** Choose in a selection. @param {string} selector @param {string} value @returns {Promise<any>} */
const choose = (selector, value) => page.inPage(`(() => { const s = document.querySelector(${JSON.stringify(selector)}); s.value = ${JSON.stringify(value)};
  s.dispatchEvent(new Event('change')); })()`);
/** Open the power settings with a fresh socket pair, the second one silent. @param {Record<number, string>} outletRoles */
async function openWith(outletRoles) {
  const a = await startFakeTasmota(), b = await startFakeTasmota();
  plugs.push(a, b);
  b.plug.dead = true;
  await call('PUT', 'power/config', { strips: `${a.address}\n${b.address}`, map: { [`${a.address}#0`]: outletRoles[0], [`${b.address}#0`]: outletRoles[1] } });
  ok(await page.open('#settings?g=power&f=pw-outlets', shown(a)), 'Einstellungen Strom offen');
  return { a, b };
}

/** Saving with a silent outlet keeps it; after its return the emergency stop reaches it. @param {string} tag @param {number} width */
async function checkKeeps(tag, width) {
  const { a, b } = await openWith({ 0: 'printer:1', 1: `printer:${two}` });
  await page.settled();
  const row = await page.inPage(`document.querySelector(${JSON.stringify(field(b))})?.closest('.item').innerText`);
  ok(/antwortet gerade nicht/.test(row || ''), `${tag}: stumme Dose steht mit Auswahl da (${row})`);
  await page.check(tag, 'Steckdosen mit stummer Dose', width);
  for (const value of ['light', 'dark']) {
    await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
    await page.shot(`silent-${width}-${value}`);
  }
  await save();
  ok((await stored())[`${b.address}#0`] === `printer:${two}`, `${tag}: Speichern ohne Änderung behält die stumme Dose`);
  await checkStop(tag, a, b);
}

/** The emergency stop after the outlet is back, and while it is silent again. @param {string} tag @param {any} a @param {any} b outlets */
async function checkStop(tag, a, b) {
  b.plug.dead = false;
  b.plug.on = true; a.plug.on = true;
  ok(await page.open('#printer?t=live', "!!document.querySelector('#b-emergency-stop:not([disabled])')"), `${tag}: Drucker-Seite`);
  await page.inPage("window.confirm = () => true; window.__alerts = []; window.alert = (t) => window.__alerts.push(t)");
  await clickOn(edge, '#b-emergency-stop');
  ok(await waitUntil(async () => !a.plug.on && !b.plug.on, 15000), `${tag}: Notaus schaltet nach der Rückkehr beide Dosen`);
  b.plug.dead = true;
  b.plug.on = true;
  await clickOn(edge, '#b-emergency-stop');
  ok(await page.waitFor("window.__alerts.some((t) => /Zwei \\(Steckdose hat nicht geschaltet\\)/.test(t))"), `${tag}: Notaus nennt den Drucker, der an ist`);
}

/** What a choice by hand does, and what stays without one. @param {string} tag */
async function checkChoices(tag) {
  const again = await openWith({ 0: 'printer:1', 1: `printer:${two}` });
  await choose(field(again.b), '');
  await save();
  ok(!(await stored())[`${again.b.address}#0`], `${tag}: „–“ gewählt löscht auch eine stumme Dose`);

  const ask = await openWith({ 0: 'other', 1: 'printer' });
  ok((await stored())[`${ask.b.address}#0`] === 'printer:ask', `${tag}: offene Frage`);
  await choose(field(ask.b), `printer:${two}`);
  await save();
  ok((await stored())[`${ask.b.address}#0`] === `printer:${two}`, `${tag}: Frage bei stummer Dose beantwortet`);

  const dry = await openWith({ 0: 'printer:1', 1: 'dryer' });
  await setFeatures(call, { dryer: false });
  ok(await page.open('#settings?g=power&f=pw-outlets', shown(dry.b)), `${tag}: neu geladen`);
  await save();
  ok((await stored())[`${dry.b.address}#0`] === 'dryer', `${tag}: ausgeschaltete Funktion Trockner behält die Zuordnung`);
  await setFeatures(call, { dryer: true });
}

/** One width. @param {number} width @returns {Promise<void>} */
async function checkWidth(width) {
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
  await checkKeeps(`${width} px`, width);
  await checkChoices(`${width} px`);
}

try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { emergency_stop: true, power_meter: true, dryer: true });
  two = (await addFakePrinter(call, 'Zwei', moon)).id;
  await edgeSession('edge-silent-', S, call, async (p, e) => {
    page = p;
    edge = e;
    for (const width of [375, 1280]) await checkWidth(width);
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
}
for (const x of plugs) x.srv.close();
moon.srv.close();
