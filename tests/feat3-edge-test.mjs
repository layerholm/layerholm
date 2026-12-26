// UI of the three features in Edge (headless, DevTools protocol, 127.0.0.1 only) at 375 and 1280 px, light and dark:
// guests page with "Neuen Link schicken" (confirmation, new link visible), wish card with question/info after acceptance and the reprint note,
// guest page with "Antwort erwartet". Checks content and that the page does not overflow sideways. Without Edge: reported as skipped.
// Usage: node tests/feat3-edge-test.mjs
import { waitUntil, setFeatures, ok, skip } from './helpers.mjs';
import { EDGE, edgeBegin, edgeCookie, edgeStop, settled } from './edge-cdp.mjs';
import { guestInvite, setupConnected, startWithApp } from './gateway-helpers.mjs';

if (!EDGE) { skip('Edge nicht gefunden (EDGE_PATH setzen)'); process.exit(0); }

const h = await startWithApp('lh-gateway-feat3edge-');
const { call } = h;
let edge, start;
/** Open a page and wait until an expression holds. @param {string} url @param {string} ready @returns {Promise<boolean>} */
async function open(url, ready) {
  await edge.dispatch('Page.navigate', { url: 'about:blank' });
  await edge.dispatch('Page.navigate', { url });
  return waitUntil(() => edge.evalInPage(`(() => { try { return !!(${ready}); } catch { return false; } })()`), 30000, 200);
}
/** Confirm and wait for the fresh link in the card that holds the button, inside the window. @param {string} button @returns {Promise<boolean>} */
async function linkAtCard(button, yes) {
  await edge.evalInPage(`document.querySelector('${yes}').click()`);
  const code = `document.querySelector('${button}')?.closest('.item').querySelector('.invite-link code')`;
  return waitUntil(() => edge.evalInPage(`(() => { const r = ${code}?.getBoundingClientRect(); return !!r && r.top >= 0 && r.bottom <= innerHeight; })()`), 30000, 200);
}
/** Both fresh links show at the card of their guest. @param {string} tag @returns {Promise<void>} */
async function freshLinks(tag) {
  ok(await linkAtCard('[data-guest-admin-link]', '[data-guest-admin-link-yes]'), `${tag}: Gäste: der neue Link steht in der Karte des Gastes`);
  await edge.evalInPage("document.querySelector('[data-guest-reset-ask]').click()");
  ok(await linkAtCard('[data-guest-reset-ask]', '[data-guest-reset-yes]'), `${tag}: Gäste: der Reset-Link steht in der Karte des Gastes`);
}
/** Sideways overflow. @returns {Promise<boolean>} */
const overflow = () => edge.evalInPage('document.documentElement.scrollWidth > innerWidth');
try {
  await setupConnected(h, setFeatures);
  await setFeatures(call, { projects: true, guest_gateway_reset: true });
  await call('PUT', 'settings', { gateway_guest_address: h.gateway.G });
  const anna = await guestInvite(call, h.guest, 'Anna');
  await h.guest('POST', '/api/wishes', { title: 'Vase', material: 'PLA', colors: [{ name: 'Rot', hex: '#ff0000' }], quantity: 2 }, anna.cookie);
  await h.waitUntil(async () => !!(await h.appWish('Vase')));
  const w = await h.appWish('Vase');
  await call('POST', `wishes/${w.id}/plan`);
  const project = (await call('POST', `wishes/${w.id}/project`)).body.project_id;
  const rows = (await call('GET', 'wishes')).body.items.find((x) => x.id === w.id).parts;
  await call('POST', `wishes/${w.id}/parts`, { mark: rows[0].id });
  await call('POST', `wishes/${w.id}/parts`, { parts: [...rows.map((x) => ({ ...x })), { qty: 1, material: 'PLA', color: 'Blau' }] });
  await call('POST', `wishes/${w.id}/question`, { text: 'Passt dir Rot oder lieber Blau?', kind: 'question' });
  await call('POST', 'gateway/guests', { name: 'Clara Beispiel', link_days: 7, account_days: 30 });
  await h.waitUntil(async () => (await h.gatewayWish(anna.cookie, (await h.appWish('Vase')).gateway_ref)).answer_expected === true);
  ok(true, `Ausgangslage: Projekt ${project}`);

  ({ start, edge } = await edgeBegin('edge-feat3-'));
  await edgeCookie(edge, call.jar.a, h.app.H);
  await edgeCookie(edge, anna.cookie, h.gateway.G);
  for (const dark of [false, true]) {
    await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
    for (const width of [375, 1280]) {
      const tag = `${width} px ${dark ? 'dark' : 'light'}`;
      await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
      // guest page
      ok(await open(`${h.app.H}/#guests`, "document.querySelector('[data-guest-admin-link]')"), `${tag}: Gäste: Knopf „Neuen Link schicken“ steht an der eingeladenen Person`);
      await edge.evalInPage("document.querySelector('[data-guest-admin-link]').click()");
      const asked = await waitUntil(() => edge.evalInPage("!!document.querySelector('[data-guest-admin-link-yes]')"), 30000, 200);
      ok(asked, `${tag}: Gäste: Rückfrage erscheint vor dem Erzeugen`);
      const ask = await edge.evalInPage("document.querySelector('.guest-admin-link-ask').innerText");
      ok(/Der bisherige Link funktioniert danach nicht mehr/.test(ask), `${tag}: Gäste: Rückfrage nennt die Folge (${ask.slice(0, 40)}…)`);
      ok(!(await overflow()), `${tag}: Gäste mit Rückfrage läuft nicht seitlich über`);
      const box = await edge.evalInPage(
        "(() => { const r = document.querySelector('[data-guest-admin-link-yes]').getBoundingClientRect(); return r.right <= innerWidth && r.left >= 0; })()");
      ok(box, `${tag}: Gäste: Knopf der Rückfrage liegt im Bild`);
      if (!dark) await freshLinks(tag); // the gateway allows only a few new links per hour
      // wish card
      ok(await open(`${h.app.H}/#wishes`, `document.querySelector('#wish-kind-${w.id}') || document.querySelector('#wish-card-${w.id}')`), `${tag}: Wünsche geladen`);
      const toggle = `(document.querySelector('#wish-card-${w.id} [aria-expanded]') || document.body).click()`;
      await edge.evalInPage(`(() => { if (!document.querySelector('#wish-kind-${w.id}')) ${toggle}; })()`);
      await settled(edge);
      const card = await edge.evalInPage(`document.querySelector('#wish-card-${w.id}').innerText`);
      ok(/Neue Teile sind noch offen, das Projekt steht aber schon auf „Fertig“/.test(card), `${tag}: Wunschkarte zeigt den Nachdruck-Hinweis`);
      const select = await edge.evalInPage(`(() => { const s = document.querySelector('#wish-kind-${w.id}');
        return s ? [...s.options].map((o) => o.value).join(',') : 'fehlt'; })()`);
      ok(select === 'question,info', `${tag}: Wunschkarte: Auswahl Frage/Info nach dem Annehmen, Frage zuerst (${select})`);
      ok(!(await overflow()), `${tag}: Wunschseite läuft nicht seitlich über`);
      // Guest page of the gateway
      ok(await open(`${h.gateway.G}/guest`, "document.body.innerText.includes('Antwort erwartet')"), `${tag}: Gast: Liste zeigt „Antwort erwartet“`);
      ok(!(await overflow()), `${tag}: Gast-Liste läuft nicht seitlich über`);
      await edge.evalInPage("(document.querySelector('a[href*=\"wunsch\"], .wish, [data-ref], .dot')?.closest('a,button,[data-ref]') || {click(){}}).click()");
      await settled(edge);
      const detail = await edge.evalInPage('document.body.innerText');
      ok(/Frage an dich/.test(detail), `${tag}: Gast: Wunsch zeigt die Frage an dich`);
      ok(!(await overflow()), `${tag}: Gast-Wunsch läuft nicht seitlich über`);
    }
  }
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
} finally {
  if (edge) edge.closeEdge();
  if (start) await edgeStop(start);
  await h.stopServers();
}
