// Guest files in the gateway (M4): upload of a model (3MF/STL) via a temp file with a final rename, checks of size, extension and file header,
// instant scan through clamd (can be switched off), quotas in the database, attaching to a wish, deleting. Entry point: createFiles(ctx).
// A file is "loose" (wish_ref empty) until the wish is submitted; the cleanup removes loose files after 24 hours. A wish has at most one file:
// a new upload replaces the old one (as in the app). The bytes live in <data folder>/files/<id>.bin, temp files in files/tmp/.
// Security: own wishes only, ownership check on every access, random IDs, body only as application/octet-stream, nothing is unpacked (SEC-5), space limit (SEC-13).
import crypto from 'node:crypto';
import fs from 'node:fs';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { checkHead, fileName } from './file-check.js';
import { folderCheck } from './folders.js';
import { checkBytes, countAppend, countBytes, countUpload, withUploadPlace } from './files-quota.js';
import { inTransaction, isPlateFull, newId, writeEvent } from './helpers.js';
import { liftShortDeadlineOn } from './http-helpers.js';
import { RequestError } from './sync.js';
import { emergencyLocked } from './emergency.js';
import { getOwn } from './wish-data.js';
import { GUEST_CHANGEABLE } from './wish-states.js';
import { cutText } from './cut-text.js';

const CONCURRENT_MAX = 4;
const MB = 1048576;
const IDLE_MS = 60000;
const FILE_ID_FORM = /^[0-9a-f]{16}$/;
const MODE_FILE = 0o600;
const MODE_FOLDER = 0o700;
const TEXTS = { 'checking': 'Angekommen, wird geprüft', checked: 'In der Werkstatt angekommen', rejected: 'Abgelehnt' };
const REASON_MAX = 200;

/**
 * Record the finding of the virus check as an event for the app (file or photo).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} accountId
 * @param {string|undefined} signature Name of the finding
 * @param {number} now
 * @returns {void}
 */
export function virusFound(db, accountId, signature, now) {
  const k = db.prepare('SELECT ext_id FROM accounts WHERE id = ?').get(accountId);
  inTransaction(db, () => writeEvent(db, 'file_virus', { account_id: accountId, ext_id: k ? k.ext_id : null, signature: signature || 'unknown' }, now));
}

/**
 * Check a file ID from a path part or field.
 * @param {unknown} v
 * @returns {boolean}
 */
export const fileIdForm = (v) => typeof v === 'string' && FILE_ID_FORM.test(v);

/**
 * What the guest sees of their file: name, size and state in one word ("checking", "checked", "rejected") with a text; no check values, no times.
 * @param {Record<string, any>|undefined} z Row from files
 * @returns {{ id: string, name: string, size: number, status: string, text: string, reason: string|null }|null}
 */
export function fileVisibility(z) {
  if (!z) return null;
  const status = z.app_status === 'checked' ? 'checked' : z.app_status === 'rejected' ? 'rejected' : 'checking';
  const reason = status === 'rejected' && z.app_reason ? cutText(String(z.app_reason).replace(/\p{Cc}+/gu, ' ').trim(), REASON_MAX) : null;
  const text = reason ? `${TEXTS.rejected}: ${reason}` : TEXTS[/** @type {'checking'} */ (status)];
  return { id: String(z.id), name: String(z.original_name), size: Number(z.size), status, text, reason };
}

/**
 * Remove a gateway file from disk (if it is already gone, that is fine).
 * @param {string} path
 * @returns {void}
 */
export function removeBytes(path) {
  fs.rmSync(path, { force: true });
}

/**
 * Create the folder for files and temp files (mode 700).
 * @param {string} folder
 * @returns {void}
 */
function putFolderOn(folder) {
  folderCheck(`${folder}/tmp`);
  fs.mkdirSync(`${folder}/tmp`, { recursive: true, mode: MODE_FOLDER });
}

/**
 * Announced size from Content-Length: a whole number above 0 and at most "max". Without it (chunked) the answer is 411.
 * @param {import('node:http').IncomingMessage} req
 * @param {number} max Bytes
 * @returns {number}
 * @throws {RequestError} 400/411/413
 */
function announced(req, max) {
  const raw = String(req.headers['content-length'] ?? '');
  if (!raw) throw Object.assign(new RequestError(411, 'Die Dateigröße fehlt.'), { closeAfter: true });
  if (!/^\d{1,12}$/.test(raw) || Number(raw) < 1) throw Object.assign(new RequestError(400, 'Die Datei ist leer oder ungültig.'), { closeAfter: true });
  if (Number(raw) > max) throw Object.assign(new RequestError(413, `Die Datei ist zu groß (höchstens ${Math.floor(max / MB)} MB).`), { closeAfter: true });
  return Number(raw);
}

