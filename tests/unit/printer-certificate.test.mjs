// Remember the printer certificate (TOFU, lib/printers/printer-certificate.js, owner decision 30.11.): the first connect remembers the
// fingerprint, another device with its own certificate on the same address is disconnected BEFORE anything is sent;
// after forgetting (printer replaced) it is learned anew. Remembered per address and only when connecting via MQTT; FTPS/camera on
// other ports must show the same fingerprint and never learn by themselves. Two self-signed test certificates: tests/data/tls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { REAL, WRONG } from './tls-pairs.mjs';
import fs from 'node:fs';
import path from 'node:path';
import tls from 'node:tls';
import crypto from 'node:crypto';
import { toCheck, certificateFolderSet, certificateForgotten, certificateReporterSet, CERTIFICATE_ERROR, CERTIFICATE_UNKNOWN,
  CERTIFICATE_BROKEN } from '../../layerholm/lib/printers/printer-certificate.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { waitUntil } from '../helpers.mjs';


/**
 * TLS server that collects everything received.
 * @param {{ key: Buffer, cert: Buffer }} pair
 * @param {number} [port] 0 = free
 * @returns {Promise<{ port: number, receivedBuffers: Buffer[], idle: () => Promise<boolean>, shut: () => Promise<void> }>}
 */
async function server(pair, port = 0) {
  /** @type {Buffer[]} */
  const received = [];
  const srv = tls.createServer(pair, (s) => { s.on('data', (d) => received.push(d)); s.on('error', () => {}); });
  await new Promise((r) => srv.listen(port, '127.0.0.1', () => r(undefined)));
  /** Every connection has ended: what the other side sent has arrived. */
  /** Wait until no connection is left. @returns {Promise<boolean>} */
  const idle = () => waitUntil(() => new Promise((r) => srv.getConnections((_e, n) => r(n === 0))));
  /** @returns {Promise<unknown>} */
  const shut = () => new Promise((r) => srv.close(() => r(undefined)));
  return { port: /** @type {import('node:net').AddressInfo} */ (srv.address()).port, receivedBuffers: received, idle, shut };
}

/**
 * Connect like the app: first check, then send the "access code".
 * @param {number} port
 * @param {boolean} [learn] like the MQTT connection (true) or FTPS/camera (false)
 * @returns {Promise<string>} 'sent' or the error message
 */
function connect(port, learn = true) {
  return new Promise((resolve) => {
    const s = tls.connect({ host: '127.0.0.1', port, rejectUnauthorized: false });
    toCheck(s, '127.0.0.1', port, () => { s.write('CODE-12345678', () => { s.end(); resolve('sent'); }); }, learn);
    s.on('error', (e) => resolve(e.message));
  });
}

test('erstes Verbinden merkt, gleiches Zertifikat geht, fremdes wird vor dem Senden getrennt, nach Vergessen neu gelernt', async () => {
  const dir = tempDir('zert-');
  certificateFolderSet(dir);
  const real = await server(REAL);
  assert.equal(await connect(real.port), 'sent');
  assert.ok(fs.readFileSync(path.join(dir, 'printer-certificates.json'), 'utf8').includes('"127.0.0.1"'), 'gemerkt je Adresse');
  assert.equal(await connect(real.port), 'sent', 'same certificate');
  await real.shut();

  const wrong = await server(WRONG, real.port); // another device on the same address
  assert.equal(await connect(wrong.port), CERTIFICATE_ERROR);
  assert.ok(await wrong.idle(), 'Verbindung beendet');
  assert.ok(!Buffer.concat(wrong.receivedBuffers).includes('CODE'), 'Zugangscode nicht gesendet');

  certificateFolderSet(dir); // restart: read from the file
  assert.equal(await connect(wrong.port), CERTIFICATE_ERROR, 'auch nach dem Neustart');
  certificateForgotten('127.0.0.1'); // printer replaced (IP/serial number/code changed)
  assert.equal(await connect(wrong.port), 'sent', 'learned again');
  await wrong.shut();
});

