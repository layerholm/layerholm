// Shared helper (not a test): two self-signed test certificates from tests/data/tls – REAL plays the printer,
// FALSE another device on the network. Used by drucker-zertifikat.test and ftps-datenkanal.test.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TLS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'tls');
/** Load key and certificate. @param {string} k @param {string} c @returns {{ key: Buffer, cert: Buffer }} */
const pair = (k, c) => ({ key: fs.readFileSync(path.join(TLS_DIR, k)), cert: fs.readFileSync(path.join(TLS_DIR, c)) });
export const REAL = pair('k.pem', 'c.pem');
export const WRONG = pair('k2.pem', 'c2.pem');
export const VALID = pair('k3.pem', 'c3.pem'); // with address 127.0.0.1 in the certificate: can be entered as trusted (setDefaultCACertificates)
