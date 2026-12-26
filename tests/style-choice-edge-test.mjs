// Choice of the style by click, in Edge (headless, DevTools protocol, 127.0.0.1 only) at 375 and 1280 px, light and dark: every tile sets data-style,
// changes what is drawn, is saved on the device and survives a reload. A choice saved by the previous version (old word) is taken over, an old word
// sent by a page that is still open is saved as the new one. With EDGE_SHOTS=<folder> one PNG per style and screen is written.
// Without Edge: reported as skipped. Usage: node tests/style-choice-edge-test.mjs
import crypto from 'node:crypto';
import { waitUntil, ok, startServer, client, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const STYLES = ['standard', 'layerholm', 'glass', 'win', 'workshop', 'compact', 'contrast', 'paper', 'night', 'material', 'mac'];
const S = await startServer();
const call = client(S.H);
let inPage, open, shot, check, settled;
/** What the page looks like, as one text: colors, font and corners of body, bar and a card. */
const LOOK = `['body', 'header', '.card', '.btn'].map((s) => { const e = document.querySelector(s); if (!e) return '';
  const c = getComputedStyle(e); return [c.backgroundColor, c.backgroundImage.slice(0, 60), c.color, c.fontFamily, c.fontSize, c.borderRadius, c.padding].join(); }).join('|')`;
/** data-style of the page, empty for the default. */
const ACTIVE = "document.documentElement.dataset.style || 'standard'";

/** Open the appearance settings. @param {string} tag @returns {Promise<void>} */
async function appearance(tag) {
  ok(await open(`${S.H}/#settings?g=display`, "document.querySelectorAll('#set-display .stl-tile').length === 11"), `${tag}: Darstellung: 11 Kacheln`);
}

/** Click every tile and check the effect. @param {string} tag @param {number} width @returns {Promise<void>} */
async function clickStyles(tag, width) {
  await appearance(tag);
  const looks = new Map();
  for (const style of STYLES) {
    await inPage(`document.querySelector('#set-display .stl-tile[data-style="${style}"]').click()`);
    await settled();
    ok(await inPage(ACTIVE) === style, `${tag}: Klick „${style}“: data-style gesetzt`);
    ok(await inPage("JSON.parse(localStorage.getItem('uiPref')).style") === style, `${tag}: Klick „${style}“: am Gerät gespeichert`);
    ok(await inPage(`document.querySelector('#set-display .stl-tile.on[data-style]').dataset.style`) === style, `${tag}: „${style}“: Kachel ist markiert`);
    looks.set(style, await inPage(LOOK));
    await check(tag, `Darstellung ${style}`, width);
    await shot(`stil-${style}-${tag.replace(/ /g, '-')}`);
  }
  for (const style of STYLES.slice(1)) ok(looks.get(style) !== looks.get('standard'), `${tag}: „${style}“ sieht anders aus als Klassisch`);
}

/** The choice survives a reload; a choice of the previous version is taken over. @param {string} tag @returns {Promise<void>} */
async function savedChoice(tag) {
  await inPage("document.querySelector('#set-display .stl-tile[data-style=\"paper\"]').click()");
  await appearance(tag);
  ok(await inPage(ACTIVE) === 'paper', `${tag}: nach dem Neuladen noch Papier`);
  await inPage("localStorage.setItem('uiPref', JSON.stringify({ style: 'werkstatt', theme: 'auto' }))");
  await appearance(tag);
  ok(await inPage(ACTIVE) === 'workshop', `${tag}: gespeichertes „werkstatt“ gilt als Werkstatt`);
  ok(await inPage("document.querySelector('#set-display .stl-tile.on[data-style]').dataset.style") === 'workshop', `${tag}: die Kachel ist markiert`);
  await inPage("localStorage.setItem('uiPref', JSON.stringify({ style: 'layerholm', lhGlas: true }))");
  await appearance(tag);
  ok(await inPage("document.documentElement.dataset.lhGlass") === '1', `${tag}: gespeicherter Schalter „durchscheinend“ gilt weiter`);
  ok(await inPage("document.querySelector('#stl-lhglas').checked"), `${tag}: Haken ist gesetzt`);
  await inPage("document.querySelector('#stl-lhglas').click()");
  ok(!await inPage("document.documentElement.dataset.lhGlass"), `${tag}: Haken weg wirkt sofort`);
}

/** The style for new devices: choice in the list reaches the server and a device without own choice. @param {string} tag @returns {Promise<void>} */
async function defaultStyle(tag) {
  await appearance(tag);
  await inPage("const s = document.querySelector('#stl-default'); s.value = 'night'; s.dispatchEvent(new Event('change'))");
  await waitUntil(async () => (await call('GET', 'settings')).body.style_default === 'night');
  ok((await call('GET', 'settings')).body.style_default === 'night', `${tag}: Stil für neue Geräte gespeichert`);
  await inPage("localStorage.clear()");
  await appearance(tag);
  await settled();
  ok(await inPage(ACTIVE) === 'night', `${tag}: Gerät ohne eigene Wahl zeigt Nacht`);
  await call('PUT', 'settings', { style_default: 'standard' });
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { printing: true, shopping: true, wishes: true, queue: true });
  await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20, status: 'new' });
  await edgeSession('edge-style-', S, call, async (page, edge) => {
    ({ inPage, open, shot, check, settled } = page);
    await eachScreen(edge, async ({ tag, width }) => {
      await inPage('1');
      await clickStyles(tag, width);
      await savedChoice(tag);
      await defaultStyle(tag);
    });
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
}
