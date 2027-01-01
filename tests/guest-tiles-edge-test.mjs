// Guest wish, step 2 and 3, in headless Edge with a real gateway: colours and materials are tiles in two columns, a long name wraps inside
// its tile, every tile is at least 44 px high and ticking still works. With EDGE_SHOTS=<folder> a PNG per step and screen.
import { ok } from './helpers.mjs';
import { waitInPage, shotOf, checkPage } from './edge-page.mjs';
import { guestEdgeStart, PASSWORD } from './guest-edge-setup.mjs';
import { edgeStop, edgeOpen, eachScreen, ERROR_CATCHER } from './edge-cdp.mjs';

const { s, command, token, begun, edge, inPage, button, press } = await guestEdgeStart('guesttiles', { multicolor: true });
await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
const NAMES = ['Schwarz', 'Signalweiß', 'Verkehrsorangefarbenmatt Sonderton Nr. 7', 'Rot', 'Transparent Grün', 'Silberglitzer', 'Holzoptik Eiche', 'Blau'];
const HEX = ['111111', 'f4f4f4', 'e8630c', 'c1121f', '15803d', 'c0c0c0', '8a5a2b', '1d4ed8'];
await command('offer_set', { materials: ['PLA', 'PLA Matte', 'PETG Carbonfaserverstärkt', 'ASA', 'TPU'],
  colors: NAMES.map((name, i) => ({ name, hex: `#${HEX[i]}` })) });

/** Tiles of the open step: how many columns, lowest height, any name outside its tile. */
const TILES = `(() => { const tiles = [...document.querySelectorAll('fieldset.tiles label.inline')];
  const box = tiles.map((t) => t.getBoundingClientRect());
  return { n: tiles.length, columns: new Set(box.filter((b) => b.width < box[0].width * 1.5).map((b) => Math.round(b.left))).size,
    low: Math.min(...box.map((b) => b.height)), out: tiles.filter((t) => t.scrollWidth > t.clientWidth + 1).map((t) => t.textContent),
    named: tiles.every((t) => t.querySelector('span:not(.swatch)').getBoundingClientRect().width > 20) }; })()`;

/** One step at one screen. @param {{ tag: string, width: number }} at @param {string} name @param {number} count */
async function look(at, name, count) {
  const t = await inPage(TILES);
  ok(t.n === count && t.columns === 2, `${at.tag}: ${name}: ${t.n} tiles in ${t.columns} columns`);
  ok(t.low >= 44 && !t.out.length && t.named, `${at.tag}: ${name}: at least 44 px (${t.low}), names inside and readable ${t.out}`);
  await checkPage(edge, at.tag, name, at.width);
  await shotOf(edge, `tiles-${name}-${at.tag.replace(/ /g, '')}`);
}

/** New wish up to step 3. @param {{ tag: string, width: number }} at */
async function wish(at) {
  ok(await edgeOpen(edge, `${s.G}/guest`, `!!${button('Neuer Wunsch')}`), `${at.tag}: start page`);
  await inPage('(sessionStorage.clear(), localStorage.clear(), true)');
  await press('Neuer Wunsch');
  ok(await waitInPage(edge, "!!document.querySelector('#guest-title')"), 'step 1');
  await inPage(`(() => { const t = document.querySelector('#guest-title'); t.value = 'Vase'; t.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await press('Weiter');
  ok(await waitInPage(edge, "!!document.querySelector('#guest-quantity')"), 'step 2');
  await inPage(`(document.querySelectorAll('fieldset.tiles input')[2].closest('label').click(), true)`);
  await look(at, 'colours', NAMES.length);
  await press('Weiter');
  ok(await waitInPage(edge, "!!document.querySelector('input[name=guest-material]')"), 'step 3: the ticked colour was taken');
  await inPage(`(document.querySelector('input[name=guest-material]').closest('label').click(), true)`);
  await look(at, 'materials', 6);
}

try {
  ok(await edgeOpen(edge, `${s.G}/e/${token}`, "!!document.querySelector('#pw2')"), 'invitation page');
  await inPage(`(() => { for (const id of ['pw', 'pw2']) { const f = document.getElementById(id); f.value = ${JSON.stringify(PASSWORD)};
    f.dispatchEvent(new Event('input', { bubbles: true })); } [...document.querySelectorAll('button')].find((b) => b.textContent === 'Konto anlegen').click(); return true; })()`);
  ok(await waitInPage(edge, `!!${button('Neuer Wunsch')}`), 'signed in');
  await eachScreen(edge, wish);
} catch (e) {
  ok(false, `guest tiles: ${e.message}`);
} finally {
  await edgeStop(begun.start);
  await s.stop();
}
