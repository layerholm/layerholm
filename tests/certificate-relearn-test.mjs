// Relearn the printer certificate (TOFU, owner decision 30.11.; audit run 7, J7-2): if IP, serial number or access code
// of a printer are changed, the app forgets the remembered fingerprint of the old and the new address (lib/printers/printer-connections.js
// savePrinterConfig → certificateForgotten); other printers and other changes leave it alone. The unit test
// printer-certificate calls certificateForgotten directly and does not see this wiring.
// Addresses from the documentation network 192.0.2.0/24, printer switched off (no connection attempt). Call: node tests/certificate-relearn-test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ok, startServer, client } from './helpers.mjs';

const PW = crypto.randomBytes(9).toString('hex');
const A = '192.0.2.10', B = '192.0.2.20', OTHER = '192.0.2.30';
const SERIES1 = '01P00A12345678', SERIES2 = '01P00A87654321';
const MQTT_PORT = 8883;
const s = await startServer();
const call = client(s.H);

/**
 * Remembered addresses in data/printer-certificates.json.
 * @returns {string[]}
 */
function remembered() {
  const file = path.join(s.data, 'printer-certificates.json');
  return fs.existsSync(file) ? Object.keys(JSON.parse(fs.readFileSync(file, 'utf8'))).sort() : [];
}

/**
 * Write remembered certificates for these addresses into the file without a restart: the app rereads the file on change
 * (lib/printers/printer-certificate.js). Without the reread it would write its old list back on saving and the checks would fail.
 * @param {string[]} addresses
 * @returns {void}
 */
function fileWith(addresses) {
  const entries = Object.fromEntries(addresses.map((a) => [a, { fp: crypto.createHash('sha256').update(a).digest('hex'), at: '2026-12-01', learn_port: MQTT_PORT }]));
  fs.writeFileSync(path.join(s.data, 'printer-certificates.json'), JSON.stringify(entries));
}

/**
 * Save the printer connection (main printer, Bambu, switched off).
 * @param {Record<string, any>} fields
 * @returns {Promise<number>} HTTP status
 */
async function save(fields) {
  return (await call('PUT', 'printer/config', { iface: 'bambu', enabled: false, ...fields })).status;
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  ok(await save({ ip: A, serial: SERIES1, code: 'abcd1234' }) === 200, 'Drucker eingetragen');
  const typo = await call('PUT', 'printer/config', { iface: 'bambu', enabled: false, ip: '999.999.1.1' });
  ok(typo.status === 400 && /IP-Adresse ungültig/.test(typo.body.error), `Zahlen ohne gültige IP-Adresse gleich abgelehnt (${typo.status})`);
  ok((await call('PUT', 'printer/config', { iface: 'moonraker', enabled: false, ip: 'http://999.999.1.1:7125' })).status === 400, 'auch mit http und Port');

  fileWith([A, OTHER]);
  ok(await save({ ip: A, serial: SERIES1, model: 'X1C' }) === 200 && remembered().join() === [A, OTHER].join(),
    `andere Änderung (Modell, Code leer = unverändert): Zertifikat bleibt (${remembered()})`);
  ok(await save({ ip: A, serial: SERIES2 }) === 200 && remembered().join() === OTHER, `Seriennummer geändert: Zertifikat vergessen (${remembered()})`);

  fileWith([A, B, OTHER]);
  ok(await save({ ip: B, serial: SERIES2 }) === 200 && remembered().join() === OTHER,
    `IP geändert: Zertifikat der alten und der neuen Adresse vergessen, fremdes bleibt (${remembered()})`);

  fileWith([B, OTHER]);
  ok(await save({ ip: B, serial: SERIES2, code: 'wxyz9876' }) === 200 && remembered().join() === OTHER, `Zugangscode geändert: Zertifikat vergessen (${remembered()})`);
} catch (err) {
  ok(false, `Abbruch: ${err.message}`);
} finally {
  s.stop();
}
