// Camera button on the printer page in Edge (headless, DevTools protocol, 127.0.0.1 only), light and dark, 375 and 1280 px.
// The printer is an MQTT dummy (no real printer, no camera); the answer of GET printer/snapshot is replaced in the page and held back until the test
// lets it through. Checked: one request per tap (also with a double tap), waiting text, image inside the drawn printer with time, large in a
// window, the lock counts down and survives the redraw of
// the live box, image and lock end after a minute (the test moves the clock of the page), an error is shown and locks for 30 s, the button works again
// afterwards, no sideways overflow, "Nur ansehen" has the button too.
// Without Edge: skipped. Run: node tests/printer-camera-edge-test.mjs
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { ok, skip, startServer, client, waitUntil } from './helpers.mjs';
import { mqttStub as startStub } from './mqtt-stub.mjs';
import { EDGE, edgeBegin, edgeCookie, edgeStop, eachScreen, overflowOn } from './edge-cdp.mjs';

if (!EDGE) { skip('Edge fehlt, Test übersprungen (EDGE_PFAD setzen)'); process.exit(0); }
const SERIAL = '01P00A000000997', ACCESS = 'c0ffee13', PASS = randomBytes(9).toString('hex');
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const stub = await startStub(SERIAL, () => ({ print: { gcode_state: 'RUNNING', mc_percent: 42, mc_remaining_time: 95, subtask_name: 'Testteil' } }), 400);
const SRV = await startServer({ env: { BAMBU_PLAIN: String(stub.port) } });
const api = client(SRV.H);
/** @type {any} */
let edge;
/** @type {any} */
let start;
/** Wait for an expression in the page. @param {string} ready @returns {Promise<boolean>} */
const until = (ready) => waitUntil(() => edge.evalInPage(`(() => { try { return !!(${ready}); } catch { return false; } })()`), 20000, 100);
/** What the area shows now. @returns {Promise<{ calls: number, n: number, label: string, off: boolean, image: number, text: string }>} */
const area = () => edge.evalInPage(`(() => { const box = document.querySelector('.pr-cam'), b = box && box.querySelector('[data-prcam]'),
    i = document.querySelector('.lv-gfx > svg .pr-cam-pic image + image');
  return { calls: window.__shots, n: document.querySelectorAll('[data-prcam]').length, label: b ? b.textContent.trim() : '', off: !!b && b.disabled,
    image: i ? i.getBoundingClientRect().width : 0, text: box ? box.innerText : '' }; })()`);
