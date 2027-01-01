// A crash or power failure in the middle of encrypting a "state before" leaves the readable database beside the half encrypted file.
import fs from 'node:fs';
import path from 'node:path';
import { isEncrypted } from '../auth/encryption.js';

/** End of the name while a state is being encrypted (beforeEncrypt in package-info.js) */
export const ENCRYPTING = '.enc.tmp';

/** Names of the half encrypted files; without a folder there are none (what is wrong with it shows when the state is saved). @param {string} dir @returns {string[]} */
function halfFiles(dir) {
  try { return fs.readdirSync(dir).filter((name) => name.endsWith(ENCRYPTING)); } catch { /* no folder */ }
  return [];
}

/**
 * Remove the half encrypted files and the readable states they were made from. What a state was meant for had not begun, so the database is
 * still the same and nothing is lost. Only at the start, when nothing is being encrypted.
 * @param {string} backupDir backup folder
 * @param {string[]} marks ends of the marker files beside a state
 * @returns {void}
 */
export function encryptLeftoversRemove(backupDir, marks) {
  for (const name of halfFiles(backupDir)) {
    const half = path.join(backupDir, name), state = half.slice(0, -ENCRYPTING.length);
    const readable = fs.existsSync(state) && !isEncrypted(state) ? ['', ...marks].map((end) => `${state}${end}`) : [];
    for (const file of [...readable, half]) fs.rmSync(file, { force: true }); // the half file last: a second crash finds the pair again
  }
}
