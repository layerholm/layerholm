// german-all: allow legacy names (tests that the old file name and the old key of printer-certificates.json are still read)
// An installation of the previous version has drucker-zertifikate.json with the key lern_port in every entry. The app reads it (no relearning,
// a foreign certificate on the address is still refused) and writes the new file name with the new key.
// Run: node --test tests/unit/printer-certificate-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import tls from 'node:tls';
import crypto from 'node:crypto';
import { REAL, WRONG } from './tls-pairs.mjs';
import { toCheck, certificateFolderSet, certificateForgotten, CERTIFICATE_ERROR } from '../../layerholm/lib/printers/printer-certificate.js';
import { tempDir } from '../../tools/temp-run.mjs';

/**
 * TLS server on a free port.
 * @param {{ key: Buffer, cert: Buffer }} pair
 * @returns {Promise<{ port: number, shut: () => Promise<void> }>}
 */
async function server(pair) {
  const srv = tls.createServer(pair, (s) => { s.on('data', () => {}); s.on('error', () => {}); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', () => r(undefined)));
  return { port: /** @type {import('node:net').AddressInfo} */ (srv.address()).port, shut: () => new Promise((r) => srv.close(() => r(undefined))) };
}

/**
 * Connect like the app for FTPS/camera (never learns): 'sent' or the error message.
 * @param {number} port
 * @returns {Promise<string>}
 */
function connect(port) {
  return new Promise((resolve) => {
    const s = tls.connect({ host: '127.0.0.1', port, rejectUnauthorized: false });
    toCheck(s, '127.0.0.1', port, () => { s.write('CODE-12345678', () => { s.end(); resolve('sent'); }); }, false);
    s.on('error', (e) => resolve(e.message));
  });
}

test('old file name and old key lern_port are read, the new file carries learn_port', async () => {
  const dir = tempDir('zert-');
  const real = await server(REAL);
  const fp = new crypto.X509Certificate(REAL.cert).fingerprint256;
  const other = { fp, at: '2026-12-01', lern_port: real.port };
  fs.writeFileSync(path.join(dir, 'drucker-zertifikate.json'), JSON.stringify({ '127.0.0.1': other, 'gone.invalid': other }));
  certificateFolderSet(dir);
  assert.equal(await connect(real.port), 'sent', 'the remembered fingerprint from the old file counts (FTPS never learns by itself)');
  await real.shut();
  const wrong = await server(WRONG);
  assert.equal(await connect(wrong.port), CERTIFICATE_ERROR, 'a foreign certificate on the same address is refused');
  await wrong.shut();
  certificateForgotten('gone.invalid'); // forces a write of the list
  const written = fs.readFileSync(path.join(dir, 'printer-certificates.json'), 'utf8');
  assert.ok(!written.includes('lern_port'), 'the new file has no old key');
  assert.equal(JSON.parse(written)['127.0.0.1'].learn_port, real.port, 'the value moved to the new key');
});