/**
 * Write the body to a temp file while counting the size and computing the SHA-256. Aborts after more than "expected" bytes.
 * @param {import('node:http').IncomingMessage} req
 * @param {string} target Temp file (is created anew)
 * @param {number} expected announced size
 * @param {(n: number) => void} read called with the bytes that arrived, also on abort
 * @returns {Promise<{ size: number, sha256: string }>}
 * @throws {RequestError} 400/507
 */
async function writeTemp(req, target, expected, read) {
  const hash = crypto.createHash('sha256');
  let n = 0;
  const counter = new Transform({
    /** Count bytes, update the hash, abort on too much. */
    transform(block, _encoding, on) {
      n += block.length;
      if (n > expected) { on(new RequestError(400, 'Die Datei ist größer als angekündigt.')); return; }
      hash.update(block);
      on(null, block);
    },
  });
  try {
    await pipeline(req, counter, fs.createWriteStream(target, { flags: 'wx', mode: MODE_FILE }));
  } catch (e) {
    if (e instanceof RequestError) throw e;
    if (/** @type {any} */ (e).code === 'ENOSPC') throw new RequestError(507, 'Dateien sind gerade nicht möglich (Speicher voll).');
    throw new RequestError(400, 'Der Upload wurde abgebrochen.');
  } finally { read(n); }
  if (n !== expected) throw new RequestError(400, 'Der Upload ist unvollständig.');
  return { size: n, sha256: hash.digest('hex') };
}

/**
 * Are files on and has the app been here recently? Otherwise 503 with a clear sentence (concept: no files after 48 hours without a pickup).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ files: boolean, appSilentSec: number }} config
 * @param {number} now Seconds
 * @returns {void}
 * @throws {RequestError} 503
 */
function checkReady(db, config, now) {
  if (!config.files) throw new RequestError(503, 'Dateien sind gerade nicht möglich.');
  const z = db.prepare('SELECT app_last FROM heartbeat WHERE id = 1').get();
  if (!z || z.app_last === null || now - Number(z.app_last) > config.appSilentSec) {
    throw new RequestError(503, 'Die Werkstatt ist gerade nicht erreichbar. Du kannst die Datei später hochladen oder den Wunsch ohne Datei abschicken.');
  }
}

/**
 * Fetch the wish and check that the guest may still change it.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ kid: string }} account
 * @param {string} ref
 * @returns {Record<string, any>}
 * @throws {RequestError} 404/409
 */
function wishCheck(db, account, ref) {
  const w = getOwn(db, account.kid, ref);
  if (!GUEST_CHANGEABLE.includes(w.state)) throw new RequestError(409, 'Der Wunsch ist schon in Arbeit. Schreib der Werkstatt, wenn du eine Datei nachreichen willst.');
  return w;
}

/**
 * With the strict check the gateway accepts nothing that clamd cannot check (D5): 413 with a clear text.
 * @param {{ clamdStrict: boolean, clamdMaxBytes: number }} config
 * @param {boolean} withScanner
 * @param {number} len announced bytes
 * @returns {void}
 * @throws {RequestError} 413
 */
function tooLargeForScan(config, withScanner, len) {
  if (!withScanner || !config.clamdStrict || len <= config.clamdMaxBytes) return;
  const mb = Math.floor(config.clamdMaxBytes / MB);
  const text = `Diese Datei ist größer, als die Virenprüfung prüfen kann (höchstens ${mb} MB). Schick eine kleinere Datei.`;
  throw Object.assign(new RequestError(413, text), { closeAfter: true });
}

/**
 * Prepare an upload error for the response: disk full anywhere (file, rename, database) is always 507 with a clear sentence
 * (bt11-2, bt11-13); every known error closes the connection.
 * @param {unknown} e
 * @returns {unknown}
 */
function uploadError(e) {
  if (isPlateFull(e)) return Object.assign(new RequestError(507, 'Dateien sind gerade nicht möglich (Speicher voll).'), { closeAfter: true });
  if (e instanceof RequestError) /** @type {any} */ (e).closeAfter = true;
  return e;
}

/**
 * Guest files.
 * @param {{ db: import('node:sqlite').DatabaseSync, config: ReturnType<typeof import('./config.js').loadConfig>, nowSec: () => number,
 *   scanner?: { scan: (file: string) => Promise<{ status: string, signature?: string, reason?: string }> }|null,
 *   log?: (kind: string, fields?: Record<string, unknown>) => void }} ctx
 * @returns {{ enabled: boolean, options: () => object, view: (ref: string) => ReturnType<typeof fileVisibility>,
 *   upload: (account: any, ref: string|null, req: import('node:http').IncomingMessage, name: unknown) => Promise<object>,
 *   remove: (account: any, ref: string|null, id: string|null) => object,
 *   attach: (accountId: string, ref: string, id: unknown, now: number) => void, cleanOrphans: () => void, pathFrom: (id: string) => string }}
 */