test('je Drucker statt je Port: fremdes Zertifikat auf dem FTPS-/Kamera-Port wird nicht gelernt', async () => {
  const dir = tempDir('zert-');
  certificateFolderSet(dir);
  const mqtt = await server(REAL);
  assert.equal(await connect(mqtt.port, false), CERTIFICATE_UNKNOWN, 'FTPS vor dem ersten MQTT-Verbinden: nichts lernen, nichts senden');
  assert.equal(await connect(mqtt.port), 'sent', 'MQTT learns');
  const foreign = await server(WRONG); // attacker on a port never used before on the same address
  assert.equal(await connect(foreign.port, false), CERTIFICATE_ERROR);
  assert.ok(await foreign.idle(), 'Verbindung beendet');
  assert.ok(!Buffer.concat(foreign.receivedBuffers).includes('CODE'), 'Zugangscode nicht gesendet');
  const ftps = await server(REAL); // real printer, other service, same device certificate
  assert.equal(await connect(ftps.port, false), 'sent');
  await mqtt.shut(); await foreign.shut(); await ftps.shut();
});

test('alte Datei je Adresse:Port wird übernommen, der MQTT-Eintrag hat Vorrang', async () => {
  const dir = tempDir('zert-');
  const realFp = new crypto.X509Certificate(REAL.cert).fingerprint256;
  fs.writeFileSync(path.join(dir, 'printer-certificates.json'), JSON.stringify({ '127.0.0.1:990': { fp: 'AA', at: 'x' },
    '127.0.0.1:8883': { fp: realFp, at: 'y' }, '127.0.0.1:6000': { fp: 'CC', at: 'z' },
    '192.168.1.5:990': { fp: 'AA', at: 'x' }, '192.168.1.5:8883': { fp: 'BB', at: 'y' } }));
  certificateFolderSet(dir);
  const real = await server(REAL);
  assert.equal(await connect(real.port, false), 'sent', 'fingerprint of the old MQTT entry applies to all ports');
  await real.shut();
  certificateForgotten('10.0.0.1'); // reads the file, changes nothing
  certificateForgotten('192.168.1.5');
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(dir, 'printer-certificates.json'), 'utf8'))), ['127.0.0.1'], 'Adresse samt aller alten Ports vergessen');
});

/**
 * Damaged list: a foreign certificate is not learned, the code is not sent, the damage is reported.
 * @param {string} dir Folder of the list
 * @param {string} file List
 * @param {string[]} messages collected messages
 * @returns {Promise<void>}
 */
async function brokenListLearnsNot(dir, file, messages) {
  fs.writeFileSync(file, '{kaputt');
  certificateFolderSet(dir);
  const foreign = await server(WRONG);
  assert.equal(await connect(foreign.port), CERTIFICATE_BROKEN, 'nicht neu gelernt, obwohl MQTT');
  assert.ok(!Buffer.concat(foreign.receivedBuffers).includes('CODE'));
  assert.ok(messages.some((t) => t.includes('beschädigt')), 'reported');
  await foreign.shut();
}

/**
 * After a fresh list it is learned; if the main file is broken afterwards, the previous version takes over (without the entry).
 * @param {string} dir Folder of the list
 * @param {string} file List
 * @returns {Promise<any>} the real fake printer (still open)
 */
async function previousVersionJumpsIn(dir, file) {
  certificateForgotten('127.0.0.1'); // printer settings saved → list fresh
  const real = await server(REAL);
  assert.equal(await connect(real.port), 'sent', 'learned afterwards');
  certificateForgotten('10.9.9.9'); certificateForgotten('127.0.0.1'); // writes twice → .before no longer has the learned state
  assert.equal(await connect(real.port), 'sent');
  fs.writeFileSync(file, '{kaputt');
  certificateFolderSet(dir); // restart: main file broken, previous version readable
  assert.equal(await connect(real.port, false), CERTIFICATE_UNKNOWN, 'vorige Fassung ohne Eintrag: nichts gelernt (FTPS lernt nie)');
  return real;
}

