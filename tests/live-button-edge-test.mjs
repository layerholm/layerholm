// "Open live image" button on the printer page and tablet tile in Edge (headless, DevTools protocol, 127.0.0.1 only), light and dark, 375 and 1280 px.
// The printer is an MQTT dummy (no real printer). The answer of GET printer/camera-live replaces the page (the server side is checked by camera-live-test.mjs):
//  - answer with address: button on both pages (new tab, noopener),
//  - answer without address (account without printer address) or without live_only: no button,
//  - no sideways overflow at the set width.
// Without Edge: skipped. Run: node tests/live-button-edge-test.mjs
import { randomBytes } from 'node:crypto';
import { ok, skip } from './helpers.mjs';
import { startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { mqttStub as startStub } from './mqtt-stub.mjs';
import { EDGE, edgeBegin, edgeCookie, edgeStop, eachScreen, overflowOn, settled } from './edge-cdp.mjs';

if (!EDGE) { skip('Edge fehlt, Test übersprungen (EDGE_PFAD setzen)'); process.exit(0); }
const SERIAL = '01P00A000000998', ACCESS = 'c0ffee12', PASS = randomBytes(9).toString('hex');
const LIVE_URL = 'http://192.0.2.50:8000/';
const printing = { gcode_state: 'RUNNING', mc_percent: 42, mc_remaining_time: 95, subtask_name: 'Testteil', layer_num: 40, total_layer_num: 120 };
const stub = await startStub(SERIAL, () => ({ print: printing }), 400);
const SRV = await startServer({ env: { BAMBU_PLAIN: String(stub.port) } });
const api = client(SRV.H);
/** @type {any} */
let edge;
/** @type {any} */
let start;
/** Open the page and wait until an expression holds. @param {string} hash @param {string} ready @returns {Promise<boolean>} */
async function open(hash, ready) {
  await edge.dispatch('Page.navigate', { url: 'about:blank' });
  await edge.dispatch('Page.navigate', { url: `${SRV.H}/#${hash}` });
  return waitUntil(() => edge.evalInPage(`(() => { try { return !!(${ready}); } catch { return false; } })()`), 20000, 250);
}
/** Button in the area: text, target, rel. @param {string} scope @returns {Promise<{ n: number, text: string, href: string, target: string, rel: string }>} */
const button = (scope) => edge.evalInPage(`(() => { const a = [...document.querySelectorAll('${scope} a')].filter((x) => /Live-Bild/.test(x.textContent));
  const x = a[0]; return { n: a.length, text: x ? x.textContent.trim() : '', href: x ? x.getAttribute('href') : '', target: x ? x.target : '', rel: x ? x.rel : '' }; })()`);
try {
  await api('POST', 'auth/setup', { name: 'shopowner', password: PASS });
  await setFeatures(api, { tablet: true, printer_link: true });
  const p = (await api('POST', 'printers', { name: 'K2-Attrappe' })).body;
  await api('PUT', 'printer/config', { id: p.id, enabled: true, ip: '127.0.0.1', iface: 'bambu', code: ACCESS, serial: SERIAL, model: 'H2C' });
  await waitUntil(async () => (await api('GET', `printer/live?id=${p.id}`)).body?.print?.state_label, 10000, 250);
  ({ start, edge } = await edgeBegin('edge-livewin-'));
  await edgeCookie(edge, Object.values(api.jar)[0], SRV.H);
  // Answer of printer/camera-live per case from localStorage (mode: url | nourl | still); count of the calls in window.__camCalls
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { const f = window.fetch.bind(window); window.__camCalls = 0;
    window.fetch = async (...a) => { const u = String(a[0] && a[0].url || a[0]);
      if (!/\\/api\\/printer\\/camera-live/.test(u)) return f(...a);
      window.__camCalls += 1; const mode = localStorage.getItem('livemode') || 'url';
      const body = mode === 'url' ? { live_only: true, live_url: '${LIVE_URL}' } : mode === 'nourl' ? { live_only: true } : { live_only: false };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }); }; })()` });
  await edge.dispatch('Page.navigate', { url: `${SRV.H}/` });
  await waitUntil(() => edge.evalInPage('document.readyState === "complete"'));
  await eachScreen(edge, async ({ tag, width }) => {
        await edge.evalInPage("localStorage.setItem('livemode', 'url')");
    ok(await open('printer', "document.querySelector('.ams-live .pr-prog-top, .ams-live')"), `${tag}: Druckerseite geladen`);
    let b = { n: 0, text: '', href: '', target: '', rel: '' };
    await waitUntil(async () => (b = await button('.ams-live')).n, 20000, 250);
    const right = b.n === 1 && /Live-Bild öffnen/.test(b.text) && b.href === LIVE_URL && b.target === '_blank' && /noopener/.test(b.rel);
    ok(right, `${tag}: Druckerseite zeigt den Knopf (${JSON.stringify(b)})`);
    ok((await overflowOn(edge, width)) === '', `${tag}: Druckerseite ohne seitlichen Überlauf`);
    ok(await open('tablet', "document.querySelector('.tab-ptile')"), `${tag}: Tablet geladen`);
    let t = { n: 0, text: '', href: '', target: '', rel: '' };
    await waitUntil(async () => (t = await button('.tab-ptile')).n, 20000, 250);
    ok(t.n === 1 && t.href === LIVE_URL && t.target === '_blank' && /noopener/.test(t.rel), `${tag}: Tablet-Kachel zeigt den Knopf (${JSON.stringify(t)})`);
    ok((await overflowOn(edge, width)) === '', `${tag}: Tablet ohne seitlichen Überlauf`);
    for (const mode of ['nourl', 'still']) {
      await edge.evalInPage(`localStorage.setItem('livemode', '${mode}')`);
      await open('printer', "document.querySelector('.ams-live')");
      let calls = 0;
      await waitUntil(async () => (calls = await edge.evalInPage('window.__camCalls')), 20000, 250);
      await settled(edge); // the page has its answer and has finished rendering, so a button would be there
      ok(calls >= 1 && (await button('.ams-live')).n === 0, `${tag}: ${mode === 'nourl' ? 'Antwort ohne Adresse' : 'Drucker mit Standbild'}: Seite fragt, zeigt aber keinen Knopf`);
    }
  });
  const errors = await edge.evalInPage('(window.__errors || []).join("; ")');
  ok(!errors, `keine Skriptfehler (${errors})`);
} finally {
  edge?.closeEdge();
  if (start) await edgeStop(start);
  await stub.stop();
  SRV.stop();
}
