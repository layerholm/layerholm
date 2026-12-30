// m9p-5: If the gateway answers with 401 "protokoll" (other version), the app reports "version_mismatch" in pforte/status, and the guests page shows the version-mismatch pill
// instead of the gateway-unreachable text. Counter-check: a gateway that does not answer is still reported as unreachable.
// Usage: node tests/gateway-version-test.mjs
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { client, setFeatures, ok, startServer, tempDir, waitUntil } from './helpers.mjs';
import { run } from './gateway-helpers.mjs';
import { loadScripts } from './unit/browser-source.mjs';

const data = tempDir('lh-gateway-version-');
run(data, {}, '--create-key');
// Mock gateway: with a valid signature the real gateway answers with 401 and reason "protokoll" for another protocol
const fake = http.createServer((req, res) => {
  res.writeHead(401, { 'content-type': 'application/json' });
  // the answer of protocol 10; the older dialect is covered with the real old gateway by the sync-protocol tests
  res.end(JSON.stringify({ error: 'nicht erlaubt', reason: 'protocol', gateway_protocol: 99 }));
});
// Read the port from listen(0) in its own process; a port determined and released beforehand may belong to someone else by now
await new Promise((r) => fake.listen(0, '127.0.0.1', r));
const port = /** @type {net.AddressInfo} */ (fake.address()).port;
// Counter-check gateway: accepts the connection and cuts it immediately, so never answers (instead of a released port that a stranger could get)
const silent = net.createServer((sock) => sock.destroy());
await new Promise((r) => silent.listen(0, '127.0.0.1', () => r(undefined)));
/** Environment of the app: address of the gateway and key. */
const environment = (/** @type {string} */ url) => ({ env: { GATEWAY_URL: url, GATEWAY_KEY_FILE: `${data}/sync-key.json`, GATEWAY_INTERVAL_MS: '200' } });
const without = await startServer(environment(`http://127.0.0.1:${/** @type {net.AddressInfo} */ (silent.address()).port}`));
const app = await startServer(environment(`http://127.0.0.1:${port}`));
try {
  for (const [s, version] of [[app, true], [without, false]]) {
    const call = client(s.H);
    ok(s.isReady, `App bereit: ${s.log().slice(-200)}`);
    await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
    await setFeatures(call, { wishes: true, guest_gateway: true });
    /** Status of the connection. */
    const read = async () => (await call('GET', 'gateway/status')).body;
    const actual = await waitUntil(async () => { const st = await read(); return version ? st.version_mismatch === true : !!st.last_error; }, 8000, 150);
    const st = await read();
    const what = version ? 'andere Version' : 'Gegenprobe: Pforte antwortet nicht';
    ok(actual && st.connected === false && st.version_mismatch === version, `${what}: version_mismatch ${st.version_mismatch} (${st.last_error})`);
  }
  // the guests page built from the answer of the running app
  const page = loadScripts(['gateway-guests.js'], { ROUTES: {}, esc: String, feat: () => true });
  for (const part of ['Separation', 'Rejected', 'Contact', 'WishesOff', 'Access', 'FilesNote', 'Address', 'Form']) page[`guestAdmin${part}Html`] = () => '';
  /** Page for the status of this app. @param {string} base address of the app @returns {Promise<string>} */
  const rendered = async (base) => {
    const call = client(base);
    await call('POST', 'auth/login', { name: 'chef', password: 'admin-password-1234' });
    return page.guestAdminAreaHtml({ guests: [], status: (await call('GET', 'gateway/status')).body, access: {} });
  };
  const mismatch = await rendered(app.H), silentPage = await rendered(without.H);
  ok(/Versionen passen nicht, bitte App und Gast-Zugang aktualisieren/.test(mismatch), 'die Seite „Gäste“ zeigt die Pille „Versionen passen nicht …“');
  ok(/Gast-Zugang nicht erreichbar/.test(silentPage) && !/Versionen passen nicht/.test(silentPage), 'Gegenprobe: stumme Pforte heißt „nicht erreichbar“');
} catch (err) {
  ok(false, `Abbruch: ${err.stack}`);
} finally {
  await app.stop();
  await without.stop();
  fake.close();
  silent.close();
  fs.rmSync(data, { recursive: true, force: true });
}
