// Guests page while the gateway does not answer (app, real gateway process, headless Edge): only the actions the server takes then are offered; a block is queued,
// shown, taken back before it goes out, and applied once the gateway is back. Also the server side of it: what is refused, what a failed release keeps.
import path from 'node:path';
import { client, fixedPort, lineRead, ok, setFeatures, startServer, tempDir, waitUntil } from './helpers.mjs';
import { guestInvite, guestPort, run, start } from './gateway-helpers.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';
import { edgeSession, requireEdge } from './edge-page.mjs';

requireEdge();
const data = tempDir('lh-gateway-offline-');
run(data, {}, '--create-key');
const KEY_FILE = path.join(data, 'sync-key.json');
const PW = 'Lila-Pinguin-Tanzt-77!';
const ports = { GATEWAY_PORT: String(await fixedPort()), GATEWAY_SYNC_PORT: String(await fixedPort()) };
let gateway = await start(data, ports);
const app = await startServer({ env: { GATEWAY_URL: gateway.I, GATEWAY_KEY_FILE: KEY_FILE, GATEWAY_INTERVAL_MS: '200' } });
const call = client(app.H);

/** Request to the guest port of the gateway (the same after a restart: the ports stay). */
const guest = guestPort(gateway.G);
/** Status of a sign-in at the gateway. */
const login = async (name) => (await guest('POST', '/api/auth/login', { name, password: PW })).status;
/** Wait until the app sees the gateway (or not). */
const connected = (want) => waitUntil(async () => (await call('GET', 'gateway/status')).body.connected === want, 40000, 150);
/** Guest row of the app. */
const line = async (id) => (await call('GET', 'gateway/guests')).body.guests.find((g) => g.user_id === id);

await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
await setFeatures(call, { guest_gateway: true, wishes: true });
ok(await connected(true), 'Pforte verbunden');
const anna = await guestInvite(call, guest, 'Anna');
const ben = await guestInvite(call, guest, 'Ben');
await call('POST', 'gateway/guests', { name: 'Clara' });
await waitUntil(async () => (await line(ben.id))?.state === 'active', 10000, 150);

/**
 * Helpers on the open guests page.
 * @param {any} page page of the Edge session
 */
function pageTools(page) {
  /** Buttons of a guest row as text. */
  const buttons = (name) => page.inPage(`JSON.stringify([...document.querySelectorAll('.item')].filter((e) => e.querySelector('b')?.textContent === '${name}')
    .flatMap((e) => [...e.querySelectorAll('.guest-admin-buttons button')].map((b) => b.textContent.trim())))`).then(JSON.parse);
  /** Visible text of a guest row. */
  const rowText = (name) => page.inPage(`[...document.querySelectorAll('.item')].find((e) => e.querySelector('b')?.textContent === '${name}')?.innerText || ''`);
  /** Press a button of a guest row. */
  const click = (attr, id) => page.inPage(`document.querySelector('[data-guest-admin-${attr}="${id}"]').click()`);
  /** Open the guests page. */
  const open = () => page.open('#guests', "document.querySelector('.guest-admin-buttons')");

  return { buttons, rowText, click, open };
}

/** Without the gateway: only the actions the server takes then are offered. */
async function offeredActions(page, { buttons, open }) {
  await gateway.stop();
  ok(await connected(false), 'the app notices that the gateway is gone');
  await open();
  ok(JSON.stringify(await buttons('Anna')) === JSON.stringify(['Sperren', 'Löschen']), `offline: active guest offers block and delete ${await buttons('Anna')}`);
  ok(JSON.stringify(await buttons('Clara')) === JSON.stringify(['Löschen']), 'offline: an invited guest offers delete only');
  ok((await page.inPage("document.querySelector('#guest-admin-offline').textContent")).includes('sperren und löschen'), 'offline: the note says what works');
  // the server takes exactly these; everything else is refused
  for (const action of ['extend', 'permanent', 'limit', 'release']) {
    ok((await call('PUT', `gateway/guests/${anna.id}`, { action })).status === 409, `offline: server refuses ${action}`);
  }

}

/** A block that never went out can be queued and taken back. */
async function queueAndTakeBack(page, { buttons, rowText, click }) {
  // ---- queue a block, take it back before it goes out ----
  await click('lock', anna.id);
  ok(await page.waitFor("document.querySelector('.guest-admin-waiting')"), 'the queued block is visible');
  ok((await rowText('Anna')).includes('Die App holt sie nach, sobald der Gast-Zugang erreichbar ist'), 'with the note that it is sent later');
  ok(JSON.stringify(await buttons('Anna')) === JSON.stringify(['Freigeben', 'Löschen']), 'a block that never went out can be taken back');
  await click('release', anna.id);
  ok(await page.waitFor("!document.querySelector('.guest-admin-waiting')"), 'taken back: the note is gone');
  ok((await line(anna.id)).state === 'active' && !lineRead(app.data, 'SELECT 1 FROM gateway_block_pending WHERE user_id = ?', anna.id), 'active again, nothing queued');
  ok(lineRead(app.data, 'SELECT blocked_at FROM users WHERE id = ?', anna.id).blocked_at === null, 'the account of the app is open again');

}