export function createFiles({ db, config, nowSec, scanner = null, log = () => {} }) {
  const running = { accounts: new Set(), count: 0, bytes: 0 };
  /** Numbers of replaced files: their bytes go away only after the wish is committed (cleanOrphans). */
  const orphans = new Set();
  if (config.files) putFolderOn(config.filesFolder);
  /** Path of the bytes of a file in the gateway folder. @param {string} id @returns {string} */
  const pathFrom = (id) => `${config.filesFolder}/${id}.bin`;

  /** Is there still room? Used space counts what lies in the gateway (not yet picked up) plus all uploads running right now (the own one is already counted). */
  const checkPlace = () => {
    const z = db.prepare('SELECT COALESCE(SUM(size), 0) AS b FROM files WHERE collected_at IS NULL').get();
    if (Number(z?.b) + running.bytes > config.filesSpaceBytes) throw new RequestError(507, 'Dateien sind gerade nicht möglich (Speicher belegt). Versuche es später noch einmal.');
  };

  /** Instant scan; returns the state for the database or throws (virus, or in strict mode a failure). */
  const scanFile = async (/** @type {string} */ temp, /** @type {any} */ account, /** @type {number} */ now) => {
    if (!scanner) return 'skipped';
    const e = await scanner.scan(temp);
    if (e.status === 'clean') return 'clean';
    if (e.status === 'found') {
      virusFound(db, account.kid, e.signature, now);
      log('file_virus', { account: account.kid });
      throw new RequestError(422, 'In der Datei steckt Schadsoftware. Die Pforte hat sie nicht gespeichert.', { virus: true });
    }
    log('scan_error', { reason: e.reason || 'unknown' });
    if (config.clamdStrict) throw new RequestError(503, 'Die Virenprüfung ist gerade nicht möglich. Versuche es später noch einmal.');
    return 'error';
  };

  /**
   * Store the finished file: replace an older file of the same wish (or a loose file of the account), rename the temp file, event for the app.
   * @returns {{ id: string, row: Record<string, any> }}
   */
  const put = (/** @type {any} */ account, /** @type {string|null} */ ref, /** @type {Record<string, any>} */ f) => {
    // Emergency lock during the upload: store nothing, the temp file is dropped in the upload step
    if (emergencyLocked(db)) throw new RequestError(503, 'Die Pforte ist vorübergehend geschlossen. Die Datei wurde nicht gespeichert.');
    const id = newId();
    fs.renameSync(f.temp, pathFrom(id));
    /** @type {string[]} */
    let old = [];
    try {
      inTransaction(db, () => {
        if (ref) wishCheck(db, account, ref);
        const previousFiles = ref ? db.prepare('SELECT id FROM files WHERE wish_ref = ?').all(ref)
          : db.prepare('SELECT id FROM files WHERE wish_ref IS NULL AND account_id = ?').all(account.kid);
        old = previousFiles.map((a) => String(a.id));
        for (const a of old) db.prepare('DELETE FROM files WHERE id = ?').run(a);
        db.prepare(`INSERT INTO files (id, account_id, wish_ref, kind, original_name, size, sha256, scan_status, path, created_at)
          VALUES (?, ?, ?, 'model', ?, ?, ?, ?, ?, ?)`).run(id, account.kid, ref, f.name, f.size, f.sha256, f.scan, `${id}.bin`, f.now);
        if (ref) fileEvent(db, account.kid, ref, id, f.now);
      });
    } catch (e) { removeBytes(pathFrom(id)); throw e; }
    for (const a of old) removeBytes(pathFrom(a));
    return { id, row: /** @type {Record<string, any>} */ (db.prepare('SELECT * FROM files WHERE id = ?').get(id)) };
  };

  /** Everything after counting: body into temp file, check header, scan, store. The temp file always disappears. */
  const acceptUpload = async (/** @type {any} */ account, /** @type {string|null} */ ref, /** @type {import('node:http').IncomingMessage} */ req,
    /** @type {{ name: string, extension: '3mf'|'stl' }} */ n, /** @type {number} */ len, /** @type {number} */ now) => {
    const temp = `${config.filesFolder}/tmp/${newId()}.part`;
    try {
      // count what arrived, also on abort, otherwise the daily quota could be bypassed with aborted uploads
      const e = await writeTemp(req, temp, len, (/** @type {number} */ n) => { if (n > 0) countBytes(db, account.kid, n, now); });
      await checkHead(temp, n.extension, e.size);
      const scan = await scanFile(temp, account, now);
      return put(account, ref, { temp, name: n.name, size: e.size, sha256: e.sha256, scan, now });
    } finally { fs.rmSync(temp, { force: true }); }
  };

  /** Reserve memory (one upload per guest, at most four at the same time) and release it again. */
  const withPlace = (/** @type {any} */ account, /** @type {number} */ len, /** @type {() => Promise<any>} */ f) => withUploadPlace(running, account, len, f);

  return {
    enabled: config.files, pathFrom,
    /** Info for the UI: files on or off, maximum size, whether the gateway scans instantly. */
    options() {
      // with the strict check the smaller limit applies: what clamd cannot check, the gateway does not accept (a11a-6, D5)
      const limit = scanner && config.clamdStrict ? Math.min(config.fileMaxBytes, config.clamdMaxBytes) : config.fileMaxBytes;
      return { enabled: config.files, max_mb: Math.floor(limit / MB), instant_scan: Boolean(scanner), extensions: ['3mf', 'stl'] };
    },
    /** File of a wish as the guest sees it (or null). */
    view(ref) {
      return fileVisibility(db.prepare('SELECT * FROM files WHERE wish_ref = ? ORDER BY created_at DESC LIMIT 1').get(ref));
    },
    /** Upload for a wish (ref) or loose (ref null): check and count everything first, then read the body. */
    async upload(account, ref, req, name) {
      const now = nowSec();
      checkReady(db, config, now);
      const len = announced(req, config.fileMaxBytes);
      tooLargeForScan(config, Boolean(scanner), len);
      try {
        const n = fileName(name);
        if (ref) wishCheck(db, account, ref);
        return await withPlace(account, len, async () => {
          checkPlace();
          inTransaction(db, () => {
            checkBytes(db, account.kid, len, now, config.fileDayBytes);
            countUpload(db, ref || `lose:${account.kid}`, now, config.fileUploadsPerDay);
          });
          liftShortDeadlineOn(req);
          req.setTimeout(IDLE_MS, () => req.destroy());
          const e = await acceptUpload(account, ref, req, n, len, now);
          return { file: fileVisibility(e.row) };
        });
      } catch (e) {
        throw uploadError(e);
      }
    },
    /** Delete an own file (loose by id, on a wish by ref) as long as the workshop has not picked it up yet. */
    remove(account, ref, id) {
      const z = ref ? db.prepare('SELECT * FROM files WHERE wish_ref = ? AND account_id = ?').get(getOwn(db, account.kid, ref).ref, account.kid)
        : db.prepare('SELECT * FROM files WHERE id = ? AND account_id = ? AND wish_ref IS NULL').get(String(id), account.kid);
      if (!z) throw new RequestError(404, 'Datei nicht gefunden.');
      if (z.collected_at !== null || z.app_status !== 'open') throw new RequestError(409, 'Die Datei ist schon bei der Werkstatt und lässt sich nicht mehr entfernen.');
      db.prepare('DELETE FROM files WHERE id = ?').run(z.id);
      removeBytes(pathFrom(String(z.id)));
      return { ok: true };
    },
    /** Delete the bytes of replaced files whose row is really gone after the commit; on a rollback the file stays together with its row. */
    cleanOrphans() {
      for (const a of orphans) {
        if (!db.prepare('SELECT 1 FROM files WHERE id = ?').get(a)) removeBytes(pathFrom(a));
      }
      orphans.clear();
    },
    /** Attach a loose file to a new or existing wish (in the wish's transaction): only an own, still loose file; otherwise 400. */
    attach(accountId, ref, id, now) {
      if (!fileIdForm(id)) throw new RequestError(400, 'Die Datei gehört nicht (mehr) zu dir. Lade sie neu hoch.');
      const z = db.prepare('SELECT id FROM files WHERE id = ? AND account_id = ? AND wish_ref IS NULL').get(String(id), accountId);
      if (!z) throw new RequestError(400, 'Die Datei gehört nicht (mehr) zu dir. Lade sie neu hoch.');
      const old = db.prepare('SELECT id FROM files WHERE wish_ref = ?').all(ref).map((a) => String(a.id));
      for (const a of old) { db.prepare('DELETE FROM files WHERE id = ?').run(a); orphans.add(a); }
      db.prepare('UPDATE files SET wish_ref = ? WHERE id = ?').run(ref, String(id));
      countAppend(db, ref, now);
      fileEvent(db, accountId, ref, String(id), now);
    },
  };
}

/**
 * Event "file ready" for the app (payload: wish, file, account).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} accountId
 * @param {string} ref
 * @param {string} id
 * @param {number} now Seconds
 * @returns {void}
 */
function fileEvent(db, accountId, ref, id, now) {
  const k = db.prepare('SELECT ext_id FROM accounts WHERE id = ?').get(accountId);
  writeEvent(db, 'file_ready', { account_id: accountId, ext_id: k ? k.ext_id : null, ref, file_id: id }, now);
}

