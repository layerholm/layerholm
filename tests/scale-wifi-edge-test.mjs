// WLAN of the scale in Edge (headless, 127.0.0.1 only), light and dark, 375 and 1280 px: the card on "build your own scale", the link from
// Settings › Scale, the two QR codes read from the screen with jsQR, printing, and that the password never leaves the browser.
// With SCALE_WIFI_SHOTS=<folder> the test writes a PNG per case. Without Edge: skip notice. Usage: node tests/scale-wifi-edge-test.mjs
import { waitUntil, ok, skip, startServer, client } from './helpers.mjs';
import { EDGE, edgeBegin, edgeCookie, edgeStop, eachScreen, overflowOn, ERROR_CATCHER, settled, edgeOpen, edgeShot } from './edge-cdp.mjs';

if (!EDGE) { skip('Edge nicht gefunden (EDGE_PATH setzen)'); process.exit(0); }
const SHOTS = process.env.SCALE_WIFI_SHOTS || '';
const SECRET = 'geheim;wort,"x":\\9';
const PAYLOAD = 'WIFI:T:WPA;S:Waage-Einrichtung;P:geheim\\;wort\\,\\"x\\"\\:\\\\9;;';
const server = await startServer();
const account = client(server.H);
await account('POST', 'auth/setup', { name: 'chef', password: 'Edge-Konto-Passwort-4' });
await account('PUT', 'settings', { usage_type: 'selling', liability_confirmed: true, ui: { features: { scale: true } } });
/** @type {any} */ let browser;
/** @type {any} */ let session;
/** every address and body the page sent @type {string[]} */
const sent = [];
/** Run in the page. @param {string} code @returns {Promise<any>} */
const inPage = (code) => session.evalInPage(code);
/** Wait for a condition in the page. @param {string} condition @returns {Promise<any>} */
const until = (condition) => waitUntil(() => inPage(`(() => { try { return !!(${condition}); } catch { return false; } })()`), 30000, 200);

/** Open a page of the app. @param {string} hash @param {string} condition @returns {Promise<boolean>} */
async function visit(hash, condition) {
  const there = await edgeOpen(session, `${server.H}/#${hash}`, condition);
  await settled(session);
  return there;
}
/** Read the codes as they are drawn in the page: SVG to canvas to jsQR. @returns {Promise<string[]>} */
function readCodes() {
  return inPage(`(async () => {
    if (!window.jsQR) await new Promise((done) => { const s = document.createElement('script'); s.src = 'vendor/jsQR.js'; s.onload = done; document.head.append(s); });
    const texts = [];
    for (const svg of document.querySelectorAll('#sw-out .sw-qr')) {
      const copy = svg.cloneNode(true); copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); copy.setAttribute('width', 400); copy.setAttribute('height', 400);
      const img = new Image();
      img.src = 'data:image/svg+xml,' + encodeURIComponent(copy.outerHTML);
      await img.decode();
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 400;
      const context = canvas.getContext('2d'); context.drawImage(img, 0, 0);
      texts.push(window.jsQR(context.getImageData(0, 0, 400, 400).data, 400, 400)?.data || '');
    }
    return texts;
  })()`);
}
/** Type into the password field. @param {string} value @returns {Promise<void>} */
async function typePassword(value) {
  await inPage(`(() => { const f = document.getElementById('sw-pass'); f.value = ${JSON.stringify(value)}; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
}
/** Click and wait for codes or a message. @returns {Promise<void>} */
async function make() {
  await inPage("document.getElementById('sw-make').click()");
  await until("document.querySelector('#sw-out .sw-qr') || document.getElementById('sw-error').textContent");
}
/** Link, card, message, codes, overflow. @param {string} tag @param {number} width @returns {Promise<void>} */
async function checkCard(tag, width) {
  ok(await visit('settings?g=scale', "document.querySelector('a[href=\"#scale-kit?g=wifi\"]')"), `${tag}: Link unter Einstellungen › Waage`);
  await inPage("document.querySelector('a[href=\"#scale-kit?g=wifi\"]').click()");
  ok(await until("document.querySelector('#sw-card[open] #sw-make')"), `${tag}: Karte ist offen`);
  await settled(session);
  await make();
  ok(/8 bis 63/.test(await inPage("document.getElementById('sw-error').textContent")), `${tag}: ohne Passwort eine Meldung, kein Code`);
  await typePassword(SECRET);
  await make();
  const codes = await readCodes();
  ok(codes[0] === PAYLOAD && codes[1] === 'http://192.168.4.1/', `${tag}: beide Codes lesbar (${JSON.stringify(codes)})`);
  ok((await overflowOn(session, width)) === '', `${tag}: kein Überlauf`);
  await edgeShot(session, SHOTS, `wifi-${width}-${tag.split(' ').pop()}`);
  await typePassword(`${SECRET}x`);
  ok(await inPage("document.querySelectorAll('#sw-out .sw-qr').length === 0"), `${tag}: geändertes Feld entfernt den alten Code`);
}
/** Only the codes are printed, and the copy is gone afterwards. @returns {Promise<void>} */
async function checkPrint() {
  await visit('scale-kit?g=wifi', "document.querySelector('#sw-card[open] #sw-make')");
  await typePassword(SECRET);
  await make();
  await inPage("window.print = () => { window.__printed = true; }; document.getElementById('sw-print').click()");
  await session.dispatch('Emulation.setEmulatedMedia', { media: 'print' });
  const printed = JSON.parse(await inPage(`JSON.stringify({ called: !!window.__printed,
    shown: [...document.body.children].filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.className),
    codes: document.querySelectorAll('body > .sw-paper .sw-qr').length })`));
  await edgeShot(session, SHOTS, 'wifi-print');
  await session.dispatch('Emulation.setEmulatedMedia', { media: '' });
  ok(printed.called && printed.codes === 2 && printed.shown.join() === 'sw-sheet sw-paper', `Druck: nur die zwei Codes (${JSON.stringify(printed)})`);
  await inPage("window.dispatchEvent(new Event('afterprint'))");
  ok(await inPage("!document.querySelector('.sw-paper') && !document.body.classList.contains('sw-printing')"), 'nach dem Drucken ist die Kopie weg');
}

try {
  ({ start: browser, edge: session } = await edgeBegin('edge-scalewifi-'));
  await edgeCookie(session, Object.values(account.jar)[0], server.H);
  await session.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
  await session.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { performance.setResourceTimingBufferSize(5000); const plain = window.fetch; window.__sent = [];
    window.fetch = (address, options) => { window.__sent.push(String(address) + ' ' + String(options?.body || '')); return plain(address, options); }; })()` });
  await eachScreen(session, async ({ tag, width }) => {
    await checkCard(tag, width);
    sent.push(await inPage("JSON.stringify([window.__sent, performance.getEntriesByType('resource').map((e) => e.name), { ...localStorage }, { ...sessionStorage }])"));
    ok((await inPage('(window.__errors || []).length')) === 0, `${tag}: keine Fehler in der Konsole`);
  });
  await checkPrint();
  const all = sent.join('\n');
  ok(all.includes('/gen/qr.js') && !/geheim/i.test(all), 'Passwort steht in keiner Anfrage und keinem Browserspeicher');
} finally {
  if (session) session.closeEdge();
  if (browser) await edgeStop(browser);
  await server.stop();
}
