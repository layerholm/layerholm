// Migration: download everything in one file and import it into another installation
// (e.g. from the test installation to permanent operation, from a Raspberry Pi to Docker, from Windows to Proxmox).
//
// Download:  GET  /api/migration/export[?only=db]  (Admin)  → layerholm-migration-YYYY-MM-DD.tar (up to R32 'layerholm-umzug-...')
//   Contents: layerholm.db (accounts, settings, stock, prints ...) + folders library, archive, queue, photos, purchase-receipts, wish-photos, quarantine
//   A plain tar - can be opened with 7-Zip or `tar -xf` if needed. Format and reader: lib/core/package-info.js
//   (the nightly backup and the complete backup use the same format).
// Import:          POST /api/migration/import  (admin - or without login as long as no account exists yet)
//   accepts the migration package (.tar) or a single database backup (.db).
//   Database: tables are replaced (as when restoring a backup; the previous state is
//   backed up first). Files: placed into the folders, replacing files of the same name.
// Restore from a backup on the NAS (same rule: admin - or without an account on a fresh installation):
//   POST /api/migration/nas/list        { target, user, pass, domain } or { stored: true } (admin only: credentials of the NAS copy)
//   POST /api/migration/nas/restore     { ...credentials, name, kind (the nightly, complete or media kind), save } → 202 { token }
//   (media kind = media package layerholm-media-...tar, formerly 'layerholm-medien-...tar': photos and clips only, database stays unchanged)
//   GET  /api/migration/nas/state?token=…  progress (without login only with the key from restore - after
//   the import, accounts exist, but the browser is not logged in yet)
import fs from 'node:fs';
import { errorText, sameConstantTime, plural } from '../util/util.js';
import path from 'node:path';
import crypto from 'node:crypto';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  MIGRATION_FOLDER, packageFilesFor, NIGHT_RE, COMPLETE_RE, COMPLETE_SUBFOLDER, MEDIA_RE, collectFiles, writePackage, packageOutput, createPackageImport,
} from '../core/package-info.js';
import { createHaCopyRoute, createMigrationHelpers, receiptsHint, passwordOutHead, restoreOptions } from './migration-ha-copy.js';
import { createNetworkTarget, checkAccessInput } from './network-target.js';
import { dateOfName } from '../core/retention.js';
import { DELETE_LIST_FILE } from '../db/delete-list.js';
import { settingSet } from '../core/setting-save.js';
import { mustExist } from '../http/http-error.js';
import { guardSetupWindow } from './setup-window.js';
import { NO_SETUP_CODE } from '../auth/setup-code.js';
import { mirroredId } from '../util/device-id.js';
import { fieldAliasBegin } from '../http/field-aliases.js';
import { wordNew } from './old-words.js';

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024 * 1024; // 50 GB
// an import needs about twice the file size in space (package + unpacked files) plus some reserve
const RESERVE_BYTES = 200 * 1024 * 1024;
const TOKEN_BYTES = 16;
const UPLOAD_IDLE_MS = 120000;  // how long nothing may arrive during an upload (connection lost) before it is aborted
const TMP_TOKEN_CHARS = 8;      // this many characters of the token in the name of the temporary file
// Kinds of backups on the NAS and their name pattern. The media kind = photos and clips only (no database): restoring
// puts back only these files - useful after restoring a nightly backup (which no longer contains photos)
/** @type {Record<string, RegExp>} */
const NAS_KINDS = { night: NIGHT_RE, complete: COMPLETE_RE, media: MEDIA_RE };
/**
 * The kind of a backup on the NAS from a request (old or new word; unknown = night).
 * @param {unknown} value kind from the request
 * @returns {string} night, media or complete
 */
function nasKind(value) {
  const kind = wordNew('kinds', value);
  return Object.hasOwn(NAS_KINDS, kind) ? kind : 'night';
}
/**
 * Single files in the migration package: own graphics and delete list; the gate capsules with their key only for an encrypted package (bt10-09).
 * A database-only package carries the delete list alone.
 * @param {boolean} onlyDatabase migration with database only
 * @param {unknown} encrypted key of the packages or null
 * @returns {string[]}
 */
const migrationSingleFiles = (onlyDatabase, encrypted) => (onlyDatabase ? [DELETE_LIST_FILE] : packageFilesFor(encrypted));

/**
 * Pass-through stream that counts the bytes and aborts with an error as soon as there are more than `limit`.
 * @param {number} limit at most this many bytes
 * @param {(size: number) => Error} makeError error for the size reached
 * @returns {Transform}
 */
