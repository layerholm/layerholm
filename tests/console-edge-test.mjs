// Every page of the app and the guest pages open in Edge (headless, DevTools protocol, 127.0.0.1 only) without a JavaScript error:
// all functions switched on, every hash route at 375 and 1280 px, plus the guest start page, the wish list and the new-wish form.
// Catches renamed identifiers that a caller still uses under the old name (R32 E1d/E1c: thousands of names renamed by tool).
// Collected: uncaught exceptions, unhandled promise rejections and console.error, and horizontal overflow of the page (see overflowOn).
// Without Edge: reports skipped.
// Run: node tests/console-edge-test.mjs
import { waitUntil, setFeatures, ok, skip } from './helpers.mjs';
import { allRoutes, EDGE, edgeBegin, edgeCookie, edgeStop, ERROR_CATCHER, overflowOn, settled } from './edge-cdp.mjs';
import { guestInvite, setupConnected, startWithApp } from './gateway-helpers.mjs';
import { FEATURES } from '../layerholm/lib/core/features.js';

if (!EDGE) { skip('Edge nicht gefunden (EDGE_PATH setzen)'); process.exit(0); }

/** Run JavaScript in the open page. @param {string} code @returns {Promise<any>} */
const inPage = (code) => edge.evalInPage(code);
/** Horizontal overflow of the open page against the emulated width. @param {number} width @returns {Promise<string>} */
const overflowWidth = (width) => overflowOn(edge, width);
const h = await startWithApp('lh-console-edge-');
const { call } = h;
let edge, start;
/**
 * Open a page, give its scripts time to run, return the collected errors.
 * @param {string} url
 * @returns {Promise<string[]>}
 */
async function errorsOn(url, width = 0) {
  await edge.dispatch('Page.navigate', { url: 'about:blank' });
  await edge.dispatch('Page.navigate', { url });
  await waitUntil(() => inPage('document.readyState === "complete"'), 30000, 100);
  await settled(edge); // fetches and rendering after load, and what they report to the console
  const errs = (await inPage('JSON.stringify(window.__errors || ["catcher missing"])').then(JSON.parse)) || [];
  const over = width ? await overflowWidth(width) : '';
  return over ? [...errs, 'Überlauf: ' + over] : errs;
}
/**
 * Counter-check of the measurement: a page with a deliberately too wide element must turn red, a clean page and a 1600 px photo with the class of
 * the pickup photo (pickup-photo) must not.
 * @param {number} width emulated width in px
 * @returns {Promise<void>}
 */
async function overflowSelfCheck(width) {
  await errorsOn(`${h.app.H}/`);
  ok((await overflowWidth(width)) === '', `${width} px: Messung des Überlaufs: Startseite ohne Überlauf`);
  // set through the DOM: the page CSP forbids style attributes in markup
  await inPage("(() => { const d = document.createElement('div'); d.id = 'zu-breit'; d.style.width = '1600px'; d.style.height = '8px'; document.body.append(d); })()");
  ok(/zu-breit/.test(await overflowWidth(width)), `${width} px: Messung des Überlaufs: zu breites Element wird gefunden`);
  await errorsOn(`${h.app.H}/`);
  await inPage(`(() => { const c = document.createElement('canvas'); c.width = 1600; c.height = 1200; const i = new Image(); i.className = 'pickup-photo';
    i.src = c.toDataURL(); (document.querySelector('main') || document.body).append(i); return i.decode(); })()`);
  ok((await overflowWidth(width)) === '', `${width} px: Foto "fertig" mit 1600 px (pickup-photo) bleibt in der Seite`);
}
try {
  await setupConnected(h, setFeatures);
  await setFeatures(call, Object.fromEntries(FEATURES.map((f) => [f.key, true])));
  const anna = await guestInvite(call, h.guest, 'Anna');
  await h.guest('POST', '/api/wishes', { title: 'Vase', material: 'PLA', colors: [{ name: 'Rot', hex: '#ff0000' }], quantity: 1 }, anna.cookie);
  await h.waitUntil(async () => !!(await h.appWish('Vase')));
  ok(true, 'Ausgangslage: alle Funktionen an, ein Gast mit Wunsch');

  ({ start, edge } = await edgeBegin('edge-console-'));
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
  await edgeCookie(edge, call.jar.a, h.app.H);
  await edgeCookie(edge, anna.cookie, h.gateway.G);
  const routes = allRoutes();
  // source guard: the route list is collected from the ROUTES registrations; this only keeps the collection from silently finding nothing
  ok(routes.length >= 59, `${routes.length} Hash-Routen gefunden`);
  for (const width of [1280, 375]) {
    await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
    await overflowSelfCheck(width);
    const bad = [];
    for (const r of ['', ...routes]) {
      const errs = await errorsOn(`${h.app.H}/${r ? '#' + r : ''}`, width);
      if (errs.length) bad.push(`#${r || '(start)'}: ${errs.slice(0, 3).join(' | ').slice(0, 400)}`);
    }
    for (const g of ['/guest', '/guest#wishes', '/guest#new']) {
      const errs = await errorsOn(`${h.gateway.G}${g}`, width);
      if (errs.length) bad.push(`${g}: ${errs.slice(0, 3).join(' | ').slice(0, 400)}`);
    }
    ok(bad.length === 0, `${width} px: alle Seiten ohne JavaScript-Fehler und ohne waagerechten Überlauf${bad.length ? '\n  ' + bad.join('\n  ') : ''}`);
  }
} finally {
  if (edge) edge.closeEdge();
  if (start) await edgeStop(start);
  await h.stopServers();
}
