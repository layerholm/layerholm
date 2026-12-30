// Files of the gateway in the app (M4, from protocol 3): models (3MF, STL) that guests uploaded for a wish.
// Flow per file: event file_ready → row in gateway_files → fetch file and checksum from the gateway (signed request, limited size) →
// compare SHA-256 → check the model, put it in quarantine and scan it itself (lib/guests/wish-files.js, fromGateway) → report the result ('checked' or 'rejected' with
// reason) to the gateway. The gateway deletes its bytes only after the result; the guest sees the states being checked, checked or rejected.
// Everything runs on the interval after the poll (afterPass) and can be retried: rows stay until the result is reported. A network error does not hold up the
// event queue. Event file_virus (the gateway's instant scan found something): only a message to the owner, without names.
// Entry: createGatewayFiles({ db, gateway, fetchWish, storeFile, reportVirus, filesOn, log }) → { event, afterPass }.
import crypto from 'node:crypto';
import { nowIso } from '../core/input-values.js';
import { foreignText } from './gateway-client.js';
import { REF_FORM } from './gateway-wish-form.js';
import { MS_PER_DAY } from './gateway-time.js';
import { cutText } from '../../shared/cut-text.js';

const FILE_ID_FORM = /^[0-9a-f]{16}$/;
const SHA_FORM = /^[0-9a-f]{64}$/;
/** @typedef {{ kind: string, payload: any, seq?: number, generated_at?: number, account_id?: string|null }} GatewayFileEvent event of the gateway about a file */
/** largest file the app loads from the gateway (the gateway limits to 50 MB; some headroom) */
const FILE_MAX_BYTES = 60 * 1024 * 1024;
/** this many files per pass (each is held in memory while checking) */
const PER_PASS = 2;
/** this many results a pass reports to the gateway */
const MESSAGES_PER_PASS = 20;
/** how often a file may fail (wrong checksum, wish missing) before it is rejected; a pass takes about 20 seconds */
const ATTEMPTS_MAX = 6;
const REASON_MAX = 200;
/** rows whose result is reported are forgotten after this many days */
const RETENTION_DAYS = 30;

/** Error after which the file can never succeed (too large, details unusable): it is rejected at once. */
class PermanentError extends Error {}
/** HTTP: request errors (4xx) and server errors (5xx); 408 and 429 are only temporary, 507 means: the app's storage is nearly full */
const HTTP_CLIENT_AB = 400;
const HTTP_SERVER_AB = 500;
const HTTP_REPEATABLE = [408, 429];
const HTTP_STORAGE_FULL = 507;

/**
 * Helps only when nothing else does: an error of this file that does not settle by itself (gateway answers 4xx except 408/429).
 * @param {any} err
 * @returns {boolean}
 */
const isPermanent = (err) => err instanceof PermanentError
  || (Number(err?.status) >= HTTP_CLIENT_AB && Number(err.status) < HTTP_SERVER_AB && !HTTP_REPEATABLE.includes(err.status));

/**
 * What to do after an error on a file: reject (permanent), wait (gateway unreachable, app storage nearly full: do not count) or failed attempt.
 * @param {any} err
 * @param {string} text message of the error
 * @returns {'reject'|'wait'|'attempt'}
 */
function errorKind(err, text) {
  if (isPermanent(err)) return 'reject';
  return /nicht erreichbar/.test(text) || err?.status === HTTP_STORAGE_FULL ? 'wait' : 'attempt';
}

/**
 * Do checksum (computed here and from the reply header) and size match the signed details of the wish?
 * @param {Buffer} buf
 * @param {string} sha256 checksum from the reply header
 * @param {{ sha256: string, size_bytes: number }} info
 * @returns {boolean}
 */
function sumMatches(buf, sha256, info) {
  const real = crypto.createHash('sha256').update(buf).digest('hex');
  return real === info.sha256 && sha256 === info.sha256 && buf.length === info.size_bytes;
}

