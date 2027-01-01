// A foreign spool without chip in a slot (Edge headless, 375 and 1280 px, light and dark): without a fitting spool "Rolle anlegen" is the
// highlighted button, opens the spool window prefilled from the printer and puts the saved spool into the slot; with fitting spools no button
// is highlighted; a name that begins with the material is not doubled. MQTT stub, no real printer. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { edgeSession, requireEdge } from './edge-page.mjs';
import { mqttStub, stubEnter } from './mqtt-stub.mjs';

requireEdge();
const SERIES = '01P00A000000913';
/** Color of the foreign spool in slot 3; a new color is a new question. */
const state = { color: '00CC00FF' };
/** Report of an AMS with one foreign spool. */
const message = () => ({ print: { gcode_state: 'IDLE', ams: { ams: [{ id: '0', humidity: '4', humidity_raw: '30', temp: '25', dry_time: '0', tray: [
  { id: '0' }, { id: '1' }, { id: '2', tray_type: 'PLA', tray_color: state.color, tray_sub_brands: 'PLA Basic', remain: 60 }, { id: '3' }] }] } } });
const stub = await mqttStub(SERIES, message);
const server = await startServer({ env: { BAMBU_PLAIN: String(stub.port), RFID_SYNC_MS: '500', AMS_OUT_MS: '2000' } });
const call = client(server.H);

/** Click the first element matching the expression. @param {any} page @param {string} expression @returns {Promise<boolean>} */
const click = (page, expression) => page.inPage(`(() => { const e = ${expression}; if (!e) return false; e.click(); return true; })()`);
/** Button of the window by its text. @param {string} text @returns {string} */
const button = (text) => `[...document.querySelectorAll('#modal[open] button')].find((b) => b.textContent.trim() === '${text}')`;
/** Open the AMS page and wait for the question. @param {any} page @param {string} tag @returns {Promise<void>} */
async function question(page, tag) {
  ok(await waitUntil(async () => (await call('GET', 'printer/ams-open')).body.some((o) => o.kind === 'new'), 30000), `${tag}: Rückfrage liegt vor`);
  await page.open('#ams', '[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Liste")');
  await click(page, '[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Alles klar")'); // "what is new" after the first start
  ok(await page.waitFor('document.querySelector("#modal[open] h2")?.textContent.includes("erkannt")'), `${tag}: Fenster „Rolle erkannt“`);
}
/** Is the button highlighted? @param {any} page @param {string} text @returns {Promise<boolean>} */
const highlighted = (page, text) => page.inPage(`!!${button(text)}?.classList.contains('primary')`);

