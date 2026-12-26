// Home Assistant add-on with the option guest_proxy: the gateway gets exactly what docker-entrypoint.sh sets from the option. App and real gateway
// process, as under Docker. Through the registered proxy a guest creates an account; the same headers from another address count for nothing.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { client, ok, setFeatures, startServer, tempDir, waitUntil } from './helpers.mjs';
import { run as gatewayRun, start } from './gateway-helpers.mjs';
import { environment, run as entrypoint } from './unit/docker-entrypoint.helpers.mjs';
import { BASH } from './unit/shell-probe.helpers.mjs';

if (!BASH) { console.log('SKIP kein bash'); process.exit(0); }
const PROXY = '127.0.0.2'; // the proxy of this test; every other request comes from 127.0.0.1
const PW = 'Lila-Pinguin-Tanzt-77!';
const AT_HOME = '192.168.178.50';

/** The environment the entrypoint gives the gateway for this option. @param {string} option @returns {Record<string, string>} */
function fromOption(option) {
  const u = environment();
  fs.writeFileSync(path.join(u.tmp, 'options.json'), JSON.stringify({ guest_proxy: option }));
  const r = entrypoint(u, 'env | grep "^GATEWAY_\\(PROXY\\|COOKIE\\)" || true', { GATEWAY_ENABLED: '1' });
  return Object.fromEntries(r.stdout.split('\n').filter((l) => l.startsWith('GATEWAY_')).map((l) => l.split('=')));
}

const data = tempDir('lh-gateway-proxy-');
gatewayRun(data, {}, '--create-key');
const env = fromOption(PROXY);
ok(env.GATEWAY_PROXY === '1' && env.GATEWAY_PROXY_ADDRESSES === PROXY, `the entrypoint sets the proxy: ${JSON.stringify(env)}`);
const gateway = await start(data, { ...env, GATEWAY_DOCKER: '1' });
const app = await startServer({ env: { GATEWAY_URL: gateway.I, GATEWAY_KEY_FILE: path.join(data, 'sync-key.json'), GATEWAY_INTERVAL_MS: '200' } });
const call = client(app.H);

/**
 * Request to the guest port from a chosen loopback address, with the headers a proxy sets for a guest in the home network.
 * @param {string} from sender address
 * @param {string} method
 * @param {string} route
 * @param {unknown} [body]
 * @param {string} [proto] what the proxy says about the connection of the guest
 * @returns {Promise<{ status: number, data: any }>}
 */
function request(from, method, route, body, proto = 'https') {
  const headers = { 'X-Guest-Dialect': 'en2', 'X-Forwarded-For': AT_HOME, 'X-Forwarded-Proto': proto, ...(body ? { 'Content-Type': 'application/json' } : {}) };
  return new Promise((resolve, reject) => {
    const req = http.request(`${gateway.G}${route}`, { method, localAddress: from, headers, agent: false }, (res) => {
      let text = '';
      res.on('data', (part) => { text += part; });
      res.on('end', () => resolve({ status: res.statusCode || 0, data: text.startsWith('{') ? JSON.parse(text) : {} }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

/** Choose the access from outside and wait until the gateway has it. @param {string} choice */
async function access(choice) {
  await call('PUT', 'gateway/access', { choice, confirmed: true });
  ok(await waitUntil(async () => (await call('GET', 'gateway/access')).body.adopted, 20000, 150), `the gateway has the choice ${choice}`);
}

await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
await setFeatures(call, { guest_gateway: true, wishes: true });
ok(await waitUntil(async () => (await call('GET', 'gateway/status')).body.connected, 40000, 150), 'gateway connected');
const invited = await call('POST', 'gateway/guests', { name: 'Anna', permanent: true });
const link = `/api/public/invitation/${invited.body.path.slice(3)}`;
/** Create the account. @param {string} from @param {string} [proto] */
const create = (from, proto) => request(from, 'POST', link, { password: PW }, proto);

await access('off');
const closed = await create(PROXY);
ok(closed.status === 403 && /auch nicht im WLAN zu Hause/.test(closed.data.error), `off: a guest at home is not told "only in the home network": ${closed.data.error}`);
await access('two_factor');
const asked = (await request(PROXY, 'GET', link)).data;
ok(asked.second_factor_required === true && asked.second_factor_outside === true,
  `the second factor is required, so the page never says "at home it works without": ${JSON.stringify(asked).slice(0, 120)}`);
await access('strong_password');
const forged = await create('127.0.0.1');
ok(forged.status === 403, `the same headers from an unregistered address count for nothing (${forged.status})`);
const plainText = await create(PROXY, 'http');
ok(plainText.status === 403, `the proxy reports plain http: refused (${plainText.status})`);
const made = await create(PROXY);
ok(made.status === 200, `through the registered proxy the guest creates the account (${made.status} ${made.data.error || ''})`);
const login = await request(PROXY, 'POST', '/api/auth/login', { name: 'Anna', password: PW });
ok(login.status === 200, `and signs in (${login.status})`);

const log = gateway.log();
const hint = log.split('\n').filter((l) => l.includes('Proxy-Kopfzeile'));
ok(hint.length === 1 && hint[0].includes('127.0.0.1'), `one hint line names the unregistered address: ${hint.join(' | ')}`);
ok(!hint.join('').includes(AT_HOME), 'and no address of the guest');
await app.stop();
await gateway.stop();
