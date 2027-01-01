// Live view in Edge (headless, 375 and 1280 px, light and dark), MQTT stub, no real printer. What a tester reported on 27.12.2026:
//  - the list "noch nicht zugeordnet" of the printer page stays open when the page renews itself (every 10 s); the tablet has no dead buttons,
//  - a P3C shows its seven print heads, an H2D no nozzle changer even if it reports numbers from 16 on,
//  - the live graphic shows the remainder the app knows, not the estimate of the AMS; the notice offers both values,
//  - the window for the remainder names the slot. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { edgeSession, requireEdge } from './edge-page.mjs';
import { mqttStub, spoolCreate, stubEnter } from './mqtt-stub.mjs';

requireEdge();
const SERIES = '01P00A000000927', CHIP = 'A1B2C3D4E5F60718293A4B5C6D7E8F90', HEADS = 7;
/** Heads on the shelf as a P3C reports them (id from 16 on, addr_id from 0 on). Serial numbers made up. */
const shelf = Array.from({ length: HEADS }, (_, i) => ({ id: 16 + i, addr_id: i, diameter: 0.4, type: 'HS01', sn: `ERFUNDEN${i}`, wear: 0, p_t: 3600, tm: 300 }));
/** AMS with one Bambu spool (chip) in slot 1; the printer estimates 92 %. */
const ams = { ams: [{ id: '0', humidity: '4', humidity_raw: '30', temp: '25', dry_time: '0', tray: [
  { id: '0', tray_type: 'PLA', tray_color: 'FF0000FF', tray_sub_brands: 'PLA Basic', tray_uuid: CHIP, remain: 92 }, { id: '1' }, { id: '2' }, { id: '3' }] }] };
/** Report of the printer. */
const message = () => ({ print: { gcode_state: 'IDLE', ams, device: { extruder: { state: 1, info: [{ id: 0, snow: 0xffff, temp: 25 }] },
  nozzle: { exist: shelf.reduce((m, h) => m + 2 ** h.id, 0), info: shelf } } } });
const stub = await mqttStub(SERIES, message);
const server = await startServer({ env: { BAMBU_PLAIN: String(stub.port), RFID_SYNC_MS: '500', AMS_OUT_MS: '2000' } });
const call = client(server.H);
/** A bit more than the interval at which the pages renew themselves (AMS_LIVE_POLL_MS). */
const RENEWAL_MS = 25000;
let spool, printerId;

