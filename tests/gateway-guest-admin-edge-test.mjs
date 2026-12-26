// The app and the guest page in headless Edge with a real gateway. Guests page: a double tap on "30 Tage verlängern" extends once, "Zugang zurücksetzen" does
// not push that button away, an expired account says so. Pickup: deleting a confirmed appointment asks first, and the guest reads that it was cancelled.
// With EDGE_SHOTS=<folder> a PNG per state. Without Edge: skipped.
import { ok, setFeatures } from './helpers.mjs';
import { guestInvite, startWithApp } from './gateway-helpers.mjs';
import { localDay } from './local-day.mjs';
import { requireEdge, shotOf, checkPage, pageHelpers } from './edge-page.mjs';
import { edgeBegin, edgeStop, edgeCookie, eachScreen, ERROR_CATCHER } from './edge-cdp.mjs';

requireEdge();
const DAY_SECONDS = 86400;
const { gateway, app, call, guest, stopServers, appWish, gatewayWish, waitUntil: until } = await startWithApp('lh-guest-admin-');
await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
await setFeatures(call, { guest_gateway: true, wishes: true, guest_gateway_pickup: true, guest_gateway_reset: true });
ok(await until(async () => (await call('GET', 'gateway/status')).body.connected === true), 'gateway connected');

const appEdge = await edgeBegin('edge-admin-app-'), guestEdge = await edgeBegin('edge-admin-guest-');
for (const { edge } of [appEdge, guestEdge]) await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
await edgeCookie(appEdge.edge, call.jar.a, app.H);
const A = pageHelpers(appEdge.edge, app.H), G = pageHelpers(guestEdge.edge, gateway.G);
/** Screenshot and the checks of a page in both widths, light and dark. @param {any} page @param {any} edge @param {string} name */
const look = (page, edge, name) => eachScreen(edge, async (at) => {
  await checkPage(edge, at.tag, name, at.width);
  await shotOf(edge, `${name}-${at.tag.replace(/ /g, '')}`);
});