export function countingLimit(limit, makeError) {
  let size = 0;
  return new Transform({
    /**
     * Counts the bytes and passes them through until the limit is exceeded - then the stream aborts with the error.
     * @param {Buffer} chunk data chunk
     * @param {BufferEncoding} _enc encoding (unused)
     * @param {import('node:stream').TransformCallback} done callback
     * @returns {void}
     */
    transform(chunk, _enc, done) {
      size += chunk.length;
      if (size > limit) done(makeError(size));
      else done(null, chunk);
    },
  });
}

/**
 * @typedef {object} MoveDeps
 * @property {import('../core/types.js').Db} db
 * @property {string} DATA_DIR
 * @property {import('../core/types.js').HttpErrorClass} HttpError
 * @property {(res: import('node:http').ServerResponse, status: number, body: any) => void} send
 * @property {{ restoreBackup: (file: string) => { tables: number } }} trash
 * @property {() => number} userCount  number of accounts (0 = fresh installation)
 * @property {string} version
 * @property {() => string} today  date YYYY-MM-DD
 * @property {() => void} [onRestored]  after a successful import
 * @property {() => ({ active: () => import('../auth/encryption.js').KeyMaterial|null,
 *   writeKey: () => import('../auth/encryption.js').KeyMaterial|null }|null|undefined)} [encryption]  key of the backup packages
 * @property {{ require: (req: any) => void, sync: () => string|null }} [setupCode]  set-up code before the first account (lib/auth/setup-code.js)
 */
/**
 * @typedef {object} NasJob Restore from a NAS backup (runs in the background)
 * @property {string} token
 * @property {'loading'|'restoring'|'done'|'error'} phase
 * @property {string} name
 * @property {number} total size of the backup
 * @property {string} [tmp] temporary file in the container
 * @property {string} [error]
 * @property {Record<string, any>} [result]
 */

/**
 * Migration: download (tar) and import (tar or .db), restore from a NAS backup.
 * @param {MoveDeps} deps
 * @returns {{ handle: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, parts: string[],
 *   url: URL, me: { role: string } | null) => Promise<boolean> }}
 */
