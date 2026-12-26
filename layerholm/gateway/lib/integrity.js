// Integrity of the program files (data breach): the gateway forms a SHA-256 over its own program files (server.js, lib/**, public/**, legacy/**) and tells it to the app
// in every answer on /sync/events. The app remembers the value per gateway version and reports if it changes without a version change.
// It is formed at start and after that at most once per hour (no timer, the check runs on the next answer). Limit: a gateway that itself
// lies also reports the wrong value; the value shows changes on disk, not a break-in into the running process.
// A second value without legacy/ goes to apps from before 24.12.2026: they compare it with what they remember for this gateway version.
// Entry point: programHash(folder) → hex; createIntegrity({ folder, nowSec }) → { value }.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const NEW_TO_SEC = 3600;
/** Folders that belong to the program (next to server.js) */
const FOLDER = ['lib', 'public', 'legacy'];
/** The folders of the check value up to 24.12.2026 (field "integrity" of the answer, for an older app) */
export const FOLDER_BEFORE_LEGACY = ['lib', 'public'];

/**
 * All files of a folder (recursively) as relative paths with "/".
 * @param {string} root
 * @param {string} rel
 * @returns {string[]}
 */
function filesIn(root, rel) {
  /** @type {string[]} */
  const out = [];
  for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
    const r = `${rel}/${e.name}`;
    if (e.isDirectory()) out.push(...filesIn(root, r));
    else if (e.isFile()) out.push(r);
  }
  return out;
}

/**
 * SHA-256 over server.js and the given folders of the program folder: per file path and content, in fixed order (line endings count).
 * @param {string} folder Program folder of the gateway
 * @param {string[]} [folders] folders next to server.js (default: lib, public, legacy)
 * @returns {string} 64 hex characters
 */
export function programHash(folder, folders = FOLDER) {
  const all = ['server.js', ...folders.flatMap((o) => (fs.existsSync(path.join(folder, o)) ? filesIn(folder, o) : []))].sort();
  const h = crypto.createHash('sha256');
  for (const rel of all) {
    h.update(`${rel}\0`);
    h.update(crypto.createHash('sha256').update(fs.readFileSync(path.join(folder, rel))).digest());
  }
  return h.digest('hex');
}

/**
 * Form the value at start and renew it at most hourly.
 * @param {{ folder: string, nowSec: () => number, hash?: (folder: string) => string }} ctx hash: for tests
 * @returns {{ value: () => string|null }} null if the value cannot be formed (the app then reports nothing)
 */
export function createIntegrity({ folder, nowSec, hash = programHash }) {
  /** @type {string|null} */
  let current = null;
  let computedSec = -Infinity;
  /** Form it anew; a read error (file vanished) leaves the old value. */
  const form = () => {
    computedSec = nowSec();
    try { current = hash(folder); } catch { current = null; }
  };
  form();
  return {
    /** Value; after one hour it is formed anew. */
    value() {
      if (nowSec() - computedSec >= NEW_TO_SEC) form();
      return current;
    },
  };
}
