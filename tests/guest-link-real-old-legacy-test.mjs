// The sign-in address the app puts into invitations opens in the gateway it was made for: the app of today against REAL gateways (git commits,
// extracted from the repository) of protocol 9 and 10, which only know the old page, and against the gateway of today ("/guest", old page as alias).
// The address is built by the code of the interface (public/invitations.js) from the values the app sends, then opened.
// Usage: node tests/guest-link-real-old-legacy-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ok, tempDir, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { extractCommit } from './legacy/old-commit.mjs';
import { runIn, start, GATEWAY } from './gateway-helpers.mjs';
import { source, cut } from './unit/browser-source.mjs';

const OLD_PAGE = JSON.parse(fs.readFileSync(new URL('../layerholm/lib/gateway/legacy/guest-page.json', import.meta.url), 'utf8')).before_protocol_11;
/** Real gateways by commit: protocol 9 (German names) and protocol 10 (English dialect). Both came before "/guest". */
const OLD_GATEWAYS = [['protocol 9', '07d2fcbf'], ['protocol 10', 'febf56b2']];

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

// source guard: false hit. App and old gateway run; the page the app hands out is compared with the old address from the shipped data file
for (const [label, commit] of OLD_GATEWAYS) {
  const root = extractCommit(commit, ['layerholm', 'gateway', 'server.js']);
  if (!root) { console.log('Skipped: git, tar or the commit are missing.'); continue; }
  await against(label, path.join(root, 'layerholm', 'gateway'), async (url, page, G) => {
    ok(page === OLD_PAGE, `${label}: the app gives out the old page (${page})`);
    ok(await opens(url) === 200, `${label}: the sign-in address opens (${url})`);
    ok(await opens(`${G}/guest`) === 404, `${label}: counter-check, this gateway does not know /guest`);
  });
}

await against('today', GATEWAY, async (url, page, G) => {
  ok(page === '/guest' && url === `${G}/guest`, `today: the app gives out /guest (${url})`);
  ok(await opens(url) === 200, 'today: the new sign-in address opens');
  ok(await opens(`${G}${OLD_PAGE}`) === 200, 'today: the old address (bookmarks, earlier invitations) still opens');
});