/** No fitting spool: create one from the window. @param {any} page @param {{ tag: string, width: number }} screen @param {string} shot @returns {Promise<void>} */
async function createFromSlot(page, { tag, width }, shot) {
  await question(page, tag);
  const text = await page.inPage('document.querySelector("#modal").innerText');
  ok(text.includes('PLA Basic') && !text.includes('PLA PLA'), `${tag}: Name ohne doppeltes Material`);
  ok(await highlighted(page, 'Rolle anlegen') && !(await highlighted(page, 'Nicht übernehmen')), `${tag}: „Rolle anlegen“ hervorgehoben, „Nicht übernehmen“ nicht`);
  await page.check(tag, 'Fremdrolle ohne passende Rolle', width);
  await page.shot(`ams-none-${shot}`);
  await click(page, button('Rolle anlegen'));
  ok(await page.waitFor('document.querySelector("#modal[open] [name=material]")?.value === "PLA Basic"'), `${tag}: Rollen-Fenster mit Material vom Drucker`);
  const preset = await page.inPage('JSON.stringify(["color", "color_hex", "remaining_g", "status"].map((n) => document.querySelector(`#modal [name=${n}]`)?.value))');
  ok(/"Grün"|"Blau"|"Gelb"|"Rot"|"Türkis"|"Lila"/.test(preset) && preset.includes('"600"') && preset.includes('opened'), `${tag}: Farbe, Rest und Status vorbelegt ${preset}`);
  await page.shot(`ams-form-${shot}`);
  await page.inPage('(() => { const i = document.querySelector("#modal [name=manufacturer]"); i.value = "Testhaus"; i.dispatchEvent(new Event("input", { bubbles: true })); })()');
  await click(page, 'document.querySelector("#modal button[type=submit]")');
  ok(await waitUntil(async () => (await call('GET', 'spools')).body.some((s) => s.manufacturer === 'Testhaus' && s.ams_slot === 3), 15000),
    `${tag}: gespeicherte Rolle liegt im Fach 3`);
}
/** Empty the store again and let the printer report another color. @returns {Promise<void>} */
async function nextSpool(color) {
  for (const s of (await call('GET', 'spools')).body) await call('DELETE', `spools/${s.id}`);
  state.color = color;
}
/** With a fitting spool nothing is highlighted; "Andere Rolle anlegen" and "Nicht übernehmen" work. @param {any} page @returns {Promise<void>} */
async function withCandidates(page) {
  await nextSpool('FF8800FF');
  await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: 'Orange', color_hex: '#ff8800', weight_g: 1000, status: 'opened' });
  await question(page, 'mit Vorschlag');
  ok(await page.inPage('!document.querySelector("#modal[open] button.primary")'), 'mit Vorschlag: kein Knopf hervorgehoben');
  await page.shot('ams-candidates');
  await click(page, button('Andere Rolle anlegen'));
  ok(await page.waitFor('document.querySelector("#modal[open] [name=material]")?.value === "PLA Basic"'), '„Andere Rolle anlegen“ öffnet das Rollen-Fenster');
  await page.inPage('formModal.close()');
  await question(page, 'nach Abbruch');
  await click(page, button('Nicht übernehmen'));
  ok(await waitUntil(async () => !(await call('GET', 'printer/ams-open')).body.some((o) => o.kind === 'new'), 15000), '„Nicht übernehmen“: keine Rückfrage mehr');
  ok((await call('GET', 'spools')).body.length === 1, '… und keine Rolle angelegt');
}
/** Without a fitting spool "Nicht übernehmen" is a normal button that works, "Später" changes nothing. @param {any} page @returns {Promise<void>} */
async function refuseWithoutCandidates(page) {
  await nextSpool('0000FFFF');
  await question(page, 'later');
  await click(page, button('Später'));
  ok((await call('GET', 'printer/ams-open')).body.some((o) => o.kind === 'new'), '„Später“: Rückfrage bleibt');
  await question(page, 'refuse');
  await click(page, button('Nicht übernehmen'));
  ok(await waitUntil(async () => !(await call('GET', 'printer/ams-open')).body.some((o) => o.kind === 'new'), 15000), '„Nicht übernehmen“ ohne Vorschlag wirkt');
  ok(!(await call('GET', 'spools')).body.length, '… ohne eine Rolle anzulegen');
}

/** The question waits while the guided tour runs and comes on the page the tour started from. @param {any} page @returns {Promise<void>} */
async function waitsForTour(page) {
  const bubble = "document.querySelector('.tour-bubble')", asks = 'document.querySelector("#modal[open] h2")?.textContent.includes("erkannt")';
  await nextSpool('880088FF');
  ok(await waitUntil(async () => (await call('GET', 'printer/ams-open')).body.some((o) => o.kind === 'new'), 30000), 'tour: the question is waiting');
  await page.open('#help', "!!document.querySelector('#tour-start')");
  await click(page, "document.querySelector('#tour-start')");
  ok(await page.waitFor(`${bubble}?.dataset.arrived === '1'`), 'tour: it runs');
  await click(page, `${bubble}.querySelector('[data-tour="next"]')`);
  ok(await page.waitFor(`${bubble}?.dataset.arrived === '2' && !!document.querySelector('#view .ams-live')`), 'tour: it shows the printer');
  await page.settled();
  ok(!(await page.inPage(asks)), 'tour: no question while it runs');
  await click(page, `${bubble}.querySelector('[data-tour="end"]')`);
  ok(await page.waitFor(asks), 'tour: the question comes afterwards');
  ok(await page.inPage("location.hash === '#help'"), 'tour: on the page it started from');
}

try {
  await stubEnter(call, SERIES, crypto.randomBytes(9).toString('hex'), waitUntil);
  await setFeatures(call, { ams_import: true });
  await call('PUT', 'settings', { usage_type: 'private' });
} catch (e) { ok(false, e.stack); }
const COLORS = ['00CC00FF', '00AAFFFF', 'FFEE00FF', 'DD0000FF'];
let run = 0;
await edgeSession('edge-ams-new-', server, call, async (page, edge) => {
  await eachScreen(edge, async (screen) => {
    await nextSpool(COLORS[run++]);
    await createFromSlot(page, screen, screen.tag.replaceAll(' ', '-'));
  });
  await withCandidates(page);
  await refuseWithoutCandidates(page);
  await waitsForTour(page);
});
stub.close?.();
process.exit(process.exitCode || 0);
