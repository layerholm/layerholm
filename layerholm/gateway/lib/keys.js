// Sync key (32 random bytes, A7) in the file sync-key.json (until R32 E1b: sync-schluessel.json): load, check and create anew.
// Entry: loadKey(file), putKeyOn(file). The key belongs only to this path; the gateway has no
// key of the app (SEC-3). The file gets mode 600 and is never overwritten.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { oldNameOf } from './route-aliases.js';

const KEY_BYTES = 32;
const FILE_MODE = 0o600;
const VERSION_MAX = 1000000;

/**
 * Read and check the key file (format: { "version": number from 1, "key": 64 hex characters };
 * until the English names the field had another name, see gateway/legacy/aliases-p2.tsv).
 * @param {string} file
 * @returns {{ version: number, key: Buffer }}
 * @throws {Error} with an understandable message if the file is missing or wrong (the key is never in the message)
 */
export function loadKey(file) {
  if (!fs.existsSync(file)) throw new Error(`Schlüsseldatei fehlt: ${file} (anlegen mit: node server.js --create-key)`);
  let content;
  try { content = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    throw new Error(`Schlüsseldatei ist kein gültiges JSON: ${file}`, { cause: e });
  }
  // the field is "key"; a file from before has the old field name from the alias table (read for a transition period)
  const { version } = content || {};
  const key = content?.key ?? content?.[oldNameOf('file-key', 'key')];
  if (!Number.isInteger(version) || version < 1 || version > VERSION_MAX) throw new Error('Schlüsseldatei: „version“ fehlt oder ist ungültig.');
  if (typeof key !== 'string' || !/^[0-9a-f]{64}$/.test(key)) {
    throw new Error(`Schlüsseldatei: „key“ muss ${KEY_BYTES} Bytes als 64 Hexzeichen sein.`);
  }
  return { version, key: Buffer.from(key, 'hex') };
}

/**
 * Create a new key and write it to the file. An existing file stays untouched (no silent overwriting).
 * @param {string} file
 * @param {number} [version] Version number (rotation: new file with a higher version)
 * @returns {{ version: number }}
 * @throws {Error} if the file already exists
 */
export function putKeyOn(file, version = 1) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const secret = crypto.randomBytes(KEY_BYTES).toString('hex');
  const content = JSON.stringify({ version, key: secret });
  try { fs.writeFileSync(file, `${content}\n`, { flag: 'wx', mode: FILE_MODE }); } catch (e) {
    if (e.code === 'EEXIST') throw new Error(`Schlüsseldatei gibt es schon: ${file}, nicht überschrieben.`, { cause: e });
    throw e;
  }
  return { version };
}