/** Picture of the page. @param {string} file @returns {Promise<void>} */
const shotTo = async (file) => fs.writeFileSync(file, Buffer.from((await edge.dispatch('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
/** Tap twice in the same moment. @returns {Promise<void>} */
const tapTwice = () => edge.evalInPage("(() => { const b = document.querySelector('[data-prcam]'); b.click(); b.click(); document.querySelector('[data-prcam]').click(); })()");
/** Page replacement: snapshot answers wait for __answer(kind), and the clock of the page can be moved with __skip. */
const REPLACED = `(() => { const f = window.fetch.bind(window), now = performance.now.bind(performance); window.__shots = 0; window.__skip = 0; let open = null;
  performance.now = () => now() + window.__skip;
  window.__answer = (kind) => { const go = open; open = null; const bytes = Uint8Array.from(atob('${PIXEL}'), (c) => c.charCodeAt(0));
    go(kind === 'image' ? new Response(new Blob([bytes], { type: 'image/png' }), { status: 200 })
      : new Response(JSON.stringify({ error: 'Kamera pausiert <b>nach</b> Fehlern' }), { status: 502, headers: { 'content-type': 'application/json' } })); };
  window.fetch = (...a) => { const u = String(a[0] && a[0].url || a[0]); if (!/printer\\/snapshot/.test(u)) return f(...a);
    window.__shots += 1; return new Promise((done) => { open = done; }); }; })()`;

/** The image lies inside the drawing, and a tap on it opens it large. @param {string} tag @returns {Promise<void>} */
async function largeWindow(tag) {
  const inside = await edge.evalInPage(`(() => { const p = document.querySelector('.pr-cam-pic').getBoundingClientRect(),
      s = document.querySelector('.lv-gfx > svg').getBoundingClientRect();
    return p.left > s.left && p.right < s.right && p.top > s.top && p.bottom < s.bottom; })()`);
  if (process.env.PRCAM_SHOTS) await shotTo(`${process.env.PRCAM_SHOTS}/${tag.replace(/ /g, '-')}.png`);
  await edge.evalInPage("document.querySelector('.pr-cam-pic').dispatchEvent(new MouseEvent('click', { bubbles: true }))");
  const opened = await until("document.querySelector('#modal[open] .pr-cam-large')?.complete");
  await edge.evalInPage("document.querySelector('#modal').close()");
  ok(inside && opened, `${tag}: Bild liegt im gezeichneten Drucker, ein Tipp zeigt es groß (${inside}, ${opened})`);
}
/** Tap, wait, image, count down, end. @param {string} tag @param {number} width @returns {Promise<void>} */
async function imageComesAndGoes(tag, width) {
  let a = await area();
  ok(a.n === 1 && a.label === 'Kamerabild' && !a.off && a.image === 0 && a.calls === 0,
    `${tag}: Knopf ist da, von selbst wird kein Bild geholt (${JSON.stringify(a)})`);
  await tapTwice();
  a = await area();
  ok(a.calls === 1 && a.off && /Hole Bild/.test(a.label) && /bis zu einer Minute/.test(a.text),
    `${tag}: drei schnelle Tipps holen ein Bild, der Knopf ist gesperrt (${a.calls})`);
  await edge.evalInPage("window.__answer('image')");
  await until("document.querySelector('.pr-cam-pic image')");
  a = await area();
  ok(a.image > 100 && /Kamerabild von \d/.test(a.text) && a.off && /Neues Bild in \d+ s/.test(a.label),
    `${tag}: Bild mit Uhrzeit, Knopf zählt (${Math.round(a.image)} px, ${a.label})`);
  ok((await overflowOn(edge, width)) === '', `${tag}: mit Bild kein seitlicher Überlauf`);
  await largeWindow(tag);
  await edge.evalInPage("(() => { document.querySelector('.pr-cam').dataset.old = '1'; window.__skip = 30000; })()");
  ok(await until("document.querySelector('.pr-cam') && !document.querySelector('.pr-cam').dataset.old"), `${tag}: die Seite hat sich neu gezeichnet`);
  await until("/in (2\\d|1\\d) s/.test(document.querySelector('[data-prcam]').textContent)");
  a = await area();
  ok(a.image > 100 && a.off && Number(/\d+/.exec(a.label)?.[0]) <= 30, `${tag}: nach dem Neuzeichnen stehen Bild und Sperre noch (${a.label})`);
  await edge.evalInPage('window.__skip = 61000');
  await until("!document.querySelector('.pr-cam-pic')");
  a = await area();
  ok(a.image === 0 && !a.off && a.label === 'Kamerabild' && a.calls === 1, `${tag}: nach einer Minute ist das Bild weg und der Knopf frei (${JSON.stringify(a)})`);
}
/** An error is readable, locks shorter, and the next tap asks again. @param {string} tag @returns {Promise<void>} */
async function errorLocks(tag) {
  await tapTwice();
  await edge.evalInPage("window.__answer('error')");
  await until("document.querySelector('.pr-cam .bad-txt')");
  let a = await area();
  ok(a.text.includes('Kamera pausiert <b>nach</b> Fehlern') && a.off && Number(/\d+/.exec(a.label)?.[0]) <= 30, `${tag}: Fehler steht da, Sperre höchstens 30 s (${a.label})`);
  await edge.evalInPage('window.__skip += 31000');
  await until("!document.querySelector('[data-prcam]').disabled");
  await tapTwice();
  a = await area();
  ok(a.calls === 3 && a.off && !/pausiert/.test(a.text), `${tag}: danach holt ein Tipp wieder ein Bild (${a.calls})`);
  await edge.evalInPage("window.__answer('image')");
}
/** Open the printer page afresh. @returns {Promise<void>} */
async function openPrinter() {
  await edge.dispatch('Page.navigate', { url: 'about:blank' });
  await edge.dispatch('Page.navigate', { url: `${SRV.H}/#printer` });
  await until("document.querySelector('[data-prcam]')");
}

try {
  await api('POST', 'auth/setup', { name: 'shopowner', password: PASS });
  const p = (await api('POST', 'printers', { name: 'H2C-Attrappe' })).body;
  await api('PUT', 'printer/config', { id: p.id, enabled: true, ip: '127.0.0.1', iface: 'bambu', code: ACCESS, serial: SERIAL, model: 'H2C' });
  await waitUntil(async () => (await api('GET', `printer/live?id=${p.id}`)).body?.print?.state_label, 10000, 250);
  ({ start, edge } = await edgeBegin('edge-prcam-'));
  await edgeCookie(edge, Object.values(api.jar)[0], SRV.H);
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: REPLACED });
  await eachScreen(edge, async ({ tag, width }) => {
    await openPrinter();
    await imageComesAndGoes(tag, width);
    await errorLocks(tag);
  });
  await api('POST', 'users', { name: 'guestview', password: PASS, role: 'view' });
  const viewer = client(SRV.H);
  const login = await viewer('POST', 'auth/login', { name: 'guestview', password: PASS });
  await edgeCookie(edge, Object.values(viewer.jar)[0], SRV.H);
  await openPrinter();
  const seen = await edge.evalInPage("(() => { const b = document.querySelector('[data-prcam]'); return !!b && b.getBoundingClientRect().width > 0 && !b.disabled; })()");
  ok(login.status === 200 && seen, `„Nur ansehen“ hat den Knopf auch (Anmeldung ${login.status})`);
} catch (err) { ok(false, `Fehler: ${err.message}`); } finally {
  edge?.closeEdge();
  if (start) await edgeStop(start);
  await stub.stop();
  SRV.stop();
}