/** Without the deletion queue there is no delete offline, and a refused delete keeps the queued block. */
async function withoutDeleteQueue(page, { buttons, click, open }) {
  // ---- queue a block again (Ben), then bring the gateway back ----
  await click('lock', ben.id);
  ok(await page.waitFor("document.querySelector('.guest-admin-waiting')"), 'second block queued');
  // ---- without the deletion queue there is no delete offline, and a refused delete keeps the queued block ----
  await call('PUT', 'settings', { gateway_delete_queue: 0 });
  ok((await call('DELETE', `gateway/guests/${ben.id}`)).status === 409, 'queue off: delete is refused offline');
  ok((await line(ben.id)).block_pending === true, 'and the queued block stays');
  await open();
  ok(JSON.stringify(await buttons('Ben')) === JSON.stringify(['Freigeben']), `queue off: no delete button offline ${await buttons('Ben')}`);
  await call('PUT', 'settings', { gateway_delete_queue: 1 });
}

/** While the app waits for the gateway, the page keeps an open question and typed text, and still shows the state of the connection. */
async function keptWhileWaiting(page, { open }) {
  await gateway.stop();
  ok(await connected(false), 'the gateway is gone again');
  await open();
  await page.inPage(`document.querySelector('input[name="guest-admin-access"][value="strong_password"]').click();
    document.querySelector('#guest-admin-access-save').click()`);
  ok(await page.waitFor("document.querySelector('#guest-admin-access-yes')"), 'the question about loosening is open');
  await sleep(WAIT_TWO_LOOKS_MS);
  ok(await page.inPage("!!document.querySelector('#guest-admin-access-yes')"), 'the question stays while the app waits for the gateway');
  gateway = await start(data, ports);
  ok(gateway.running && await connected(true), 'the gateway answers again');
  ok(await page.waitFor("document.querySelector('#guest-admin-situation')?.textContent.includes('Gast-Zugang verbunden')", 15000), 'the state of the connection follows');
  ok(await page.inPage("!!document.querySelector('#guest-admin-access-yes') && !!document.querySelector('#guest-admin-offline')"), 'and nothing else is redrawn');
  await page.inPage(`document.querySelector('#guest-admin-access-no').click();
    document.querySelector('input[name="guest-admin-access"][value="off"]').click(); document.activeElement.blur()`);
  ok(await page.waitFor("!document.querySelector('#guest-admin-offline')", 15000), 'question closed and choice back: the page is drawn anew');
}
/** A half-typed address stays while the app waits. */
async function typedStays(page, { open }) {
  await call('PUT', 'settings', { gateway_guest_address: 'https://gast.example.de' });
  await gateway.stop();
  ok(await connected(false), 'gone once more');
  await open();
  const field = "document.querySelector('#guest-admin-adr-new')";
  await page.inPage(`document.querySelector('#guest-admin-adr-change').click(); ${field}.value = 'https://gast.exa'; ${field}.blur()`);
  gateway = await start(data, ports);
  ok(gateway.running && await connected(true), 'back for the end');
  await sleep(WAIT_TWO_LOOKS_MS);
  ok(await page.inPage(`${field}.value`) === 'https://gast.exa', 'the half-typed address stays');
}
/** Two of the looks the page takes while it waits (GUEST_ADMIN_WAITING_MS = 4000). */
const WAIT_TWO_LOOKS_MS = 9500;
/** Pause. @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Both widths and themes, then the gateway comes back and the queued block goes out. */
async function backAgain(page, edge, { open }) {
  await eachScreen(edge, async ({ tag, width }) => {
    await open();
    await edgeClean(edge, ok, `${tag}: guests offline`, width);
    await page.shot(`offline-${tag.replaceAll(' ', '-')}`);
  });
  gateway = await start(data, ports);
  ok(gateway.running && await connected(true), 'the gateway is back');
  ok(await waitUntil(async () => (await line(ben.id))?.block_pending === false, 15000, 150), 'the queued block went out');
  ok(await login('Ben') !== 200, 'Ben cannot sign in at the gateway: blocked there');
  ok(await login('Anna') === 200, 'Anna, whose block was taken back, can still sign in');
}

await edgeSession('edge-offline-', app, call, async (page, edge) => {
  const tools = pageTools(page);
  await offeredActions(page, tools);
  await queueAndTakeBack(page, tools);
  await withoutDeleteQueue(page, tools);
  await backAgain(page, edge, tools);
  await keptWhileWaiting(page, tools);
  await typedStays(page, tools);
});
await gateway.stop();
