// What the pages show after audit run 16 (p16e), in Edge at 375 and 1280 px, light and dark: the used invitation link leads to the login, an old error
// goes when the entry changes, the request page names proposal and withdrawal, queue and project say that the guest withdrew, "Nur ansehen" gets
// neither a write form nor the link to "Gäste". Usage: node tests/guest-attention-edge-test.mjs
import { client, ok, setFeatures, waitUntil } from './helpers.mjs';
import { startWithApp } from './gateway-helpers.mjs';
import { edgeCookie, edgeClean, eachScreen } from './edge-cdp.mjs';
import { edgeSession, requireEdge } from './edge-page.mjs';
import { localDay } from './local-day.mjs';

requireEdge();
const h = await startWithApp('lh-attention-edge-');
const { app, call, guest, gateway } = h;
const PASSWORD = 'Lila-Pinguin-Tanzt-77!';

await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
await setFeatures(call, { guest_gateway: true, wishes: true, guest_gateway_pickup: true, projects: true });
ok(await waitUntil(async () => (await call('GET', 'gateway/status')).body.connected === true, 40000, 150), 'gateway connected');
const invitation = (await call('POST', 'gateway/guests', { name: 'Anna', permanent: true })).body.path;
const cookie = (await guest('POST', `/api/public/invitation/${invitation.slice(3)}`, { password: PASSWORD })).cookie;

/** A wish of Anna that has arrived in the app; returns { ref, id }. @param {string} title */
async function fresh(title) {
  const made = await guest('POST', '/api/wishes', { title }, cookie);
  ok(await h.waitUntil(async () => !!(await h.appWish(title))), `${title} arrived`);
  return { ref: made.data.ref, id: (await h.appWish(title)).id };
}
const lamp = await fresh('Lampenschirm'), clip = await fresh('Klammer');
await call('POST', `wishes/${lamp.id}/project`, {});
await call('PUT', `wishes/${clip.id}`, { status: 'printed' });
ok(await h.waitUntil(async () => (await h.gatewayWish(cookie, clip.ref)).state === 'finished'), 'finished at the guest');
await guest('POST', `/api/wishes/${lamp.ref}/withdraw`, {}, cookie);
await guest('POST', `/api/wishes/${clip.ref}/appointment`, { day: localDay(1), time: '10:00' }, cookie);
ok(await h.waitUntil(async () => (await call('GET', 'wishes/count')).body.open === 2), 'both wait for the workshop');
await call('POST', 'users', { name: 'viewer', password: PASSWORD, role: 'view' });
const viewer = client(app.H);
await viewer('POST', 'auth/login', { name: 'viewer', password: PASSWORD });
await call('POST', 'users', { name: 'shop-hand', password: PASSWORD, role: 'workshop' });
const shopUser = client(app.H);
await shopUser('POST', 'auth/login', { name: 'shop-hand', password: PASSWORD });

/** The red number as the page shows it (menu or bottom bar), '' when there is none. */
const BADGE = `[...document.querySelectorAll('#wish-badge, #more-badge, [data-wish-badge]')].filter((e) => !e.hidden && e.getClientRects().length)
  .map((e) => e.textContent.trim()).join('')`;

/** Text of the page. @param {any} page */
const text = (page) => page.inPage('document.body.innerText');

