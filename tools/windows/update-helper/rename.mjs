// Renaming on Windows: it is refused while another program has the file or folder open, if only for a moment (the app reading status.json, a virus
// scanner). So it is tried again for a while, instead of ending an update over it.
import fs from 'node:fs';

const TRIES = 50;
const WAIT_MS = 100;
/** What Windows answers while something is open */
const IN_USE = new Set(['EPERM', 'EACCES', 'EBUSY']);

/** Wait without giving up the thread: the caller works step by step. @param {number} ms @returns {void} */
const pause = (ms) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

/**
 * Rename, and wait up to five seconds for a program that has it open.
 * @param {string} from
 * @param {string} to is replaced, if it is a file
 * @returns {void}
 * @throws {Error} still in use, or another reason
 */
export function rename(from, to) {
  for (let left = TRIES; ; left--) {
    try { fs.renameSync(from, to); return; } catch (e) {
      if (left <= 1 || !IN_USE.has(/** @type {NodeJS.ErrnoException} */ (e).code || '')) throw e;
    }
    pause(WAIT_MS);
  }
}