export function createMigration({ db, DATA_DIR, HttpError, send, trash, userCount, version, today, onRestored = () => {}, encryption: encryption = () => null,
  setupCode = NO_SETUP_CODE }) {
  const BACKUP_DIR = path.join(DATA_DIR, 'backups');
  // Credentials (accounts, passwords, API keys ...) and invoices are taken over only by a real migration to a new, empty installation;
  // if accounts already exist (own backup restored, NAS restore), the current ones stay (decision 01.12.)
  const importer = createPackageImport({ db, DATA_DIR, HttpError, trash, today, keepCredentials: () => userCount() > 0, key: () => encryption()?.active() ?? null,
    writeKey: () => encryption()?.writeKey() ?? null });
  const net = createNetworkTarget({ DATA_DIR });
  /** Free space in the data folder in bytes; statfs is not available everywhere, then no space check (Infinity). @returns {number} */
  const freeBytes = () => { try { const s = fs.statfsSync(DATA_DIR); return s.bavail * s.bsize; } catch { return Infinity; } };
  let job = /** @type {NasJob|null} */ (null);

  /**
   * Send the migration package (tar) to the browser; with ?only=db only the database.
   * @param {import('node:http').ServerResponse} res response
   * @param {URL} url request URL
   * @returns {Promise<void>}
   */
  async function exportTar(res, url) {
    const onlyDb = url.searchParams.get('only') === 'db', key = encryption()?.writeKey() ?? null; // unusable key: abort (409) before any file
    const tmp = path.join(BACKUP_DIR, `.migration-${Date.now()}.db`);
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    try {
      // the delete list always travels along: deleted guests and customers stay deleted in the new installation too (lib/db/delete-list.js)
      const files = await collectFiles(DATA_DIR, onlyDb ? [] : MIGRATION_FOLDER, migrationSingleFiles(onlyDb, key));
      const fileName = `layerholm-migration-${today()}${onlyDb ? '-database-only' : ''}.tar`;
      res.writeHead(200, { 'Content-Type': 'application/x-tar', 'Content-Disposition': `attachment; filename="${fileName}"`, 'Cache-Control': 'no-store' });
      const info = { version, kind: 'migration', ...(onlyDb ? { only: 'database' } : {}), device: mirroredId(db) };
      // encrypted when the backup packages are encrypted (item M); the name stays .tar
      await packageOutput(res, key, (sink) => writePackage(sink, { dbFile: tmp, files, info }));
      res.end();
    } finally { fs.rmSync(tmp, { force: true }); }
  }

  const { onlyAdmin, readJson } = createMigrationHelpers(HttpError);
  // ---------- import (upload) ----------
  /**
   * Write the uploaded file to a temporary file (check size and free space first).
   * @param {import('node:http').IncomingMessage} req request with the file as body
   * @returns {Promise<string>} path of the temporary file
   */
  async function receive(req) {
    const contentLength = Number(req.headers['content-length']) || 0;
    if (contentLength > MAX_UPLOAD_BYTES) throw new HttpError(413, 'Datei zu groß');
    if (contentLength && contentLength * 2 + RESERVE_BYTES > freeBytes()) throw tooLittleSpace();
    // only one upload at a time: each computes its limit from the free space - two simultaneous ones would otherwise fill the disk
    if (receiving) throw new HttpError(409, 'Ein anderes Paket lädt gerade hoch. Warte, bis es fertig ist');
    receiving = true;
    try { return await receiveFile(req); } finally { receiving = false; }
  }
  let receiving = false;
  /**
   * Write the request body to a temporary file; if reception stalls for longer than UPLOAD_IDLE_MS, abort (otherwise
   * a trickling upload would hold the space and the one-upload-at-a-time lock indefinitely).
   * @param {import('node:http').IncomingMessage} req request with the file as body
   * @returns {Promise<string>} path of the temporary file
   */
  async function receiveFile(req) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const tmp = path.join(BACKUP_DIR, `.restore-${Date.now()}`);
    req.setTimeout(UPLOAD_IDLE_MS, () => req.destroy(Object.assign(new Error('Leerlauf beim Hochladen'), { code: 'ETIMEDOUT' })));
    try {
      await pipeline(req, sizeLimit(), fs.createWriteStream(tmp));
    } catch (e) {
      fs.rmSync(tmp, { force: true });
      if (e instanceof HttpError) throw e;
      if (e.code === 'ENOSPC') throw tooLittleSpace();
      console.warn('Umzug: Hochladen abgebrochen –', e.code || errorText(e));
      throw new HttpError(400, 'Hochladen abgebrochen');
    }
    return tmp;
  }
  /** Error on insufficient space (an import needs about twice the file size: temporary file + database) */
  const tooLittleSpace = () => new HttpError(507, 'Zu wenig Speicherplatz für das Einspielen (nötig ist etwa der doppelte Platz der Datei)');
  /**
   * Counts during reception and aborts as soon as the maximum size or the free space (doubled, plus reserve) is exceeded.
   * Content-Length alone is not enough: without that header (chunked) the disk would otherwise fill up.
   * @returns {Transform}
   */
  function sizeLimit() {
    const limit = Math.min(MAX_UPLOAD_BYTES, Math.max(0, (freeBytes() - RESERVE_BYTES) / 2));
    return countingLimit(limit, (size) => (size > MAX_UPLOAD_BYTES ? new HttpError(413, 'Datei zu groß') : tooLittleSpace()));
  }
  /** after each import: follow-up work of the app (errors there do not abort the import) */
  function afterImport(/** @type {{ tables: number, files: number }} */ result) {
    setupCode.sync(); // accounts came with the package: the set-up code is no longer needed
    try { onRestored(); } catch (e) { console.log('Umzug: nach dem Einspielen –', errorText(e)); }
    console.log(`Umzug: eingespielt (${result.tables} ${plural(result.tables, 'Tabelle', 'Tabellen')}, ${result.files} ${plural(result.files, 'Datei', 'Dateien')})`);
  }
  /**
   * Receive and import a backup (.db) or migration package (.tar).
   * @param {import('node:http').IncomingMessage} req
   * @param {() => boolean} [stillAllowed] re-check after reception: an upload that began before setup
   *   must not replace the freshly created database after setup
   * @returns {Promise<any>}
   */
  async function importAny(req, stillAllowed = () => true) {
    const tmp = await receive(req);
    const password = passwordOutHead(req);
    try {
      if (!stillAllowed()) throw new HttpError(409, 'Inzwischen gibt es ein Konto. Anmelden und als Admin einspielen');
      const result = await importer.importFile(tmp, { password, plaintextConfirmed: req.headers['x-plaintext-confirmed'] === '1' });
      afterImport(result);
      return { ok: true, tables: result.tables, files: result.files, users: userCount(), ...receiptsHint(result) };
    } finally { fs.rmSync(tmp, { force: true }); }
  }

  // ---------- restore from a NAS backup ----------
  /**
   * Returns the stored setting (null = none)
   * @param {string} key
   * @returns {any} stored setting (null = none)
   */
  const setting = (key) => {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    try { return row ? JSON.parse(row.value) : null; } catch { return null; /* unreadable counts as not stored */ }
  };
  /**
   * Store a setting as JSON.
   * @param {string} k key
   * @param {any} v value
   * @returns {any} result of run()
   */
  const setSetting = (k, v) => settingSet(db, k, v);
  /** Credentials of the NAS copy (Settings › Backup) @returns {import('../core/types.js').NetworkAccess} */
  function storedAccess() {
    const offsite = setting('offsite') || {};
    if (!offsite.target) throw new HttpError(400, 'Für die NAS-Kopie ist noch kein Ziel eingetragen');
    return {
      target: offsite.target, user: offsite.user || '', domain: offsite.domain || '',
      pass: typeof setting('offsite_pass') === 'string' ? setting('offsite_pass') : '',
    };
  }
  /**
   * Who may? Anyone without an account (fresh installation), otherwise admins only. `local`: own backup folder (BT9c-08, in no share in the HA add-on).
   * @param {import('../core/types.js').JsonBody} body
   * @param {{ role: string } | null} me
   * @param {import('node:http').IncomingMessage & { isExternal?: boolean }} req request
   * @returns {import('../core/types.js').NetworkAccess}
   */
  function nasAccess(body, me, req) {
    const admin = !!me && me.role === 'admin';
    if (!admin && userCount() > 0) onlyAdmin(me); else { guardSetupWindow(req, userCount()); setupCode.require(req); } // no account yet: own network, capped, set-up code (s12d3-3)
    if (admin && body.stored) return storedAccess();
    if (body.local === true) return { target: BACKUP_DIR, user: '', domain: '', pass: '' };
    const access = checkAccessInput(body, { target: '', user: '', domain: '' }, HttpError);
    if (!access.target) throw new HttpError(400, 'Freigabe oder Ordner eintragen');
    return { ...access, pass: typeof body.pass === 'string' ? body.pass : '' };
  }
  /**
   * Own backups in a folder listing (by name pattern), with kind.
   * @param {import('./network-target.js').NetworkEntry[] | null} list
   * @param {RegExp} re
   * @param {string} kind
   */
  const ownBackups = (list, re, kind) => (list || []).filter((e) => !e.dir && re.test(e.name)).map((e) => ({ name: e.name, kind, size: e.size, date: dateOfName(e.name) }));
  /** Backups on the NAS: nightly (at the top of the target) and complete backups (subfolder), newest first */
  async function listNas(/** @type {import('../core/types.js').NetworkAccess} */ access) {
    try {
      const top = await net.list(access);
      if (top === null) throw new HttpError(400, 'Ordner nicht gefunden');
      const full = top.some((e) => e.dir && e.name === COMPLETE_SUBFOLDER) ? await net.list(access, [COMPLETE_SUBFOLDER]) : [];
      const all = [...ownBackups(top, NIGHT_RE, 'night'), ...ownBackups(top, MEDIA_RE, 'media'), ...ownBackups(full, COMPLETE_RE, 'complete')];
      return all.sort((x, y) => String(y.date).localeCompare(String(x.date)));
    } catch (e) { throw e.status ? e : new HttpError(400, e.message); }
  }
  /**
   * Start the import in the background (fetching a large package takes longer than a browser waits).
   * @param {import('../core/types.js').NetworkAccess} access
   * @param {import('../core/types.js').JsonBody} body
   * @returns {{ token: string }}
   */
  function startNasRestore(access, body) {
    if (job && (job.phase === 'loading' || job.phase === 'restoring')) throw new HttpError(409, 'Es wird schon eine Sicherung eingespielt');
    const kind = nasKind(body.kind), name = String(body.name || '');
    if (!NAS_KINDS[kind].test(name)) throw new HttpError(400, 'Unbekannte Sicherung');
    const newJob = /** @type {NasJob} */ ({ token: crypto.randomBytes(TOKEN_BYTES).toString('hex'), phase: 'loading', name, total: 0 });
    job = newJob;
    runNasRestore(newJob, access, kind === 'complete' ? [COMPLETE_SUBFOLDER] : [], !!body.save && body.local !== true, restoreOptions(body))
      .catch((e) => { newJob.phase = 'error'; newJob.error = errorText(e); console.error('Wiederherstellen vom NAS:', errorText(e)); });
    return { token: newJob.token };
  }
  /**
   * Fetch a backup and import it like a migration package.
   * @param {NasJob} nasJob
   * @param {import('../core/types.js').NetworkAccess} access
   * @param {string[]} sub subfolder in the target
   * @param {boolean} save store the credentials afterwards for the NAS copy
   * @param {{ password: string, plaintextConfirmed: boolean }} opt password of an encrypted backup; confirmation of an unencrypted one
   */
  async function runNasRestore(nasJob, access, sub, save, opt) {
    try {
      const entry = mustExist(((await net.list(access, sub)) || []).find((e) => e.name === nasJob.name), 'Sicherung nicht (mehr) auf dem NAS');
      nasJob.total = entry.size;
      if (entry.size * 2 + RESERVE_BYTES > freeBytes()) throw new HttpError(507, 'Zu wenig Speicherplatz im Container (nötig ist etwa der doppelte Platz der Sicherung)');
      fs.mkdirSync(BACKUP_DIR, { recursive: true });
      nasJob.tmp = path.join(BACKUP_DIR, `.nas-${nasJob.token.slice(0, TMP_TOKEN_CHARS)}${path.extname(nasJob.name)}`);
      await net.fetchFile(access, sub, nasJob.name, nasJob.tmp, entry.size); // more than reported aborts, the disk stays free (A9b-06)
      nasJob.phase = 'restoring';
      const result = await importer.importFile(nasJob.tmp, opt);
      if (save) keepAccess(access);
      afterImport(result);
      nasJob.result = { tables: result.tables, files: result.files, users: userCount(), ...(result.media ? { media: true } : {}), ...receiptsHint(result) };
      nasJob.phase = 'done';
    } finally { if (nasJob.tmp) fs.rmSync(nasJob.tmp, { force: true }); }
  }
  /** Adopt the credentials as the NAS copy (the remaining NAS copy settings come from the backup) */
  function keepAccess(/** @type {import('../core/types.js').NetworkAccess} */ access) {
    setSetting('offsite', { ...(setting('offsite') || {}), target: access.target, user: access.user, domain: access.domain });
    if (access.pass) setSetting('offsite_pass', access.pass);
  }
  /**
   * Returns progress - only with a matching key.
   * @param {URL} url
   * @returns {Record<string, any>} progress - only with a matching key
   */
  function nasStatus(url) {
    const token = String(url.searchParams.get('token') || '');
    if (!job || !sameConstantTime(token, job.token)) {
      throw new HttpError(404, 'Kein Wiederherstellen unter diesem Schlüssel');
    }
    let done = job.total;
    if (job.phase === 'loading') { try { done = job.tmp ? fs.statSync(job.tmp).size : 0; } catch { done = 0; } } // file not created yet
    return { phase: job.phase, name: job.name, total: job.total, done, error: job.error || null, result: job.result || null };
  }

  /**
   * /api/migration/nas/…
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {string} action
   * @param {URL} url
   * @param {{ role: string } | null} me
   * @param {(req: import('node:http').IncomingMessage) => Promise<any>} readJson
   * @returns {Promise<boolean>}
   */
  async function nasRoutes(req, res, action, url, me, readJson) {
    if (action === 'state' && req.method === 'GET') { send(res, 200, nasStatus(url)); return true; }
    if (req.method !== 'POST' || !['list', 'restore'].includes(action)) return false;
    const body = await readJson(req);
    const access = nasAccess(body, me, req);
    if (action === 'list') send(res, 200, await listNas(access));
    else send(res, 202, startNasRestore(access, body));
    return true;
  }
  const haCopy = createHaCopyRoute({ DATA_DIR, HttpError, send, userCount, importer, afterImport, readJson, onlyAdmin, setupCode });
  /**
   * Handle routes under /api/migration/....
   * @param {import('node:http').IncomingMessage} req request
   * @param {import('node:http').ServerResponse} res response
   * @param {string[]} parts path parts after /api/
   * @param {URL} url request URL
   * @param {{ role: string } | null} me logged-in user
   * @returns {Promise<boolean>} true = request answered
   */
  async function handle(req, res, parts, url, me) {
    if (parts[0] !== 'migration') return false;
    const admin = me && me.role === 'admin'; if (admin) fieldAliasBegin(req, String(req.method), parts, url); // old names: admin only
    if (parts[1] === 'nas') return nasRoutes(req, res, parts[2] || '', url, me, readJson);
    if (parts[1] === 'export' && req.method === 'GET') { if (!admin) onlyAdmin(me); await exportTar(res, url); return true; }
    if (parts[1] === 'ha-copy') return haCopy(req, res, me);
    if (parts[1] === 'import' && req.method === 'POST') {
      if (!admin && userCount() > 0) onlyAdmin(me); else if (!admin) setupCode.require(req); // fresh install: only with the set-up code (s12d3-3)
      send(res, 200, await importAny(req, () => admin || userCount() === 0)); return true;
    }
    return false;
  }
  return { handle };
}
