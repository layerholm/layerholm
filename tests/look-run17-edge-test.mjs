// Test run 17 in the browser at phone width: a long text beside a check box stays beside it, a long word in a choice of the guest page
// does not widen the page, the name of a part to split off has room, and a row that opens something is pressed with the keyboard. Each was wrong before and is measured here.
// Run: node tests/look-run17-edge-test.mjs
import './offline.mjs';
import { ok, setFeatures } from './helpers.mjs';
import { startWithApp, setupConnected } from './gateway-helpers.mjs';
import { requireEdge, waitInPage } from './edge-page.mjs';
import { edgeBegin, edgeCookie, edgeStop, settled } from './edge-cdp.mjs';

const PHONE = 375, SMALL = 320;

/** Page script: a check row like the app's. The text flows beside the box: its widest line uses most of the room there (as columns of a
 * flexible row each piece got only a part of it) and no line runs under the box. */
const CHECK_ROW = `(() => { const l = document.createElement('label'); l.className = 'check';
  l.innerHTML = '<input type="checkbox"> Rolle ist noch eingeschweißt <b>und steht</b> im Regal, die Zeit fürs Trocknen zählt erst ab dem Auspacken';
  document.querySelector('#view').prepend(l);
  const input = l.querySelector('input'), box = input.getBoundingClientRect(), range = document.createRange();
  range.selectNodeContents(l); range.setStartAfter(input);
  const pieces = [...range.getClientRects()].filter((r) => r.width > 20);
  const room = l.getBoundingClientRect().right - box.right;
  return { used: Math.round(100 * Math.max(...pieces.map((r) => r.width)) / room), under: pieces.filter((r) => r.left < box.right).length }; })()`;

/** Page script of the guest page: how far a choice with one long word reaches beyond the screen. */
const LONG_CHOICE = `(() => { const f = document.createElement('fieldset');
  f.innerHTML = '<label class="inline"><input type="checkbox"><span>' + 'Donaudampfschifffahrtsgesellschaftskapitänsmützenhalterung'.repeat(2) + '</span></label>';
  document.body.prepend(f);
  return Math.round(f.querySelector('span').getBoundingClientRect().right - screen.width); })()`;

/** Screen of this width. @param {any} edge @param {number} width @returns {Promise<any>} */
const phone = (edge, width) => edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: true });

/** Open a page of the app. @param {any} edge @param {string} url @returns {Promise<void>} */
async function open(edge, url) {
  await edge.dispatch('Page.navigate', { url: 'about:blank' });
  await edge.dispatch('Page.navigate', { url });
  await waitInPage(edge, "document.readyState === 'complete' && document.body.innerText.trim().length > 0");
  await settled(edge);
}

/** A real key press. @param {any} edge @param {string} key @returns {Promise<void>} */
async function pressKey(edge, key) {
  const code = key === 'Enter' ? 13 : 32;
  for (const type of ['keyDown', 'keyUp']) await edge.dispatch('Input.dispatchKeyEvent', { type, key, code: key === ' ' ? 'Space' : key, windowsVirtualKeyCode: code });
  await settled(edge);
}

/** A cost row takes the focus and opens its window with Enter and with the space bar. @param {any} edge @param {string} base */
async function keyboard(edge, base) {
  for (const key of ['Enter', ' ']) {
    await open(edge, `${base}/#costs`);
    const focused = await edge.evalInPage("(() => { const row = document.querySelector('[data-entrykey]'); row?.focus(); return document.activeElement === row; })()");
    ok(focused, 'a cost row takes the focus');
    await pressKey(edge, key);
    ok(await edge.evalInPage("!!document.querySelector('dialog[open]')"), `the cost row opens its window with ${key === ' ' ? 'the space bar' : key}`);
  }
}

/** „Set aufteilen“ on a phone: the name of a new part has a line of its own, beside quantity and bin only a few letters showed. */
async function splitRows(edge, base) {
  await open(edge, `${base}/#small-parts`);
  for (const selector of ['[data-ptedit]', '#pt-split']) {
    await waitInPage(edge, `!!document.querySelector('${selector}')`);
    await edge.evalInPage(`document.querySelector('${selector}').click()`);
    await settled(edge);
  }
  const width = await edge.evalInPage("Math.round(document.querySelector('[data-spn]').getBoundingClientRect().width)");
  ok(width > 220, `the name of a part to split off is readable on a phone (${width} px)`);
}

requireEdge();
const h = await startWithApp('lh-look17-');
let edge, start;
try {
  await setupConnected(h, setFeatures);
  const made = await h.call('POST', 'expenses', { description: 'Trockenmittel', category: 'Zubehör', price: 5, date: '2026-12-01' });
  ok(made.status < 300, `a cost entry is there (${made.status})`);
  ok((await h.call('POST', 'parts', { name: 'Einschmelzmutter Sortiment', unit: 'Stk', stock: 40 })).status < 300, 'a set of small parts is there');
  ({ edge, start } = await edgeBegin('edge-look17-'));
  await edgeCookie(edge, h.call.jar.a, h.app.H);
  await phone(edge, PHONE);
  await open(edge, `${h.app.H}/#costs`);
  const row = await edge.evalInPage(CHECK_ROW);
  ok(row.used > 60 && row.under === 0, `the text of a check box flows beside the box (widest line uses ${row.used} %, ${row.under} pieces under the box)`);
  await keyboard(edge, h.app.H);
  await splitRows(edge, h.app.H);
  await phone(edge, SMALL);
  await open(edge, `${h.gateway.G}/guest`);
  const wider = await edge.evalInPage(LONG_CHOICE);
  ok(wider <= 0, `a long word in a choice stays on the screen of the guest page (${wider} px beyond)`);
} catch (err) {
  ok(false, `error: ${err.stack || err.message}`);
} finally {
  if (edge) edge.closeEdge();
  if (start) await edgeStop(start);
  await h.stopServers();
}
