// Device ID (audit run 9, BT9b-01/BT9c-01): a random ID kept as a file in the data folder. Unlike installation_id
// (a setting in the database) it does not travel with backups and move packages – so a restore recognizes even after
// several moves that a backup came from another machine (test system from a live backup), and switches off the
// NAS copy before it overwrites the packages of the other machine.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { settingRawSet } from '../core/setting-save.js';

/** File name in the data folder (not in any package folder, so it ends up in no package) */
export const DEVICE_FILE = 'device-id';
/** Setting into which startup mirrors the ID – every backup thus carries the ID of the machine that wrote it */
export const DEVICE_KEY = 'device_id';
/** Length of the ID in bytes (hex is twice as long) */
const ID_BYTE = 8;
const ID_RE = /^[0-9a-f]{16}$/;

/**
 * Read the ID of this machine; if it is missing (or unusable), it is created.
 * @param {string} dataDir data folder
 * @returns {string} 16 hex characters
 */
export function deviceId(dataDir) {
  const file = path.join(dataDir, DEVICE_FILE);
  try {
    const saved = fs.readFileSync(file, 'utf8').trim();
    if (ID_RE.test(saved)) return saved;
  } catch { /* missing – create anew */ }
  const fresh = crypto.randomBytes(ID_BYTE).toString('hex');
  fs.writeFileSync(file, `${fresh}\n`);
  return fresh;
}

/**
 * Mirror the ID into the settings (at startup and after every restore).
 * @param {import('../core/types.js').Db} db
 * @param {string} id device ID
 * @returns {void}
 */
export function deviceMirror(db, id) {
  settingRawSet(db, DEVICE_KEY, JSON.stringify(id));
}

/**
 * ID from the settings (after an import: that of the machine that wrote the backup).
 * @param {import('../core/types.js').Db} db
 * @returns {string|null} ID or null (older backup without an ID)
 */
export function mirroredId(db) {
  const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(DEVICE_KEY);
  try { const v = r ? JSON.parse(String(r.value)) : null; return typeof v === 'string' && ID_RE.test(v) ? v : null; } catch { return null; }
}