/** Mark the element, wait until the page has replaced it. @param {any} page @param {string} selector @returns {Promise<boolean>} */
async function renewed(page, selector) {
  await page.inPage(`(document.querySelector(${JSON.stringify(selector)}).dataset.before = '1', true)`);
  const old = JSON.stringify(`${selector}[data-before]`);
  return waitUntil(() => page.inPage(`!!document.querySelector(${JSON.stringify(selector)}) && !document.querySelector(${old})`), RENEWAL_MS, 200);
}
/** The open list stays open over a renewal, a closed one stays closed. @param {any} page @param {string} what @returns {Promise<void>} */
async function listStays(page, what) {
  await page.inPage('(document.querySelector("details.pr-new summary").click(), true)');
  ok(await renewed(page, 'details.pr-new'), `${what}: Seite hat sich erneuert`);
  ok(await page.inPage('document.querySelector("details.pr-new").open'), `${what}: aufgeklappte Liste bleibt offen`);
  await page.inPage('(document.querySelector("details.pr-new summary").click(), true)');
  ok(await renewed(page, 'details.pr-new') && !(await page.inPage('document.querySelector("details.pr-new").open')), `${what}: zugeklappte Liste bleibt zu`);
}
/** Printer page of the P3C. @param {any} page @param {{ tag: string, width: number }} screen @param {string} shot @returns {Promise<void>} */
async function heads(page, { tag, width }, shot) {
  await page.open('#printer', 'document.querySelector("details.pr-new")');
  await page.inPage('(document.querySelector("#modal[open]") && formModal.close(), true)'); // "what is new" after the first start
  await page.inPage('(document.querySelector("[data-fold=printer-tools]:not([open]) > summary")?.click(), true)'); // the heads stand behind their folding bar
  const text = await page.inPage('document.querySelector(".pr-changer").innerText');
  ok(text.includes('Druckköpfe') && !text.includes('Düsenwechsler'), `${tag}: P3C: Überschrift „Druckköpfe“ (${text.split('\n')[0]})`);
  ok(await page.inPage('document.querySelectorAll(".pr-compartment").length') === HEADS, `${tag}: P3C: ${HEADS} Druckköpfe`);
  ok(await page.inPage('document.querySelectorAll("[data-hnew]").length') === HEADS, `${tag}: P3C: alle ${HEADS} lassen sich zuordnen`);
  await page.inPage('(document.querySelector("details.pr-new summary").click(), true)');
  await page.check(tag, 'Druckköpfe', width);
  await page.shot(`heads-${shot}`);
}
/** Narrowest text column of the notice in px: next to two buttons it once shrank to one letter per line on the phone. */
const NOTICE_MIN_PX = 200;
/** Text of the live card. @param {any} page @returns {Promise<string>} */
const card = (page) => page.inPage('document.querySelector("#ams-live-box").textContent.replace(/\\s+/g, " ")');
/** Remainder in the live view. @param {any} page @param {{ tag: string, width: number }} screen @param {string} shot @returns {Promise<void>} */
async function remainder(page, { tag, width }, shot) {
  await page.open('#ams', 'document.querySelector("#ams-live-box .lv-gfx svg")');
  for (const plain of [false, true]) {
    if (plain) await page.inPage('(state.settings.ui = { ...state.settings.ui, gfx: "classic" }, true)');
    if (plain) await page.inPage('(document.querySelector("#ams-live-box").innerHTML = lvLiveAmsHtml(window.__live, window.__units), true)');
    else await page.inPage("(async () => { window.__live = await api('GET', 'printer/live'); window.__units = await api('GET', 'ams'); return true; })()");
    const graphic = await page.inPage('document.querySelector("#ams-live-box .lv-gfx").textContent.replace(/\\s+/g, " ")');
    ok(graphic.includes('713 g') && graphic.includes('71 %') && !graphic.includes('920 g'), `${tag}: Grafik zeigt den Rest der App (${graphic.slice(0, 160)})`);
  }
  await page.open('#ams', 'document.querySelector("#ams-live-box [data-take-remain]")');
  ok((await card(page)).includes('App 713 g · AMS 92 % ≈ 920 g'), `${tag}: Hinweis nennt beide Werte`);
  const px = await page.inPage('document.querySelector("[data-keep-remain]").parentElement.querySelector(".grow").getBoundingClientRect().width');
  ok(px >= NOTICE_MIN_PX, `${tag}: Text des Hinweises ist lesbar breit (${Math.round(px)} px)`);
  await page.check(tag, 'Live-Ansicht mit Hinweis', width);
  await page.shot(`remain-${shot}`);
}
/** "App-Wert behalten" takes the notice away for good, a new deviation brings it back. @param {any} page @returns {Promise<void>} */
async function keepAppValue(page) {
  await page.inPage('(document.querySelector("[data-keep-remain]").click(), true)');
  ok(await page.waitFor('!document.querySelector("[data-keep-remain]")'), '„App-Wert behalten“: Hinweis weg');
  await page.open('#ams', 'document.querySelector("#ams-live-box .lv-gfx svg")');
  ok(!(await card(page)).includes('Rest laut AMS weicht ab'), '… auch nach dem Neuladen');
  ok((await call('GET', 'spools')).body.find((s) => s.id === spool.id).remaining_g === 713, '… und der Rest der App bleibt 713 g');
  await call('PUT', `spools/${spool.id}`, { remaining_g: 400 });
  await page.open('#ams', 'document.querySelector("#ams-live-box .lv-gfx svg")');
  ok((await card(page)).includes('App 400 g · AMS 92 % ≈ 920 g'), 'weicht der Rest danach noch weiter ab, fragt die App wieder');
  await page.inPage('(document.querySelector("[data-take-remain]").click(), true)');
  ok(await waitUntil(async () => (await call('GET', 'spools')).body.find((s) => s.id === spool.id).remaining_g === 920, 15000), '„AMS-Wert übernehmen“ setzt 920 g');
}
/** The window for the remainder names the slot. @param {any} page @returns {Promise<void>} */
async function slotInWindow(page) {
  await page.open('#ams', 'document.querySelector("#ams-live-box [data-lu]")');
  await page.inPage('(document.querySelector("#ams-live-box [data-lu]").dispatchEvent(new MouseEvent("click", { bubbles: true })), true)');
  await page.waitFor('document.querySelector("#modal[open] [data-m=rest]")');
  await page.inPage('(document.querySelector("#modal [data-m=rest]").click(), true)');
  ok(await page.waitFor('document.querySelector("#modal[open] [name=rest]")'), 'Fenster „Restgewicht“ offen');
  const text = await page.inPage('document.querySelector("#modal .info-box").innerText');
  ok(text.includes('Fach 1'), `Fenster „Restgewicht“ nennt das Fach (${text.replace(/\s+/g, ' ')})`);
  await page.shot('slot-in-window');
}

