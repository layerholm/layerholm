// FTPS data channel (lib/printers/ftps.js dataChannelSafe): the Bambu printer requires the same TLS session on the data connection as
// on the control connection. With a resumed session Node delivers no certificate, so the earlier fingerprint comparison
// always reported "certificate does not match" on the real H2C (01.12.). Reproduced here with real TLS connections.
// Run: node --test tests/unit/
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { REAL, WRONG } from './tls-pairs.mjs';
import tls from 'node:tls';
import { dataChannelSafe } from '../../layerholm/lib/printers/ftps.js';

/** open connections and counterparts, closed after every test even if it fails */
const openSockets = [];
afterEach(() => { for (const x of openSockets.splice(0)) { if (typeof x.destroy === 'function') x.destroy(); else x.close(); } });

/** TLS counterpart (TLS 1.2 like the printer). @param {{ key: Buffer, cert: Buffer }} pair @returns {Promise<tls.Server>} */
async function counterpart(pair) {
  const s = tls.createServer({ ...pair, maxVersion: 'TLSv1.2' }, (sock) => { sock.on('error', () => { /* Testende */ }); });
  await new Promise((ok) => s.listen(0, '127.0.0.1', () => ok(null)));
  openSockets.push(s);
  return s;
}
/** Connect, optionally with a session to resume. @param {tls.Server} s @param {Buffer} [session] @returns {Promise<tls.TLSSocket>} */
const connect = (s, session) => new Promise((ok, bad) => {
  const port = /** @type {import('node:net').AddressInfo} */ (s.address()).port;
  const sock = tls.connect({ host: '127.0.0.1', port, rejectUnauthorized: false, maxVersion: 'TLSv1.2', session }, () => ok(sock));
  openSockets.push(sock);
  sock.on('error', bad);
});

test('wiederaufgenommene Sitzung (wie am Drucker) gilt als sicher, obwohl Node kein Zertifikat liefert', async () => {
  const s = await counterpart(REAL);
  const tax = await connect(s);
  const data = await connect(s, tax.getSession());
  assert.equal(data.isSessionReused(), true);
  assert.equal(data.getPeerCertificate()?.fingerprint256, undefined, 'genau das hat der alte Vergleich falsch gedeutet');
  assert.equal(dataChannelSafe(data, tax), true);
});

test('neue Sitzung: gleicher Abdruck gilt, ein anderes Gerät nicht', async () => {
  const real = await counterpart(REAL), wrong = await counterpart(WRONG);
  const tax = await connect(real);
  const again = await connect(real);
  const foreign = await connect(wrong);
  assert.equal(dataChannelSafe(again, tax), true);
  assert.equal(dataChannelSafe(foreign, tax), false);
});

test('Sitzung von einem fremden Gerät lässt sich nicht wiederaufnehmen (dann greift der Abdruck-Vergleich)', async () => {
  const real = await counterpart(REAL), wrong = await counterpart(WRONG);
  const tax = await connect(real);
  const foreign = await connect(wrong, tax.getSession());
  assert.equal(foreign.isSessionReused(), false);
  assert.equal(dataChannelSafe(foreign, tax), false);
});
