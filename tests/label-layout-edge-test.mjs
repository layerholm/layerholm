// Label page in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark: layout selection, sheet URL carries the layout,
// "Als Bild speichern" draws a 300 dpi PNG of the right size and names the file by kind, number and layout.
// The print sheet and the print window for spool labels have a print button and a way back. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen, edgeOpen } from './edge-cdp.mjs';
import { waitUntil } from './helpers.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H, { strictMode: true });
let page, spoolId, browser;
/** The sheet: fits the screen, the hint fits mouse or finger, "Drucken" prints, "Zurück" leads back. @param {string} tag @param {number} width @returns {Promise<void>} */
async function checkSheet(tag, width) {
  await browser.dispatch('Emulation.setTouchEmulationEnabled', { enabled: width < 700 });
  const url = `${S.H}/api/labels/sheet.html?kind=spool&format=a4-70x37&ids=${spoolId}`;
  ok(await edgeOpen(browser, url, "document.querySelector('[data-print]') && document.readyState === 'complete'"), `${tag}: sheet with print button`);
  await page.shot(`etikett-bogen-${tag.replace(/ /g, '-')}`);
  const seen = await page.inPage(`(() => { let printed = 0; window.print = () => { printed++; }; document.querySelector('[data-print]').click();
    return { printed, wide: document.documentElement.scrollWidth, text: document.querySelector('.hint').innerText }; })()`);
  ok(seen.printed === 1 && seen.wide <= width, `${tag}: button prints, no overflow (${seen.printed}, ${seen.wide} px)`);
  ok(width < 700 ? /Teilen/.test(seen.text) && !/Strg/.test(seen.text) : /Strg\+P/.test(seen.text), `${tag}: hint fits the device (${seen.text.replace(/\n/g, ' ')})`);
  await page.inPage("document.querySelector('[data-back]').click()");
  ok(await waitUntil(() => page.inPage("location.hash === '#labels' && !!document.querySelector('#label-layout')"), 30000, 200), `${tag}: back leads to the label page`);
}
/** The paper is chosen on the print page: labels drawn for it, remembered, and the spool card opens with it. @param {string} tag @param {number} width @returns {Promise<void>} */
async function checkPaper(tag, width) {
  await edgeOpen(browser, `${S.H}/api/labels/sheet.html?kind=spool&format=62x29&ids=${spoolId}`, "!!document.querySelector('[data-format]')");
  await page.inPage("(() => { const s = document.querySelector('[data-format]'); s.value = '50x30'; s.dispatchEvent(new Event('change', { bubbles: true })); })()");
  const drawn = "document.querySelector('.one svg')?.getAttribute('viewBox') === '0 0 50 30' && document.querySelector('[data-format]').value === '50x30'";
  ok(await waitUntil(() => page.inPage(drawn), 30000, 200), `${tag}: labels drawn for the other paper`);
  ok(await page.inPage(`document.documentElement.scrollWidth <= ${width} && document.querySelector('[data-format]').getBoundingClientRect().height >= 44`), `${tag}: choice fits`);
  await page.shot(`label-paper-${tag.replace(/ /g, '-')}`);
  await page.open('#labels', "!!document.querySelector('#label-layout')");
  const seen = await page.inPage(`(() => { const real = window.open; let url = ''; window.open = (u) => { url = u; return {}; };
    cardPrintLabelsDialog([${spoolId}]); window.open = real; return url; })()`);
  ok(seen.includes('format=50x30'), `${tag}: the spool card prints on the same paper (${seen})`);
}
/** A print window (spool labels, a receipt): the buttons print and close it. @param {string} tag @param {string} opening code that opens it @returns {Promise<void>} */
async function checkPrintWindow(tag, opening) {
  const expression = `(async () => {
    const open = window.open; let w; window.open = (...a) => { w = open(...a); w.print = () => { w.printed = (w.printed || 0) + 1; }; return w; };
    ${opening};
    window.open = open;
    await new Promise((r) => setTimeout(r, 1500)); // the window prints by itself after a delay: the click is counted after it
    const before = w.printed || 0;
    w.document.querySelector('[data-print]').click();
    const printed = (w.printed || 0) - before;
    w.document.querySelector('[data-back]').click();
    return { printed, closed: w.closed };
  })()`;
  // a popup needs a user gesture, as from a tap
  const answer = await browser.dispatch('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  const seen = answer.exceptionDetails ? { error: answer.exceptionDetails.exception?.description } : answer.result.value;
  ok(seen.printed === 1 && seen.closed, `${tag}: ${opening.split('(')[0]}: button prints, back closes (${JSON.stringify(seen)})`);
}
/** Pick the first spool, choose a layout and check the saved image. @param {{ tag: string, width: number }} screen @returns {Promise<void>} */
async function checkScreen({ tag, width }) {
  const file = tag.replace(/ /g, '-');
  ok(await page.open('#etiketten', "!!document.querySelector('#label-layout')"), `${tag}: Aufbau-Auswahl steht`);
  ok(await page.inPage("document.querySelectorAll('#label-layout option').length === 3"), `${tag}: drei Aufbauten`);
  await page.inPage("(() => { const s = document.querySelector('#label-layout'); s.value = 'qr-large'; s.dispatchEvent(new Event('change')); })()");
  ok(await page.inPage("localStorage.getItem('labelLayout') !== null && labelsLayout.key === 'qr-large'"), `${tag}: Wahl gemerkt`);
  await page.inPage("document.querySelector('[data-labelid]').click()");
  await page.check(tag, 'Etikettenseite mit Aufbau', width);
  await page.shot(`etikett-aufbau-${file}`);
  const result = await page.inPage(`(async () => {
    const names = []; const sizes = [];
    limgDownload = (blob, name) => { names.push(name); sizes.push(blob.type + ':' + blob.size); };
    await limgSave({ kind: 'rolle', format: '62x29', layout: 'qr-large', ids: ['${spoolId}'] });
    const png = await limgSvgToPng(await (await fetch('/api/labels/item.svg?kind=rolle&id=${spoolId}&format=62x29&layout=text-only')).text());
    const img = await createImageBitmap(png);
    return { names, sizes, w: img.width, h: img.height };
  })()`);
  ok(result.names.length === 1 && result.names[0] === `etikett-rolle-${spoolId}-qr-large.png`, `${tag}: Dateiname (${result.names})`);
  ok(/^image\/png:\d{3,}$/.test(result.sizes[0]), `${tag}: PNG mit Inhalt (${result.sizes[0]})`);
  ok(result.w === 732 && result.h === 343, `${tag}: 62 × 29 mm bei 300 dpi = 732 × 343 Punkte (gerundet) (${result.w} × ${result.h})`);
  await checkPrintWindow(tag, `cardPrintLabelsDialog([${spoolId}])`);
  await checkPrintWindow(tag, "invoicePrintReceipt({ type: 'quote', title: 'Angebot', date: '2026-12-24', valid_until: '2027-01-07', from: {}, to: {}, lines: [], total: 0 })");
  await checkSheet(tag, width);
  await checkPaper(tag, width);
}
try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  spoolId = (await call('POST', 'spools', { manufacturer: 'Prusa', material: 'PLA', color: 'Rot', color_hex: '#ff0000', weight_total: 1000, weight_remaining: 1000 })).id;
  await edgeSession('edge-label-', S, call, async (p, edge) => {
    page = p;
    browser = edge;
    await eachScreen(edge, checkScreen);
    await page.open('#etiketten', "!!document.querySelector('#label-layout')");
    const none = "(async () => { let msg = ''; toast = (m) => { msg = m; }; await limgSave({ kind: 'rolle', format: '62x29', layout: 'standard', ids: [] }); return msg; })()";
    ok(await page.inPage(none) === 'Wähle etwas aus', 'ohne Auswahl: Hinweis statt Datei');
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
}
