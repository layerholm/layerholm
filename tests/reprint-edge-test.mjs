// „Fehlende Teile nachdrucken“ in Edge (headless, DevTools protocol, 127.0.0.1 only): the question after saving in the print form and in the window of
// a print, the card above the queue, the note on the entry, the way from „Wartet auf dich“; 375 and 1280 px, light and dark. All data made up.
// EDGE_SHOTS=<folder> writes PNGs. Run: node tests/reprint-edge-test.mjs
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession, ownerServer, APP_STARTED } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { testGcode } from './fake-moonraker.mjs';

requireEdge();
const { S, call } = await ownerServer();
const today = new Date().toISOString().slice(0, 10);
let page;

/** The queue entries of this name. @param {string} name @returns {Promise<any[]>} */
const entries = async (name) => (await call('GET', 'planned')).items.filter((i) => i.name === name);
/** Record a print by the API. @param {Record<string, any>} body @returns {Promise<number>} */
const record = async (body) => (await call('POST', 'prints', { date: today, items: [], ...body })).id;
const asks = "!!document.querySelector('#modal[open]')?.textContent.includes('Fehlende Teile nachdrucken?')";
/** Click the first element of a selector. @param {string} selector */
const press = (selector) => page.inPage(`document.querySelector('${selector}').click()`);
/** Type a value into a field. @param {string} selector @param {string} value */
const type = (selector, value) => page.inPage(`(() => { const f = document.querySelector('${selector}'); f.value = '${value}';
  f.dispatchEvent(new Event('input', { bubbles: true })); f.dispatchEvent(new Event('change', { bubbles: true })); })()`);

/** Print form: a misprint saved there brings the question; yes puts it into the queue. */
async function fromForm() {
  await call('POST', 'spools', { manufacturer: 'Acme', material: 'PLA', color: 'Rot', weight_g: 1000, color_hex: '#ff0000' });
  ok(await page.open('#printer?t=record', `${APP_STARTED} && !!document.querySelector('#pf-manual')`), 'Erfassen: Seite da');
  await page.inPage('window.confirm = () => true, true');
  await press('#pf-manual');
  ok(await page.waitFor("!!document.querySelector('#pf-save')"), 'Formular offen');
  await type('#pf-name', 'Halter');
  await press('[data-res="failed"]');
  await press('#pf-save');
  ok(await page.waitFor(asks), 'nach dem Speichern: Frage');
  await press('#modal button[type="submit"]');
  ok(await waitUntil(async () => (await entries('Halter')).length === 1, 8000), 'Ja: liegt in der Warteschlange');
}

/** Window of a print: rating it "partly" brings the question; the finished entry is opened again. */
async function fromWindow() {
  await call('POST', 'planned/upload?name=Clip.gcode', testGcode(0.4), 'a', 'application/octet-stream');
  const [clip] = await entries('Clip');
  await call('PUT', `planned/${clip.id}`, { done: true });
  const id = await record({ name: 'Clip', result: 'good' });
  ok(await page.open(`#prints?id=${id}`, `${APP_STARTED} && !!document.querySelector('#modal[open] [name="result"]')`), 'Fenster des Drucks offen');
  await type('#modal [name="result"]', 'partial');
  await type('#modal [name="parts_ok"]', '7');
  await type('#modal [name="parts_total"]', '10');
  await press('#modal button[type="submit"]');
  ok(await page.waitFor(asks), 'nach dem Bewerten: Frage');
  ok(await page.inPage("document.querySelector('#modal').textContent.includes('3 von 10 Teilen')"), 'nennt die fehlenden Teile');
  await press('#modal button[type="submit"]');
  ok(await waitUntil(async () => !(await entries('Clip'))[0].done, 8000) && (await entries('Clip')).length === 1, 'derselbe Eintrag ist wieder offen');
}

/** Card above the queue: decide there with "no"; the note stays on the entry. */
async function fromCard() {
  await record({ name: 'Nein', result: 'failed' });
  ok(await page.open('#printer?t=queue', `${APP_STARTED} && !!document.querySelector('[data-reprint]')`), 'Karte über der Warteschlange');
  ok(await page.waitFor("[...document.querySelectorAll('[data-reprint-note]')].some((e) => e.textContent.includes('3 von 10 Teilen fehlen'))"), 'Hinweis am Eintrag');
  await press('[data-reprint]');
  ok(await page.waitFor(asks), '„Entscheiden“ öffnet die Frage');
  await press('[data-reprint-no]');
  ok(await page.waitFor("!document.querySelector('[data-reprint]')") && !(await entries('Nein')).length, '„Nicht nachdrucken“: Karte weg, nichts angelegt');
}

/** From „Wartet auf dich“ straight to the question; then pictures. */
async function fromWaiting() {
  await record({ name: 'Kabelhalter mit einem sehr langen Namen für die schmale Ansicht', result: 'partial', parts_ok: 1, parts_total: 4 });
  const link = '.view a.waiting-link[href^="#printer?t=queue&reprint="]';
  ok(await page.open('#waiting', `${APP_STARTED} && !!document.querySelector('${link}')`), 'steht in „Wartet auf dich“');
  await press(link);
  ok(await page.waitFor(asks), 'Antippen öffnet die Frage');
}

/** Queue and question on one screen. @param {{ tag: string, width: number }} screen */
async function onScreen({ tag, width }) {
  const file = tag.replace(/ /g, '-');
  ok(await page.open('#printer?t=queue', `${APP_STARTED} && !!document.querySelector('[data-reprint]')`), `${tag}: Warteschlange mit Karte`);
  await page.check(tag, 'Warteschlange', width);
  await page.shot(`nachdruck-liste-${file}`);
  await press('[data-reprint]');
  ok(await page.waitFor(asks), `${tag}: Frage`);
  await page.check(tag, 'Frage', width);
  await page.shot(`nachdruck-frage-${file}`);
}

await edgeSession('edge-reprint-', S, call, async (helpers, edge) => {
  page = helpers;
  await setFeatures(call, { queue: true, reprint_missing: true, printing: true, waiting_list: true });
  await fromForm();
  await fromWindow();
  await fromCard();
  await fromWaiting();
  await eachScreen(edge, onScreen);
});