/** Two taps at the same spot, the second after the list was drawn anew, as a hurried finger does. @param {string} selector */
async function doubleTap(selector) {
  const at = await A.inPage(`(() => { const b = document.querySelector('${selector}'); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  /** One press and release of the left button there. */
  const tap = async () => {
    for (const type of ['mousePressed', 'mouseReleased']) await appEdge.edge.dispatch('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
  };
  await A.inPage(`(document.querySelector('${selector}').dataset.tapped = '1', true)`);
  await tap();
  ok(await A.waitFor(`!!document.querySelector('${selector}') && !document.querySelector('${selector}').dataset.tapped`), 'the list is drawn anew');
  await tap();
  await new Promise((r) => setTimeout(r, 2000)); // a second request would be answered by now
}

/** The guest as the app lists them. @param {string} name */
const account = async (name) => (await call('GET', 'gateway/guests')).body.guests.find((g) => g.name === name);

try {
  // ---- guests page ----
  const made = await call('POST', 'gateway/guests', { name: 'Berta', permanent: false });
  await guest('POST', `/api/public/invitation/${made.body.path.slice(3)}`, { password: 'Lila-Pinguin-Tanzt-77!' });
  const id = made.body.guest.user_id;
  ok(await until(async () => (await account('Berta')).state === 'active'), 'Berta is active');
  const before = (await account('Berta')).expires_at;
  await appEdge.edge.dispatch('Emulation.setDeviceMetricsOverride', { width: 375, height: 900, deviceScaleFactor: 1, mobile: true });
  const longer = `[data-guest-admin-longer="${id}"]`;
  ok(await A.open('#guests', `!!document.querySelector('${longer}') && !!document.querySelector('[data-guest-reset-ask="${id}"]')`), 'guests page');
  const order = await A.inPage(`[...document.querySelector('${longer}').parentElement.children].map((b) => b.textContent.trim()).join('|')`);
  ok(order.indexOf('verlängern') < order.indexOf('zurücksetzen'), `„Zugang zurücksetzen“ comes after „verlängern“ (${order})`);
  await doubleTap(longer);
  const added = Math.round(((await account('Berta')).expires_at - before) / DAY_SECONDS);
  ok(added === 30, `a double tap extends once (${added} days)`);
  ok(await A.waitFor(`!document.querySelector('${longer}').closest('.guest-admin-buttons').inert`), 'the buttons work again shortly after');
  ok(await A.inPage("document.body.innerText.includes('Konto läuft ab am')"), 'running account');
  await look(A, appEdge.edge, 'guests');
  await A.inPage(`(() => { const now = Date.now; Date.now = () => now() + 400 * ${DAY_SECONDS} * 1000;
    guestAdminArea(document.querySelector('#guest-admin-content')); return true; })()`);
  ok(await A.waitFor("document.body.innerText.includes('Konto abgelaufen am')"), 'an expired account says „abgelaufen am“');
  ok(!(await A.inPage("document.body.innerText.includes('Konto läuft ab am')")), 'and not „läuft ab am“');

  // ---- a confirmed pickup appointment is deleted ----
  const anna = await guestInvite(call, guest, 'Anna');
  const ref = (await guest('POST', '/api/wishes', { title: 'Dose' }, anna.cookie)).data.ref;
  ok(await until(async () => !!(await appWish('Dose'))), 'the wish arrives');
  const wish = (await appWish('Dose')).id;
  await call('POST', `wishes/${wish}/plan`);
  await call('PUT', `wishes/${wish}`, { status: 'printed' });
  await call('PUT', `gateway/wish/${wish}/pickup`, { ready_for_pickup: true });
  await call('PUT', `gateway/wish/${wish}/pickup`, { appointment: { day: localDay(1), time: '16:30' } });
  ok(await until(async () => (await gatewayWish(anna.cookie, ref)).appointment?.by === 'workshop'), 'proposed');
  await guest('POST', `/api/wishes/${ref}/accept`, { day: localDay(1), time: '16:30' }, anna.cookie);
  ok(await until(async () => (await call('GET', `gateway/wish/${wish}/pickup`)).body.appointment?.state === 'confirmed'), 'confirmed');
  const remove = `[data-pickup-appointment-remove="${wish}"]`;
  ok(await A.open('#wishes', `!!document.querySelector('#wish-card-${wish} [aria-expanded]')`), 'wishes page');
  await A.inPage(`(document.querySelector('${remove}') || document.querySelector('#wish-card-${wish} [aria-expanded]').click(), true)`);
  ok(await A.waitFor(`!!document.querySelector('${remove}')`), 'pickup card with the appointment');
  await A.inPage(`(window.__asked = [], window.confirm = (t) => { window.__asked.push(t); return false; }, document.querySelector('${remove}').click(), true)`);
  ok(await A.waitFor('window.__asked.length === 1'), 'the app asks before cancelling');
  ok((await A.inPage('window.__asked[0]')).includes('bestätigten Termin'), `the question names it (${await A.inPage('window.__asked[0]')})`);
  await A.settled();
  ok((await call('GET', `gateway/wish/${wish}/pickup`)).body.appointment?.state === 'confirmed', '„Nein“ keeps the appointment');
  await A.inPage(`(window.confirm = () => true, document.querySelector('${remove}').click(), true)`);
  ok(await until(async () => (await call('GET', `gateway/wish/${wish}/pickup`)).body.appointment === null), '„Ja“ cancels it');
  ok(await until(async () => (await gatewayWish(anna.cookie, ref)).appointment === null), 'gone at the guest');

  await edgeCookie(guestEdge.edge, anna.cookie, gateway.G);
  ok(await G.open(`${gateway.G}/guest`, "!!document.querySelector('button.wish')"), 'guest list');
  await G.inPage("(document.querySelector('button.wish').click(), true)");
  ok(await G.waitFor("!!document.querySelector('.appointment-cancelled')"), 'the pickup card says that the appointment was cancelled');
  ok(await G.inPage("!!document.querySelector('#guest-appointment-day')"), 'and offers a new proposal');
  await look(G, guestEdge.edge, 'guest-cancelled');
} catch (e) {
  ok(false, `guest admin: ${e.message}`);
} finally {
  await edgeStop(appEdge.start);
  await edgeStop(guestEdge.start);
  await stopServers();
}
