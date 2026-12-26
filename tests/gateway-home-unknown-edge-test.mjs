// Under Docker the gateway cannot tell the home network: every guest counts as outside. The gateway says so in its answer to the app,
// and the guests page says that nobody gets in while access from outside is off, warns before inviting and suggests no http address.
// App, real gateway process, headless Edge. The protection itself stays: the guest is still refused.
import path from 'node:path';
import { client, fixedPort, ok, setFeatures, startServer, tempDir, waitUntil } from './helpers.mjs';
import { guestPort, run, start } from './gateway-helpers.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';
import { edgeSession, requireEdge } from './edge-page.mjs';

requireEdge();
const data = tempDir('lh-gateway-home-');
run(data, {}, '--create-key');
const ports = { GATEWAY_PORT: String(await fixedPort()), GATEWAY_SYNC_PORT: String(await fixedPort()) };
let gateway = await start(data, { ...ports, GATEWAY_DOCKER: '1' });
const app = await startServer({ env: { GATEWAY_URL: gateway.I, GATEWAY_KEY_FILE: path.join(data, 'sync-key.json'), GATEWAY_INTERVAL_MS: '200' } });
const call = client(app.H);
const guest = guestPort(gateway.G);

/** What the app says about the gateway once it is connected and says the expected thing about the home network. */
const says = (want) => waitUntil(async () => {
  const s = (await call('GET', 'gateway/status')).body;
  return s.connected && s.home_network_unknown === want;
}, 40000, 150);

await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
await setFeatures(call, { guest_gateway: true, wishes: true });
ok(await says(true), 'the gateway under Docker tells the app that it cannot tell the home network');

/** The text of the whole page. @param {any} page @returns {Promise<string>} */
const text = (page) => page.inPage('document.querySelector("#view").innerText');
/** Open the guests page. @param {any} page */
const open = (page) => page.open('#guests', "document.querySelector('#guest-admin-access')");

/** Access off: the page says that no guest gets in, offers no http address and asks before inviting. */
async function closed(page) {
  await open(page);
  const shown = await text(page);
  ok(shown.includes('So kommt gerade kein Gast herein'), 'off: the page says that nobody gets in');
  ok(shown.includes('HTTPS') && !shown.includes('nur aus deinem WLAN') && !shown.includes('http://'), `off: HTTPS is named, no promise, no http address: ${shown}`);
  await page.inPage(`window.__asked = []; window.confirm = (q) => { window.__asked.push(q); return false; };
    document.querySelector('#guest-admin-address').value = 'https://gast.example.de'; document.querySelector('#guest-admin-name').value = 'Anna';
    document.querySelector('#guest-admin-new').click()`);
  ok(await page.waitFor('window.__asked.length === 1'), 'inviting asks first');
  ok((await page.inPage('window.__asked[0]')).includes('kein Gast herein'), 'the question says why');
  ok((await call('GET', 'gateway/guests')).body.guests.length === 0, 'no: nothing is created');
}

/** Saying yes to the question invites; the guest is still refused from the home network: the protection did not change. */
async function stillRefused(page) {
  await page.inPage("window.confirm = () => true; document.querySelector('#guest-admin-new').click()");
  ok(await page.waitFor("document.querySelector('.invite-link code')"), 'yes: the invitation is made');
  const link = await page.inPage("document.querySelector('.invite-link code').textContent");
  const token = link.split('/e/')[1];
  const r = await guest('POST', `/api/public/invitation/${token}`, { password: 'Lila-Pinguin-Tanzt-77!' });
  ok(r.status === 403, `the guest on this machine counts as outside and is refused (${r.status})`);
  await open(page);
  await page.inPage("document.querySelector('[data-guest-admin-link]').click()");
  ok((await text(page)).includes('Oben auf der Seite steht warum'), 'a new link: the question says that nobody gets in');
  ok(await page.inPage("document.querySelector('#emergency-area').dataset.noHome === '1'"), 'the emergency area knows it, for its question before unlocking');
}

/** Access on: the big notice goes away, the note that everyone needs HTTPS stays. */
async function accessOn(page, edge) {
  await call('PUT', 'gateway/access', { choice: 'two_factor', confirmed: true });
  await waitUntil(async () => (await call('GET', 'gateway/access')).body.adopted, 20000, 150);
  await eachScreen(edge, async ({ tag, width }) => {
    await open(page);
    await edgeClean(edge, ok, `${tag}: guests, access on`, width);
    ok(!(await text(page)).includes('So kommt gerade kein Gast herein'), `${tag}: on: the closed notice is gone`);
    ok((await text(page)).includes('Jeder Gast braucht HTTPS'), `${tag}: on: HTTPS is still required`);
    await page.shot(`home-unknown-on-${tag.replaceAll(' ', '-')}`);
  });
  await call('PUT', 'gateway/access', { choice: 'off', confirmed: true });
}

await edgeSession('edge-home-', app, call, async (page, edge) => {
  await eachScreen(edge, async ({ tag, width }) => {
    await open(page);
    await edgeClean(edge, ok, `${tag}: guests, access off`, width);
    await page.shot(`home-unknown-off-${tag.replaceAll(' ', '-')}`);
  });
  const addon = await page.inPage("guestAdminNoHomeHtml({ home_network_unknown: true }, {}, 'Home Assistant')");
  ok(addon.includes('guest_proxy') && !addon.includes('Docker-Installation'), 'in the add-on the notice names the option for the proxy');
  await closed(page);
  await stillRefused(page);
  await accessOn(page, edge);
  // with its networks entered the gateway knows the home network again: the page is as before
  await gateway.stop();
  gateway = await start(data, { ...ports, GATEWAY_DOCKER: '1', GATEWAY_INNER_NETWORKS: '192.168.178.0/24' });
  ok(await says(false), 'with inner networks the gateway knows the home network');
  await open(page);
  ok(!(await text(page)).includes('So kommt gerade kein Gast herein'), 'no notice then');
});
await gateway.stop();
