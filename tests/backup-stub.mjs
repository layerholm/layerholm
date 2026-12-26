// Shared stubs for tests of lib/backup/backup.js: in-memory database, no NAS, no printing.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { startServer, client } from './helpers.mjs';

/**
 * Dependencies for createBackup.
 * @param {{ db: any, DATA_DIR: string, BACKUP_DIR: string, getSettings: () => Record<string, any>, today: () => string,
 *   canWrite?: (n: number) => boolean, notify?: (kind: string, key: string, m: any) => Promise<void>,
 *   vacuumInto?: (f: string) => Promise<any>, encryption?: any }} a
 * @returns {Record<string, any>}
 */
export function backupDependencies({ canWrite = () => true, notify = async () => {}, vacuumInto = async (f) => fs.writeFileSync(f, 'db'), ...rest }) {
  const offsite = { access: () => ({ target: '' }), enabled: () => false, usedSpace: async () => null };
  return { ...rest, notify, vacuumInto, HttpError: Error, storage: { canWrite }, offsite, anyPrinting: () => false,
    version: () => 't', listBackups: () => [], checkResult: () => null };
}

/**
 * Read and write settings in the settings table of an in-memory database.
 * @param {{ prepare: (sql: string) => any }} db database with a settings table (key, value)
 * @returns {{ getSettings: () => Record<string, any>, setKey: (k: string, v: unknown) => void }}
 */
export function settingsImStorage(db) {
  /** All settings. @returns {Record<string, any>} */
  const getSettings = () => Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, JSON.parse(r.value)]));
  /** Write one setting. @param {string} k @param {unknown} v @returns {void} */
  const setKey = (k, v) => { db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, JSON.stringify(v)); };
  return { getSettings, setKey };
}

/** Bytes per tar block */
const TAR_BLOCK = 512, TAR_NAME = 100, TAR_SIZE_FROM = 124, TAR_SIZE_UNTIL = 136, OCTAL = 8;
/**
 * Names of the entries of a tar (ustar, without PAX - the test names are short).
 * @param {string} file
 * @returns {string[]}
 */
export function tarEntries(file) {
  const out = [], b = fs.readFileSync(file);
  for (let o = 0; o + TAR_BLOCK <= b.length;) {
    const name = b.subarray(o, o + TAR_NAME).toString().replace(/\0.*$/s, '');
    if (!name) break;
    const size = parseInt(b.subarray(o + TAR_SIZE_FROM, o + TAR_SIZE_UNTIL).toString().replace(/\0/g, '').trim() || '0', OCTAL);
    out.push(name); o += TAR_BLOCK + Math.ceil(size / TAR_BLOCK) * TAR_BLOCK;
  }
  return out;
}

/**
 * Test server with package helpers and a random account password for the encryption tests.
 * @returns {Promise<ReturnType<typeof packageTool> & { s: any, call: any, PW: string, backups: string, makeBackup: () => Promise<void> }>}
 */
export async function backupTestEnvironment() {
  const s = await startServer(), call = client(s.H), backups = path.join(s.data, 'backups');
  const PW = crypto.randomBytes(9).toString('hex');
  /** Create the account "chef", switch on the customer feature, add customer Alpha. @returns {Promise<void>} */
  const create = async () => {
    await call('POST', 'auth/setup', { name: 'chef', password: PW });
    const ui = (await call('GET', 'settings')).body.ui || {};
    await call('PUT', 'settings', { ui: { ...ui, features: { ...ui.features, customers: true } } });
    await call('POST', 'customers', { name: 'Kunde Alpha' });
  };
  return { s, call, PW, backups, makeBackup: create, ...packageTool(call, backups) };
}
/**
 * Helpers for tests against a running test server: read packages, trigger them, restore them, count customers.
 * @param {(m: string, p: string, b?: any) => Promise<any>} call caller from tests/helpers.mjs (client)
 * @param {string} backups backup folder of the test server
 * @returns {{ raw: (name: string) => Buffer, customers: () => Promise<string>, newestFile: () => Promise<string>,
 *   restore: (name: string, password?: string) => Promise<any> }}
 */
export function packageTool(call, backups) {
  return {
    raw: (name) => fs.readFileSync(path.join(backups, name)),
    customers: async () => (await call('GET', 'customers')).body.map((k) => k.name).sort().join('|'),
    newestFile: async () => (await call('POST', 'backups', {})).body[0].name,
    restore: (name, password) => call('POST', `backups/${encodeURIComponent(name)}/restore`, password === undefined ? {} : { password }),
  };
}
