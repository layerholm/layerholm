// The sign-in address the app puts into invitations opens in the gateway it was made for ("/guest", the old page as alias for bookmarks and earlier
// invitations). The address is built by the code of the interface (public/invitations.js) from the values the app sends, then opened.
// Usage: node tests/guest-link-real-old-legacy-test.mjs
import path from 'node:path';
import vm from 'node:vm';
import { ok, tempDir, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { runIn, start, GATEWAY } from './gateway-helpers.mjs';
import { source, cut } from './unit/browser-source.mjs';
import { OLD_GUEST_PATH } from './legacy/german-data.mjs';

/** Sign-in page of earlier versions: bookmarks and earlier invitations still carry it. */
const OLD_PAGE = OLD_GUEST_PATH;
const context = vm.createContext({});
vm.runInContext(cut(source('invitations.js'), 'function inviteLoginUrl'), context);
/** The address as the page builds it. @type {(base: string, page: string) => string} */
const loginUrl = vm.runInContext('inviteLoginUrl', context);

/** Status of the page at an address. @param {string} url @returns {Promise<number>} */
const opens = async (url) => { const r = await fetch(url); await r.arrayBuffer(); return r.status; };

/**
 * Start the app against one gateway and open the address it gives out.
 * @param {string} label
 * @param {string} dir gateway folder
 * @param {(url: string, guestPage: string, G: string) => Promise<void>} check
 * @returns {Promise<void>}
 */
async function against(label, dir, check) {
  const data = tempDir('lh-guest-link-');
  const created = runIn(dir, data, {}, '--create-key');
  ok(created.code === 0, `${label}: gateway creates its key`);
  const gateway = await start(data, {}, dir);
  ok(gateway.running, `${label}: gateway runs (${gateway.log().trim().split('\n').pop()})`);
  const app = await startServer({ env: { GATEWAY_URL: gateway.I, GATEWAY_KEY_FILE: path.join(data, 'sync-key.json'), GATEWAY_INTERVAL_MS: '200' } });
  const call = client(app.H);
  try {
    await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
    await setFeatures(call, { guest_gateway: true });
    ok(await waitUntil(async () => (await call('GET', 'gateway/status')).body.connected === true, 30000, 150), `${label}: app and gateway are connected`);
    ok((await call('PUT', 'settings', { gateway_guest_address: gateway.G })).status === 200, `${label}: guest address saved`);
    const state = (await call('GET', 'gateway/status')).body;
    const invited = await call('POST', 'gateway/guests', { name: 'Anna', link_days: 3, account_days: 10 });
    ok(invited.status === 201 && await opens(invited.body.url) === 200, `${label}: the invitation link opens (${invited.status})`);
    await check(loginUrl(state.guest_address, state.guest_page), state.guest_page, gateway.G);
  } finally {
    await app.stop();
    await gateway.stop();
  }
}

await against('today', GATEWAY, async (url, page, G) => {
  ok(page === '/guest' && url === `${G}/guest`, `today: the app gives out /guest (${url})`);
  ok(await opens(url) === 200, 'today: the new sign-in address opens');
  ok(await opens(`${G}${OLD_PAGE}`) === 200, 'today: the old address (bookmarks, earlier invitations) still opens');
});