try {
  const unit = await stubEnter(call, SERIES, crypto.randomBytes(9).toString('hex'), waitUntil);
  await setFeatures(call, { hotend_detect: true, hotends: true, tablet: true });
  await call('PUT', 'settings', { usage_type: 'private' });
  printerId = (await call('GET', 'printers')).body.at(-1).id;
  await call('PUT', 'printer/config', { id: printerId, enabled: true, iface: 'bambu', ip: '127.0.0.1', serial: SERIES, model: 'P3C' });
  const second = (await call('POST', 'printers', { name: 'Zweiter' })).body.id;
  const twice = await call('PUT', 'printer/config', { id: second, iface: 'bambu', ip: '127.0.0.1', serial: SERIES, model: 'H2D' });
  const answer = `${twice.status} ${twice.body.error}`;
  ok(/^409 .*Attrappe/.test(answer), `zweiter Drucker mit derselben Seriennummer: abgelehnt (${answer})`);
  await call('PUT', `printers/${second}`, { active: false });
  spool = await spoolCreate(call, { manufacturer: 'Bambu Lab', status: 'opened', remaining_g: 713, rfid: CHIP });
  await call('POST', 'ams/load', { unit_id: unit, slot: 1, spool_id: spool.id });
} catch (e) { ok(false, e.stack); }
await edgeSession('edge-live-view-', server, call, async (page, edge) => {
  await eachScreen(edge, async (screen) => {
    const shot = screen.tag.replaceAll(' ', '-');
    await heads(page, screen, shot);
    await remainder(page, screen, shot);
  });
  await page.open('#printer', 'document.querySelector("details.pr-new")');
  await listStays(page, 'Drucker-Seite');
  await page.open('#tablet?t=printer', 'document.querySelector(".tab-ptile .pr-compartment")');
  ok(await page.inPage('!document.querySelector("[data-hnew]")'), 'Werkstatt-Tablet: Druckköpfe ohne Knöpfe, die dort nichts tun');
  await slotInWindow(page);
  await keepAppValue(page);
  await call('PUT', 'printer/config', { id: printerId, enabled: true, iface: 'bambu', ip: '127.0.0.1', serial: SERIES, model: 'H2D' });
  await page.open('#printer', 'document.querySelector("#ams-live-box .pr-tiles, #ams-live-box .card")');
  ok(await page.inPage('!document.querySelector(".pr-changer") && !document.body.innerText.includes("Düsenwechsler")'), 'H2D: kein Düsenwechsler, obwohl er Nummern ab 16 meldet');
});
await stub.stop();
process.exit(process.exitCode || 0);