/** Files the app accepts from the gateway per guest and 24 hours (a11b-2: a taken-over gateway must not fill the disk) */
const GUEST_BYTES_PER_DAY = 500 * 1024 * 1024;
/** … and all guests together */
const TOTAL_BYTES_PER_DAY = 5 * 1024 * 1024 * 1024;

const COLUMNS = `CREATE TABLE IF NOT EXISTS gateway_files (
  file_id TEXT PRIMARY KEY, ref TEXT NOT NULL, result TEXT, reason TEXT, reported INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, size_bytes INTEGER NOT NULL DEFAULT 0)`;

/**
 * Create the table (the column size_bytes is part of it since the database names step).
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function schemaCreate(db) {
  db.exec(COLUMNS);
}

/**
 * Is there room under the upper limit for the files of the last 24 hours (per guest and in total)? What the app accepted or requested from the gateway is counted.
 * @param {import('../core/types.js').Db} db
 * @param {number} userId guest the wish belongs to
 * @param {number} size the new file
 * @returns {string|null} reason for rejection or null
 */
export function dayLimitViolated(db, userId, size) {
  const since = new Date(Date.now() - MS_PER_DAY).toISOString();
  const total = Number(db.prepare('SELECT COALESCE(SUM(size_bytes), 0) AS n FROM gateway_files WHERE created_at > ?').get(since)?.n);
  const guest = Number(db.prepare(`SELECT COALESCE(SUM(d.size_bytes), 0) AS n FROM gateway_files d JOIN wishes w ON w.gateway_ref = d.ref
    WHERE w.user_id = ? AND d.created_at > ?`).get(userId, since)?.n);
  if (guest + size > GUEST_BYTES_PER_DAY) return 'Tageslimit für Dateien dieses Gasts erreicht';
  return total + size > TOTAL_BYTES_PER_DAY ? 'Tageslimit für Dateien aus dem Gast-Zugang erreicht' : null;
}

/**
 * Convert the state of the file after the app's scan into the result for the gateway: a finding is rejected, everything else counts as checked.
 * 'checked' on the wire means "the workshop has it", the guest reads "In der Werkstatt angekommen" and never that a scan was fine
 * (files not scanned successfully stay blocked in the app until the admin explicitly opens them).
 * @param {{ state: string, detail: string|null }} scan
 * @returns {{ result: 'checked'|'rejected', reason: string|null }}
 */
export function resultForScan(scan) {
  if (scan.state === 'found') return { result: 'rejected', reason: 'Schadsoftware gefunden' };
  return { result: 'checked', reason: null };
}

/**
 * Details of the file for the gateway (from the wish, signed): checksum, size, name, state; null if the file no longer belongs to the wish.
 * @param {ReturnType<typeof import('./gateway-client.js').createGatewayClient>} c
 * @param {{ file_id: string, ref: string }} z
 * @returns {Promise<{ sha256: string, size_bytes: number, name: string, app_status: string }|null>}
 */
async function fileInfo(c, z) {
  let raw;
  try { raw = await c.wish(z.ref); } catch (err) {
    if (/** @type {any} */ (err).status === 404) return null;
    throw err;
  }
  const d = (Array.isArray(raw && raw.files) ? raw.files : []).find((/** @type {any} */ x) => x && x.id === z.file_id);
  if (!d) return null;
  const gut = typeof d.sha256 === 'string' && SHA_FORM.test(d.sha256) && Number.isSafeInteger(d.size_bytes) && d.size_bytes >= 1 && d.size_bytes <= FILE_MAX_BYTES
    && typeof d.name === 'string';
  if (!gut) {
    throw new PermanentError(Number.isSafeInteger(d.size_bytes) && d.size_bytes > FILE_MAX_BYTES ? 'Datei ist für die Werkstatt zu groß' :
      'Angaben des Gast-Zugangs zur Datei ungültig');
  }
  return { sha256: d.sha256, size_bytes: d.size_bytes, name: foreignText(d.name), app_status: String(d.app_status) };
}

/**
 * Rows with a result the gateway does not know yet.
 * @param {import('../core/types.js').Db} db
 * @returns {Array<{ file_id: string, result: string, reason: string|null }>}
 */
