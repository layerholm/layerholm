// B4: the guest gateway pages in Edge (headless, DevTools protocol, 127.0.0.1 only) at 375 and 1280 px, light and dark, with the English names
// of the answers: guest list with status and self-test, access, deadlines, material advice, wish card with pickup and pickup appointment.
// Checks content and that the page does not get wider than the window. With B4_SHOTS=<folder> the test writes one PNG per case there.
// Without Edge: reported as skipped.
// Usage: node tests/b4-edge-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { waitUntil, setFeatures, ok, skip } from './helpers.mjs';
import { EDGE, edgeBegin, edgeCookie, edgeStop, settled } from './edge-cdp.mjs';
import { guestInvite, setupConnected, startWithApp } from './gateway-helpers.mjs';
import { localDay } from './local-day.mjs';

if (!EDGE) { skip('Edge nicht gefunden (EDGE_PATH setzen)'); process.exit(0); }

const SHOTS = process.env.B4_SHOTS || '';
const h = await startWithApp('lh-gateway-b4edge-');
const { call } = h;
let edge, start;
/** Open a page and wait until an expression holds. @param {string} url @param {string} ready @returns {Promise<boolean>} */
async function open(url, ready) {
  await edge.dispatch('Page.navigate', { url: 'about:blank' });
  await edge.dispatch('Page.navigate', { url });
  const probe = `(() => { try { return !!(${ready}); } catch { return false; } })()`;
  return waitUntil(() => edge.evalInPage(probe), 30000, 200);
}
/** Width of the content against the set window width. @returns {Promise<{ scroll: number, inner: number }>} */
const widths = async () => edge.evalInPage('({ scroll: document.documentElement.scrollWidth, inner: innerWidth })');
/** No sideways overflow: scrollWidth at most as wide as the window. @param {string} what @returns {Promise<void>} */
async function noOverflow(what) {
  const w = await widths();
  ok(w.scroll <= w.inner, `${what}: läuft nicht seitlich über (scrollWidth ${w.scroll} gegen ${w.inner} px)`);
}
/** Image of the whole page if B4_SHOTS is set. @param {string} name @returns {Promise<void>} */
async function shot(name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  const { data } = await edge.dispatch('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
}
try {
  await setupConnected(h, setFeatures);
  await call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: 'Rot', color_hex: '#ff0000', weight_g: 1000, price: 20 });
  await setFeatures(call, { guest_gateway_pickup: true, guest_gateway_catalog: true });
  const anna = await guestInvite(call, h.guest, 'Anna');
  await h.waitUntil(async () => (await call('GET', 'gateway/guests')).body.guests.find((/** @type {any} */ g) => g.user_id === anna.id)?.state === 'active');
  await call('POST', 'gateway/guests', { name: 'Clara Beispiel', link_days: 7, account_days: 30 });
  await call('POST', 'gateway/guests', { name: 'Bert Langzeit', permanent: false, account_days: 90, link_days: 3 });
  await h.guest('POST', '/api/wishes', { title: 'Vase', material: 'PLA', colors: [{ name: 'Rot', hex: '#ff0000' }], quantity: 1 }, anna.cookie);
  await h.waitUntil(async () => !!(await h.appWish('Vase')));
  const w = await h.appWish('Vase');
  await call('POST', `wishes/${w.id}/plan`);
  await call('PUT', `wishes/${w.id}`, { status: 'printed' });
  await h.waitUntil(async () => (await h.gatewayWish(anna.cookie, (await h.appWish('Vase')).gateway_ref)).state === 'finished');
  const day = localDay(2);
  const pick = await call('PUT', `gateway/wish/${w.id}/pickup`, { ready_for_pickup: true, pickup_hint: 'Bitte klingeln, Tür links', appointment: { day, time: '16:30' } });
  ok(pick.status === 200 && pick.body.appointment?.state === 'proposed', `Ausgangslage: Abholtermin vorgeschlagen (${pick.status})`);
  ok(await h.waitUntil(async () => (await call('GET', 'gateway/status')).body.self_test?.permission_system !== undefined), 'Ausgangslage: Selbsttest ist angekommen');

  ({ start, edge } = await edgeBegin('edge-b4-'));
  await edgeCookie(edge, call.jar.a, h.app.H);
  // Self-test of the gateway: the page reads self_test from the status in the guest list (gateway/guests) and from gateway/status; the test swaps it
  // per case (localStorage b4self) so that all texts can be seen
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { const f = window.fetch.bind(window); window.fetch = async (...a) => {
    const r = await f(...a); const u = String(a[0] && a[0].url || a[0]);
    const mode = localStorage.getItem('b4self');
    if (!mode || !/gateway\\/(status|guests)(\\?|$)/.test(u)) return r;
    const j = await r.clone().json();
    (j.status || j).self_test = JSON.parse(mode);
    return new Response(JSON.stringify(j), { status: r.status, headers: { 'content-type': 'application/json' } }); }; })();` });
  const SELF = { ok: { permission_system: true, separation: 'ok', checked_at: 1797000000 }, readable: { permission_system: true, separation: 'readable', checked_at: 1797000000 },
    nopermission: { permission_system: false, separation: 'unknown', checked_at: 1797000000 } };
  const SELF_TEXT = { ok: /Sicherheitsprüfung bestanden/, readable: /Der Gast-Zugang kann Daten der App lesen/, nopermission: /Rechtesystem von Node ist im Gast-Zugang aus/ };
  const SCHEMES = [false, true];
  const WIDTHS = [375, 1280];
  for (const dark of SCHEMES) {
    await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
    for (const width of WIDTHS) {
      const tag = `${width} px ${dark ? 'dark' : 'light'}`;
      const file = `${width}-${dark ? 'dark' : 'light'}`;
      await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
      // guest list with guest rows, gateway status (with self-test) and access
      ok(await open(`${h.app.H}/#guests`, "document.querySelector('[data-guest-admin-link]') && document.querySelector('#guest-admin-access')"
        ), `${tag}: Gäste: Liste, Status und Zugang stehen da`);
      const text = await edge.evalInPage('document.body.innerText');
      ok(/Anna/.test(text) && /Clara Beispiel/.test(text) && /Bert Langzeit/.test(text), `${tag}: Gäste: alle drei Personen stehen in der Liste`);
      ok(!/undefined|NaN|\[object/.test(text), `${tag}: Gäste: kein „undefined“, „NaN“ oder „[object“ auf der Seite`);
      ok(/Zugang|Zwei-Faktor|Absicherung/i.test(text), `${tag}: Gäste: der Zugang ist zu sehen`);
      await noOverflow(`${tag}: Gäste`);
      await shot(`gaeste-${file}`);
      // Self-test with the three results of the gateway (status self_test: permission_system, separation, checked_at)
      for (const [mode, value] of Object.entries(SELF)) {
        await open(`${h.app.H}/#guests`, 'document.querySelector("#guest-admin-access")');
        await edge.evalInPage(`localStorage.setItem('b4self', JSON.stringify(${JSON.stringify(value)}))`);
        ok(await open(`${h.app.H}/#guests`, 'document.querySelector("#guest-admin-access")'), `${tag}: Selbsttest ${mode}: Seite geladen`);
        const body = await edge.evalInPage('document.body.innerText');
        ok(SELF_TEXT[mode].test(body), `${tag}: Pforte-Status zeigt den Selbsttest „${mode}“`);
        await noOverflow(`${tag}: Selbsttest ${mode}`);
        await shot(`selbsttest-${mode}-${file}`);
        await edge.evalInPage("localStorage.removeItem('b4self')");
      }
      // Guest detail: the row of a person with their buttons and the confirmation for the new link
      await edge.evalInPage("document.querySelector('[data-guest-admin-link]').click()");
      await waitUntil(() => edge.evalInPage("!!document.querySelector('[data-guest-admin-link-yes]')"), 30000, 200);
      ok(await edge.evalInPage("!!document.querySelector('[data-guest-admin-link-yes]')"), `${tag}: Gast-Detail: Rückfrage zum neuen Link`);
      await noOverflow(`${tag}: Gast-Detail`);
      await shot(`gast-detail-${file}`);
      // deadlines and material advice (catalog)
      ok(await open(`${h.app.H}/#guests?t=deadlines`, "document.querySelector('#guest-admin-content') && document.querySelector('#guest-admin-content').innerText.length > 20"
        ), `${tag}: Fristen geladen`);
      await noOverflow(`${tag}: Fristen`);
      await shot(`fristen-${file}`);
      ok(await open(`${h.app.H}/#guests?t=material`, "document.querySelector('[data-catalog-field]')"), `${tag}: Materialberatung: Fragen des Katalogs stehen da`);
      await noOverflow(`${tag}: Materialberatung`);
      await shot(`material-${file}`);
      // wishes with pickup and pickup appointment
      ok(await open(`${h.app.H}/#wishes`, `document.querySelector('#wish-card-${w.id}')`), `${tag}: Wünsche geladen`);
      await edge.evalInPage(`(() => { if (!document.querySelector('[data-pickup-ready="${w.id}"]')) (document.querySelector('#wish-card-${w.id} [aria-expanded]')
        || document.body).click(); })()`);
      await settled(edge);
      const pickupOk = await edge.evalInPage(`!!document.querySelector('[data-pickup-ready="${w.id}"]')`);
      ok(pickupOk, `${tag}: Wunschkarte zeigt die Abholung`);
      const card = await edge.evalInPage(`document.querySelector('#wish-card-${w.id}').innerText`);
      const hint = await edge.evalInPage(`document.querySelector('[data-pickup-hint="${w.id}"]')?.value || ''`);
      const ready = await edge.evalInPage(`!!document.querySelector('[data-pickup-ready="${w.id}"]')?.checked`);
      ok(/Abholbereit/.test(card) && ready && hint === 'Bitte klingeln, Tür links', `${tag}: Wunschkarte: abholbereit angehakt, Hinweis steht im Feld (${hint})`);
      ok(new RegExp(day.slice(8, 10)).test(card) && /16:30|16.30/.test(card), `${tag}: Wunschkarte: der Abholtermin (${day} 16:30) steht da`);
      ok(!/undefined|NaN|\[object/.test(card), `${tag}: Wunschkarte: kein „undefined“ oder „NaN“`);
      await noOverflow(`${tag}: Wünsche mit Abholung`);
      await shot(`wuensche-abholung-${file}`);
    }
  }
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
} finally {
  if (edge) edge.closeEdge();
  if (start) await edgeStop(start);
  await h.stopServers();
}