test('im Zweifel gesperrt: beschädigte Liste lernt nicht, vorige Fassung springt ein, Abweichung wird gemeldet', async () => {
  const dir = tempDir('zert-');
  const file = path.join(dir, 'printer-certificates.json');
  /** @type {string[]} */
  const messages = [];
  certificateReporterSet((t) => messages.push(t));
  await brokenListLearnsNot(dir, file, messages);
  const real = await previousVersionJumpsIn(dir, file);
  const foreign2 = await server(WRONG);
  assert.equal(await connect(real.port), 'sent');
  assert.equal(await connect(foreign2.port, false), CERTIFICATE_ERROR);
  assert.ok(messages.some((t) => t.includes('weicht vom gemerkten ab')), 'Abweichung gemeldet');
  await real.shut(); await foreign2.shut();
  certificateReporterSet(() => {});
});

/**
 * Write the list from outside (like a restore), with the fingerprint of the given certificate for 127.0.0.1.
 * @param {string} file List
 * @param {{ cert: Buffer }} pair Certificate whose fingerprint should be remembered
 * @param {string} at Point in time (other length → other file size)
 * @returns {void}
 */
function fromOutside(file, pair, at) {
  const fp = new crypto.X509Certificate(pair.cert).fingerprint256;
  fs.writeFileSync(file, JSON.stringify({ '127.0.0.1': { fp, at, learn_port: 8883 } }));
}

test('Neueinlesen: geänderte Liste gilt ohne Neustart, unlesbare oder gelöschte lässt die bisherige stehen', async (t) => {
  const dir = tempDir('zert-');
  const file = path.join(dir, 'printer-certificates.json');
  certificateFolderSet(dir);
  const real = await server(REAL), wrong = await server(WRONG);
  t.after(async () => { await real.shut(); await wrong.shut(); }); // also when a check fails (otherwise the run hangs)
  assert.equal(await connect(real.port), 'sent', 'learned');
  fromOutside(file, WRONG, 'from-outside');
  assert.equal(await connect(real.port), CERTIFICATE_ERROR, 'geänderte Liste eingelesen: gemerkt ist jetzt das andere Zertifikat');
  assert.equal(await connect(wrong.port, false), 'sent', 'and its fingerprint applies');
  fs.writeFileSync(file, '{halb geschrieben');
  assert.equal(await connect(real.port), CERTIFICATE_ERROR, 'unlesbar: bisherige Liste bleibt, keine leere Liste, nichts gelernt');
  fs.rmSync(file);
  assert.equal(await connect(real.port), CERTIFICATE_ERROR, 'gelöscht: bisherige Liste bleibt, nichts neu gelernt');
  assert.equal(await connect(wrong.port, false), 'sent');
});

test('Neueinlesen: „kaputt“ bleibt, bis eine lesbare Liste da ist', async (t) => {
  const dir = tempDir('zert-');
  const file = path.join(dir, 'printer-certificates.json');
  fs.writeFileSync(file, '{kaputt');
  certificateFolderSet(dir);
  const real = await server(REAL);
  t.after(() => real.shut());
  assert.equal(await connect(real.port), CERTIFICATE_BROKEN, 'beim Start kaputt: nicht verbunden, nicht gelernt');
  fs.writeFileSync(file, '{immer noch kaputt');
  assert.equal(await connect(real.port), CERTIFICATE_BROKEN, 'geändert, aber unlesbar: bleibt kaputt');
  fromOutside(file, REAL, 'readable');
  assert.equal(await connect(real.port, false), 'sent', 'readable list read in: broken is over, fingerprint from the file applies');
});
