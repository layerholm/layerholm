// The own HTTPS (lib/http/server-start.js): when it cannot start, the app runs on over http and says why on the status page and in the event log.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA, client, fixedPort, startServer, waitUntil } from '../helpers.mjs';
import { httpsLogger, httpsStateSet, httpsStatusRow } from '../../layerholm/lib/http/https-state.js';
import { tempDir } from '../../tools/temp-run.mjs';

/** Path of a test certificate. */
const tlsFile = (/** @type {string} */ name) => path.join(DATA, 'tls', name);
// a key with a password, only for this run
const locked = path.join(tempDir('lh-https-state-'), 'locked-key.pem');
fs.writeFileSync(locked, crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem',
  cipher: 'aes-256-cbc', passphrase: crypto.randomBytes(9).toString('hex') }));

/** Status code over HTTPS, 0 = no answer. @param {number} port @returns {Promise<number>} */
const secureStatus = (port) => new Promise((done) => {
  https.get({ host: '127.0.0.1', port, path: '/health', rejectUnauthorized: false, agent: false }, (res) => { res.resume(); done(res.statusCode ?? 0); })
    .on('error', () => done(0));
});

/** An admin on the fresh app. @param {string} origin */
async function admin(origin) {
  const call = client(origin);
  assert.equal((await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') })).status, 200);
  return call;
}
/** The status page line of HTTPS. @param {Function} call */
const httpsLine = async (call) => (await call('GET', 'status')).body.items.find((/** @type {any} */ i) => i.name === 'HTTPS (eigenes Zertifikat)');

/**
 * Start the app with these files, then look at the status page line, the event log and http.
 * @param {string} cert
 * @param {string} key
 * @param {(v: { port: number, row: any, log: string[] }) => Promise<void>|void} body
 */
async function withHttps(cert, key, body) {
  const port = await fixedPort();
  const s = await startServer({ env: { HTTPS_PORT: String(port), TLS_CERT: cert, TLS_KEY: key } });
  try {
    assert.equal((await fetch(`${s.H}/health`)).status, 200, 'http runs in every case');
    const call = await admin(s.H);
    const row = await httpsLine(call);
    const log = (await call('GET', 'log?limit=200')).body.items.filter((/** @type {any} */ i) => i.area === 'HTTPS').map((/** @type {any} */ i) => i.text);
    await body({ port, row, log });
  } finally { await s.stop(); }
}

test('fitting certificate: HTTPS answers, the status page shows the end of the certificate, the event log stays empty', async () => {
  await withHttps(tlsFile('c.pem'), tlsFile('k.pem'), async ({ port, row, log }) => {
    assert.ok(await waitUntil(async () => (await secureStatus(port)) === 200));
    assert.equal(row.state, 'ok');
    assert.match(row.text, new RegExp(`^Port ${port}, Zertifikat gültig bis \\d\\d\\.\\d\\d\\.\\d{4}$`));
    assert.deepEqual(log, []);
  });
});

/** The sentences of a pair that does not fit and of a key with a password, with what to do. */
const MISMATCH = 'Zertifikat und Schlüssel passen nicht zusammen. Nimm den Schlüssel, der zu diesem Zertifikat gehört, und starte Layerholm neu.';
const LOCKED = 'Der Schlüssel ist mit einem Passwort geschützt. Layerholm braucht ihn ohne Passwort. '
  + 'Speichere ihn ohne Passwort und starte Layerholm neu.';
/** A text as the pattern that finds it. @param {string} text @returns {string} */
const literal = (text) => text.replace(/[.]/g, '\\.');

for (const [label, cert, key, said] of [
  ['certificate file is gone', tlsFile('not-there.pem'), tlsFile('k.pem'), /nicht gestartet, die App läuft über http weiter\. Datei fehlt: .*not-there\.pem$/],
  ['key does not fit', tlsFile('c.pem'), tlsFile('k2.pem'), new RegExp(`die App läuft über http weiter\\. ${literal(MISMATCH)} · .*k2\\.pem$`)],
  ['key has a password', tlsFile('c.pem'), locked, new RegExp(`${literal(LOCKED)} · `)],
  ['certificate has run out', tlsFile('expired.pem'), tlsFile('expired-key.pem'), /Zertifikat seit 01\.01\.2021 abgelaufen, der Browser warnt/],
]) {
  test(`${label}: http goes on, status page and event log say why`, async () => {
    await withHttps(String(cert), String(key), ({ row, log }) => {
      assert.equal(row.state, 'error');
      assert.match(row.text, /** @type {RegExp} */ (said));
      assert.equal(log.length, 1, log.join('|'));
      assert.match(log[0], /** @type {RegExp} */ (said));
    });
  });
}

test('the status of everyone but admins names no file of the computer', async () => {
  const s = await startServer({ env: { HTTPS_PORT: String(await fixedPort()), TLS_CERT: tlsFile('c.pem'), TLS_KEY: tlsFile('k2.pem') } });
  try {
    const call = await admin(s.H), password = crypto.randomBytes(9).toString('hex');
    assert.equal((await call('POST', 'users', { name: 'mate', password, role: 'view' })).status, 201);
    assert.equal((await call('POST', 'auth/login', { name: 'mate', password }, 'mate')).status, 200);
    const row = (await call('GET', 'status', undefined, 'mate')).body.items.find((/** @type {any} */ i) => i.name === 'HTTPS (eigenes Zertifikat)');
    assert.equal(row.text, `nicht gestartet, die App läuft über http weiter. ${MISMATCH}`);
  } finally { await s.stop(); }
});

test('the same warning goes into the event log once a day, also after a restart', async () => {
  let s = await startServer({ env: { HTTPS_PORT: String(await fixedPort()), TLS_CERT: tlsFile('expired.pem'), TLS_KEY: tlsFile('expired-key.pem') } });
  try {
    const call = await admin(s.H);
    s = await s.restartServer();
    const lines = (await call('GET', 'log?limit=200')).body.items.filter((/** @type {any} */ i) => i.area === 'HTTPS');
    assert.equal(lines.length, 1, lines.map((/** @type {any} */ i) => i.text).join('|'));
  } finally { await s.stop(); }
});

test('after a day, and for another warning, the event log gets a line again', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE app_log (ts TEXT, level TEXT, area TEXT, text TEXT)');
  const add = db.prepare('INSERT INTO app_log (ts, level, area, text) VALUES (?, ?, ?, ?)');
  add.run(new Date(Date.now() - 25 * 3600000).toISOString(), 'warn', 'HTTPS', 'old');
  /** @type {string[]} */
  const written = [];
  const log = httpsLogger(db, (level, area, text) => { written.push(text); add.run(new Date().toISOString(), level, area, text); });
  for (const text of ['old', 'old', 'other']) log(text);
  assert.deepEqual(written, ['old', 'other']);
});

test('a port taken by another program is named', async () => {
  const other = net.createServer();
  const port = await fixedPort();
  await new Promise((done) => other.listen(port, '127.0.0.1', () => done(undefined)));
  const s = await startServer({ env: { HTTPS_PORT: String(port), TLS_CERT: tlsFile('c.pem'), TLS_KEY: tlsFile('k.pem'), HOST: '127.0.0.1' } });
  try {
    const call = await admin(s.H);
    assert.ok(await waitUntil(async () => (await httpsLine(call))?.state === 'error'));
  } finally { await s.stop(); other.close(); }
});

test('without HTTPS there is no line on the status page', async () => {
  const s = await startServer();
  try {
    assert.equal(await httpsLine(await admin(s.H)), undefined);
  } finally { await s.stop(); }
});

test('status line: warning shortly before the end and for renewed files that cannot be read', () => {
  const now = Date.parse('2026-12-27T12:00:00Z'), days = (/** @type {number} */ n) => now + n * 86400000;
  httpsStateSet({ port: 8443, notAfter: days(13) });
  assert.equal(httpsStatusRow(now)?.[0], 'warn');
  httpsStateSet({ port: 8443, notAfter: days(15) });
  assert.equal(httpsStatusRow(now)?.[0], 'ok');
  httpsStateSet({ port: 8443, notAfter: days(90), stale: 'keine Leserechte: x.pem' });
  assert.deepEqual([httpsStatusRow(now)?.[0], /Das alte Zertifikat gilt bis .*keine Leserechte: x\.pem/.test(String(httpsStatusRow(now)?.[1]))], ['warn', true]);
  httpsStateSet(null);
  assert.equal(httpsStatusRow(now), null);
});