/** The guest pages: used link and stale error. @param {any} page @param {any} edge @param {string} tag @param {number} width */
async function guestPages(page, edge, tag, width) {
  await edge.dispatch('Network.clearBrowserCookies');
  ok(await page.open(`${gateway.G}${invitation}`, "document.querySelector('.card button')"), `${tag}: used invitation opens`);
  ok(/Hast du dein Konto schon angelegt\?[\s\S]*Zur Anmeldung/.test(await text(page)), `${tag}: it leads on to the login`);
  await edgeClean(edge, ok, `${tag}: used invitation`, width);
  await page.shot(`used-invitation-${tag}`);
  await edgeCookie(edge, cookie, gateway.G);
  ok(await page.open(`${gateway.G}/guest`, "typeof guestNewStart === 'function' && document.querySelector('details')"), `${tag}: account page`);
  await page.shot(`account-${tag}`);
  await page.inPage('guestNewStart(null)');
  ok(await page.waitFor("document.querySelector('#guest-link')"), `${tag}: step 1`);
  await page.inPage(`(() => { const f = (s, v) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); };
    f('#guest-title', 'Haken'); f('#guest-link', 'example.org'); [...document.querySelectorAll('button')].find((b) => b.textContent === 'Weiter').click(); })()`);
  ok(/Der Link muss mit/.test(await text(page)), `${tag}: wrong link is refused`);
  await edgeClean(edge, ok, `${tag}: step 1`, width);
  await page.shot(`step1-${tag}`);
  await page.inPage(`(() => { const e = document.querySelector('#guest-link'); e.value = 'https://example.org/haken';
    e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  ok(!/Der Link muss mit/.test(await text(page)), `${tag}: the old error is gone with the new entry`);
  await page.inPage('guestDraftDelete()');
  ok(await page.open(`${gateway.G}/privacy`, "document.body.innerText.includes('Heimnetz')"), `${tag}: privacy page`);
  await edgeClean(edge, ok, `${tag}: privacy`, width);
  await page.shot(`privacy-${tag}`);
}

/** The app pages of the workshop and of "Nur ansehen". @param {any} page @param {any} edge @param {string} tag @param {number} width */
async function appPages(page, edge, tag, width) {
  await edgeCookie(edge, call.jar.a, app.H);
  for (const [route, ready, says, name] of [
    ['#wishes', "document.querySelector('.wish-card')", /Anna hat zurückgezogen[\s\S]*|schlägt einen Termin vor/, 'wishes'],
    ['#glance', "document.body.innerText.includes('„Lampenschirm“')",
      /„Lampenschirm“[^\n]*neue Nachricht[\s\S]*„Klammer“[^\n]*Abholtermin/, 'glance'],
    ['#projects', "document.querySelector('[data-pj]')", /Gast hat zurückgezogen/, 'projects']]) {
    ok(await page.open(route, ready), `${tag}: ${name} opens`);
    ok(says.test(await text(page)), `${tag}: ${name} says ${says}`);
    await edgeClean(edge, ok, `${tag}: ${name}`, width);
    await page.shot(`${name}-${tag}`);
  }
  await otherAccounts(page, edge, tag, width);
}

/**
 * The request page of the workshop and of "Nur ansehen": no number asks for what the role cannot do.
 * @param {any} page
 * @param {any} edge
 * @param {string} tag
 * @param {number} width
 */
async function otherAccounts(page, edge, tag, width) {
  await edge.dispatch('Network.clearBrowserCookies');
  await edgeCookie(edge, shopUser.jar.a, app.H);
  ok(await page.open('#wishes', "document.querySelector('.wish-card')"), `${tag}: the workshop sees the wishes`);
  ok(/schlägt einen Termin vor · ein Admin bestätigt ihn/.test(await text(page)), `${tag}: the proposal says who confirms it`);
  ok(await page.waitFor(`${BADGE} === '1'`), `${tag}: the workshop's number leaves the proposal out (${await page.inPage(BADGE)})`);
  await edgeClean(edge, ok, `${tag}: workshop`, width);
  await page.shot(`workshop-${tag}`);
  await edge.dispatch('Network.clearBrowserCookies');
  await edgeCookie(edge, viewer.jar.a, app.H);
  ok(await page.open('#wishes', "document.querySelector('.wish-card')"), `${tag}: viewer sees the wishes`);
  await page.inPage("document.querySelectorAll('[data-wexpand][aria-expanded=false]').forEach((b) => b.click())");
  const seen = await page.inPage("[document.querySelectorAll('#w-list textarea, #w-list select, #w-list a[href=\"#guests\"], #w-new').length, document.body.innerText]");
  ok((await page.inPage(BADGE)) === '' && !/\d+ neu\b/.test(seen[1]), `${tag}: viewer gets no number on the request page`);
  ok(await page.open('#glance', "document.body.innerText.includes('Wünsche ansehen')"), `${tag}: viewer's glance tile has no number`);
  ok((await page.inPage(BADGE)) === '' && !/noch nicht angenommen|Neu für dich/.test(await text(page)), `${tag}: and asks for nothing`);
  ok(seen[0] === 0 && !/von \?/.test(seen[1]), `${tag}: viewer gets no write field, no link to "Gäste" and no "von ?" (${seen[0]})`);
  await edgeClean(edge, ok, `${tag}: viewer`, width);
  await page.shot(`viewer-${tag}`);
}

/** A key as the keyboard sends it. @param {any} edge */
async function enter(edge) {
  const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
  await edge.dispatch('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...key });
  await edge.dispatch('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
}

/**
 * "✓ Gesehen" by keyboard on cards nobody has touched: an open wish the guest changed, then a finished one with a new message. At the end no number.
 * @param {any} page
 * @param {any} edge
 */
async function seenByKeyboard(page, edge) {
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: 375, height: 800, deviceScaleFactor: 1, mobile: true });
  await edge.dispatch('Network.clearBrowserCookies');
  await edgeCookie(edge, shopUser.jar.a, app.H);
  for (const w of [lamp, clip]) await shopUser('PUT', `wishes/${w.id}`, { seen: true }).then(() => shopUser('PUT', `wishes/${w.id}`, { read_until: true }));
  ok(await waitUntil(async () => (await shopUser('GET', 'wishes/count')).body.open === 0), 'keyboard: nothing waits at the start');
  const hook = await fresh('Haken'), box = await fresh('Dose');
  for (const w of [hook, box]) await guest('POST', `/api/wishes/${w.ref}/message`, { text: 'Noch eine Frage' }, cookie);
  ok(await h.waitUntil(async () => (await shopUser('GET', 'wishes')).body.items.filter((w) => w.unread_messages > 0).length >= 2), 'keyboard: both messages arrived');
  await guest('PUT', `/api/wishes/${hook.ref}`, { title: 'Haken', note: 'bitte stabil' }, cookie); // a message alone changes nothing about a new wish
  ok(await h.waitUntil(async () => (await shopUser('GET', 'wishes')).body.items.some((w) => w.id === hook.id && w.status === 'changed')), 'keyboard: the change arrived');
  await shopUser('PUT', `wishes/${box.id}`, { status: 'rejected' });
  ok((await shopUser('GET', 'wishes/count')).body.open === 2, 'keyboard: a changed open wish and a finished one with a message count');
  ok(await page.open('#wishes', `document.querySelector('#wish-card-${hook.id} [data-wseen]')`), 'keyboard: the change offers „Gesehen“');
  await page.inPage(`document.querySelector('#wish-card-${hook.id} [data-wseen]').focus()`);
  await enter(edge);
  ok(await page.waitFor(`${BADGE} === ''`), `keyboard: the number is gone (${await page.inPage(BADGE)})`);
  ok(await h.waitUntil(async () => (await shopUser('GET', 'wishes/count')).body.open === 0), 'keyboard: and stays gone on the server');
  await page.shot('seen-keyboard-375');
}

await edgeSession('edge-attention-', { H: app.H, stop: h.stopServers }, call, async (page, edge) => {
  await eachScreen(edge, async ({ tag, width }) => {
    await appPages(page, edge, tag.replaceAll(' ', '-'), width);
    await guestPages(page, edge, tag.replaceAll(' ', '-'), width);
  });
  await seenByKeyboard(page, edge);
});