const linesForReport = (db) => /** @type {any} */ (db.prepare('SELECT file_id, result, reason FROM gateway_files '
  + 'WHERE result IS NOT NULL AND reported = 0 LIMIT ?').all(MESSAGES_PER_PASS));

/**
 * Forget reported rows after RETENTION_DAYS.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function linesForgotten(db) {
  const limit = new Date(Date.now() - RETENTION_DAYS * MS_PER_DAY).toISOString();
  db.prepare('DELETE FROM gateway_files WHERE reported = 1 AND created_at < ?').run(limit);
}

/**
 * Number of files whose result is not yet reported.
 * @param {import('../core/types.js').Db} db
 * @returns {number}
 */
const linesReserved = (db) => Number(db.prepare('SELECT COUNT(*) AS n FROM gateway_files WHERE reported = 0').get()?.n);

/**
 * Evaluate an event of the gateway: finding of the instant scan, file to queue, or nothing (foreign kind, unusable numbers).
 * @param {{ kind: string, payload: any }} e
 * @param {(m: string) => void} log
 * @returns {{ virus: string }|{ ref: string, file_id: string }|null}
 */
function eventEvaluate(e, log) {
  const n = e.payload || {};
  if (e.kind === 'file_virus') return { virus: cutText(foreignText(n.signature), REASON_MAX) };
  if (e.kind !== 'file_ready') return null;
  if (typeof n.ref === 'string' && REF_FORM.test(n.ref) && typeof n.file_id === 'string' && FILE_ID_FORM.test(n.file_id)) return { ref: n.ref, file_id: n.file_id };
  log('Gast-Zugang: Ereignis datei_bereit ohne gültige Nummern übersprungen');
  return null;
}

/**
 * Note a finding of the instant scan and say whether it is new. The event comes again when the acknowledgement gets lost; its number, time and account
 * name it (a rebuilt gateway counts from 1 again). The mark is a reported row of gateway_files and is forgotten with the others.
 * @param {import('../core/types.js').Db} db
 * @param {{ seq?: number, generated_at?: number, account_id?: string|null }} e
 * @returns {boolean} true: not yet reported to the owner
 */
function virusFresh(db, e) {
  if (!Number.isSafeInteger(e.seq)) return true;
  const mark = `virus:${e.seq}:${e.generated_at ?? ''}:${e.account_id ?? ''}`;
  return Number(db.prepare("INSERT OR IGNORE INTO gateway_files (file_id, ref, result, reported, created_at) VALUES (?, '', 'rejected', 1, ?)")
    .run(mark, nowIso()).changes) > 0;
}

/**
 * Report the result of a file to the gateway; if the gateway no longer knows the file (404), that is done.
 * @param {ReturnType<typeof import('./gateway-client.js').createGatewayClient>} c
 * @param {{ file_id: string, result: string, reason: string|null }} z
 * @returns {Promise<void>}
 */
async function reportAnGateway(c, z) {
  try {
    await c.fileResult(z.file_id, { app_status: z.result, ...(z.reason ? { reason: z.reason } : {}) });
  } catch (err) {
    if (/** @type {any} */ (err).status !== 404) throw err;
  }
}

/**
 * Check and store a file. The attempt is written down before and taken back after: it only stays if the app ended in between,
 * so a file that ends the app every time is rejected after ATTEMPTS_MAX starts. One restart costs one attempt.
 * @param {import('../core/types.js').Db} db
 * @param {string} id file
 * @param {() => Promise<{ state: string, detail: string|null }>} store
 * @returns {Promise<{ result: 'checked'|'rejected', reason: string|null }>}
 */
async function countedStore(db, id, store) {
  const counted = db.prepare('UPDATE gateway_files SET attempts = attempts + 1 WHERE file_id = ? RETURNING attempts').get(id);
  if (Number(counted?.attempts) > ATTEMPTS_MAX) return { result: 'rejected', reason: 'Die Prüfung der Datei ist mehrmals abgebrochen' };
  try { return resultForScan(await store()); } finally { db.prepare('UPDATE gateway_files SET attempts = attempts - 1 WHERE file_id = ?').run(id); }
}

