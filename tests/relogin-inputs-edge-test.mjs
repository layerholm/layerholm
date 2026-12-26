// Audit run 18 (p18g N2), Edge: the session runs out on a page without a window. After signing in again the same account finds what it
// typed; another account gets a fresh page and sees none of it. Without Edge: skipped.
import crypto from 'node:crypto';
import { edgeSession, requireEdge } from './edge-page.mjs';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

requireEdge();
const server = await startServer(), call = client(server.H);
const PASSWORD = crypto.randomBytes(12).toString('hex');
await call('POST', 'auth/setup', { name: 'chef', password: PASSWORD });
await call('POST', 'users', { name: 'second', password: PASSWORD, role: 'admin' });
await setFeatures(call, { humidity: true });
await call('POST', 'locations', { name: 'Regal' });
const TYPED = 'sensor.only_typed';

await edgeSession('edge-relogin-', server, call, async (page) => {
  /** Type on the page, end the session, sign in as this account. @param {string} name */
  const expire = async (name) => {
    await page.open('#humidity', 'document.querySelector("#hum-form")');
    await page.inPage(`(document.querySelector('#hum-form [name=entity]').value = '${TYPED}', true)`);
    await page.inPage(`fetch('/api/auth/logout', { method: 'POST' }).then(() => api('GET', 'spools').catch(() => true))`);
    await page.waitFor('document.querySelector("#auth-form")');
    await page.inPage(`(window.marker = 1, document.querySelector('#auth-name').value = '${name}',
      document.querySelector('#auth-form [name=password]').value = '${PASSWORD}', document.querySelector('#auth-form [type=submit]').click(), true)`);
  };
  /** What stands in the sensor field now. @returns {Promise<string>} */
  const field = () => page.inPage('document.querySelector("#hum-form [name=entity]")?.value ?? "-"');

  await expire('chef');
  await page.waitFor('!document.querySelector("#auth-screen")');
  ok(await field() === TYPED, `same account: the typed sensor is still there (${await field()})`);

  await expire('second');
  await page.waitFor('window.marker === undefined && document.querySelector("#hum-form")');
  ok(await field() !== TYPED, `another account: a fresh page without it (${await field()})`);
});
process.exit(process.exitCode || 0);
