// Fault injection for tests (K1c): `node --import=<this file> server.js` makes every write of an encrypted "Stand vorher" (target `*.enc.tmp`) fail with
// ENOSPC (or the code in K1C_FAULT, e.g. EROFS, EACCES), like a full disk: the file is created with a little content (a real disk fills up in the
// middle of a write), the first write then fails. Everything else (database, packages, log) writes normally.
import fs from 'node:fs';
import { Writable } from 'node:stream';

const original = fs.createWriteStream;
/**
 * Stream that fails at its first write with the injected error code.
 * @returns {Writable}
 */
function failingStream() {
  return new Writable({
    /**
     * Every write fails.
     * @param {unknown} _chunk
     * @param {unknown} _encoding
     * @param {(e: Error) => void} done
     * @returns {void}
     */
    write(_chunk, _encoding, done) {
      const code = process.env.K1C_FAULT || 'ENOSPC';
      done(Object.assign(new Error(`${code}: injected write error`), { code }));
    },
  });
}
/**
 * Replacement for fs.createWriteStream: only `*.enc.tmp` targets fail.
 * @param {import('node:fs').PathLike} target
 * @param {any} [options]
 * @returns {import('node:fs').WriteStream|Writable}
 */
function createWriteStream(target, options) {
  if (!String(target).endsWith('.enc.tmp')) return original.call(fs, target, options);
  fs.writeFileSync(target, 'partial');
  return failingStream();
}
fs.createWriteStream = /** @type {typeof fs.createWriteStream} */ (/** @type {unknown} */ (createWriteStream));