/**
 * Files of the gateway.
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {() => ({ connection: { client: ReturnType<typeof import('./gateway-client.js').createGatewayClient> } }|null)} deps.gateway running connection (null: none)
 * @param {(ref: string) => Promise<void>} deps.fetchWish fetches the wish from the gateway if the app does not know it yet
 * @param {(wishId: number, content: Buffer, name: string) => Promise<{ state: string, detail: string|null }>} deps.storeFile check, quarantine, scan (lib/guests/wish-files.js)
 * @param {(signature: string) => void} deps.reportVirus message to the owner (without names)
 * @param {() => boolean} [deps.filesOn] function of the app on? Off: events are queued but not yet processed
 * @param {(m: string) => void} [deps.log]
 * @returns {{ event: (e: GatewayFileEvent) => void, afterPass: () => Promise<number>, queued: () => number }}
 */
export function createGatewayFiles({ log = () => {}, filesOn: filesAn = () => true, db, gateway, fetchWish: wishFetch, storeFile: fileStore,
  reportVirus: virusReport }) {
  let ready = false;
  let running = false;
  /** Create the table (once). */
  const schema = () => { if (!ready) { schemaCreate(db); ready = true; } };
  /** Client of the gateway (throws if none is running). */
  const client = () => (gateway() || (() => { throw new Error('Gast-Zugang nicht eingerichtet'); })()).connection.client;

  /**
   * Event of the gateway: datei_bereit queues the file, datei_virus reports the finding. Never throws because of the network (processing happens later).
   * @param {{ kind: string, payload: any, seq?: number, generated_at?: number, account_id?: string|null }} e
   * @returns {void}
   */
  function onEvent(e) {
    const r = eventEvaluate(e, log);
    if (r && 'virus' in r) { schema(); if (virusFresh(db, e)) virusReport(r.virus); }
    else if (r && 'file_id' in r) { schema(); db.prepare('INSERT OR IGNORE INTO gateway_files (file_id, ref, created_at) VALUES (?, ?, ?)').run(r.file_id, r.ref, nowIso()); }
  }

  /** Record the row of the result. */
  const record = (/** @type {string} */ id, /** @type {'checked'|'rejected'} */ result, /** @type {string|null} */ reason, /** @type {boolean} */ reported = false) => {
    db.prepare('UPDATE gateway_files SET result = ?, reason = ?, reported = ? WHERE file_id = ?').run(result, reason ? cutText(reason, REASON_MAX) : null, reported ? 1 : 0, id);
  };
  /** Count a failed attempt; after ATTEMPTS_MAX the file is rejected (with reason), otherwise it comes back in the next pass. */
  const failedAttempt = (/** @type {string} */ id, /** @type {string} */ reason) => {
    schema();
    const z = db.prepare('UPDATE gateway_files SET attempts = attempts + 1 WHERE file_id = ? RETURNING attempts').get(id);
    if (z && Number(z.attempts) >= ATTEMPTS_MAX) record(id, 'rejected', reason);
    else log(`Gast-Zugang: Datei ${id} noch nicht verarbeitet (${reason})`);
  };

  /**
   * Fetch, check, store and scan a file; the result is recorded (reporting follows).
   * @param {{ file_id: string, ref: string }} z
   * @returns {Promise<void>}
   */
  async function processItem(z) {
    const c = client();
    /** Wish of the app for this gateway number (or undefined). */
    const wish = () => db.prepare('SELECT id, user_id FROM wishes WHERE gateway_ref = ?').get(z.ref);
    if (!wish()) await wishFetch(z.ref);
    const w = wish();
    if (!w) { failedAttempt(z.file_id, 'Wunsch in der Werkstatt nicht vorhanden'); return; }
    const info = await fileInfo(c, z);
    if (!info) { record(z.file_id, 'rejected', 'Die Datei wurde ersetzt oder entfernt', true); return; }
    if (info.app_status !== 'open') { record(z.file_id, info.app_status === 'rejected' ? 'rejected' : 'checked', null, true); return; }
    const limit = dayLimitViolated(db, Number(w.user_id), info.size_bytes);
    if (limit) { record(z.file_id, 'rejected', limit, true); return; }
    db.prepare('UPDATE gateway_files SET size_bytes = ? WHERE file_id = ?').run(info.size_bytes, z.file_id);
    const { buf, sha256 } = await c.file(z.file_id, FILE_MAX_BYTES);
    if (!sumMatches(buf, sha256, info)) { failedAttempt(z.file_id, 'Prüfsumme stimmt nicht'); return; }
    try {
      const r = await countedStore(db, z.file_id, () => fileStore(Number(w.id), buf, info.name));
      record(z.file_id, r.result, r.reason);
    } catch (err) {
      const status = /** @type {any} */ (err).status;
      if (status !== 400) throw err;
      record(z.file_id, 'rejected', foreignText(err instanceof Error ? err.message : 'Prüfung nicht bestanden'));
    }
  }

  /**
   * Error on a file: permanent means rejected with reason, gateway unreachable or storage full (507) stops the pass (without counting), otherwise a failed attempt.
   * @param {{ file_id: string }} z
   * @param {any} err
   * @returns {boolean} false: end the pass (gateway unreachable, storage full)
   */
  function errorHandle(z, err) {
    const text = cutText(foreignText(err instanceof Error ? err.message : 'Fehler'), REASON_MAX);
    const kind = errorKind(err, text);
    if (kind === 'reject') record(z.file_id, 'rejected', text);
    else if (kind === 'wait') log(`Gast-Zugang: Datei ${z.file_id} wartet (${text})`);
    else failedAttempt(z.file_id, text);
    return kind !== 'wait';
  }

  /**
   * Process one file; an error affects only this file.
   * @param {{ file_id: string, ref: string }} z
   * @returns {Promise<boolean>} false: end the pass
   */
  async function one(z) {
    let on = true;
    try { await processItem(z); } catch (err) { on = errorHandle(z, err); }
    return on;
  }

  /**
   * Report the result; an error (network) leaves the row for the next pass.
   * @param {{ file_id: string, result: string, reason: string|null }} z
   * @returns {Promise<boolean>} false: end the pass
   */
  async function reportSafe(z) {
    let on = true;
    try { await reportAnGateway(client(), z); db.prepare('UPDATE gateway_files SET reported = 1 WHERE file_id = ?').run(z.file_id); } catch (err) {
      log(`Gast-Zugang: Ergebnis von ${z.file_id} noch nicht gemeldet (${foreignText(String(err?.message))})`);
      on = false;
    }
    return on;
  }

  /**
   * Process the next queued files (at most PER_PASS).
   * @returns {Promise<number>} number of files whose result is settled
   */
  async function openProcess() {
    const pending = db.prepare('SELECT file_id, ref FROM gateway_files WHERE result IS NULL ORDER BY created_at, file_id LIMIT ?').all(PER_PASS);
    let done = 0;
    for (const z of pending) {
      if (!(await one(/** @type {any} */ (z)))) break;
      done += db.prepare('SELECT result FROM gateway_files WHERE file_id = ?').get(z.file_id)?.result ? 1 : 0;
    }
    return done;
  }

  /** Report results until one fails. */
  async function allReport() {
    for (const z of linesForReport(db)) if (!(await reportSafe(z))) return;
  }

  /**
   * After the poll: process queued files, report results, forget old ones. There are never two runs at the same time.
   * An error on a file affects only this file (failed attempt or rejection); reporting always runs afterwards.
   * @returns {Promise<number>} number of files finished in this pass
   */
  async function toPass() {
    schema();
    if (running || !filesAn()) return 0;
    running = true;
    try {
      const done = await openProcess();
      await allReport();
      linesForgotten(db);
      return done;
    } finally { running = false; }
  }

  /** Number of files whose result is still pending (for the display and the tests). @returns {number} */
  const reserved = () => { schema(); return linesReserved(db); };

  return { event: onEvent, afterPass: toPass, queued: reserved };
}
