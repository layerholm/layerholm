// Request handling of both ports: guest port (/health, guest API and pages) and internal port (/health and the
// signed /sync/*: events, commands, wishes and reconcile). Entry point: createHandler(ctx) returns { isPublic, internal }.
// Separation (E4): /sync/* does not exist on the guest port, everything else does not exist on the internal one. Errors go out without details.
import { createInfo } from './info.js';
import { createCommands } from './commands.js';
import { createThrottle } from './throttle.js';
import { createClamd } from './clamd.js';
import { createFileSync } from './file-sync.js';
import { createImages } from './images.js';
import { createWishes } from './wishes.js';
import { createFiles } from './files.js';
import { PHOTO_MAX_BYTES } from './photo-check.js';
import { createPhotoSync } from './photo-sync.js';
import { createGuestApi } from './guest-api.js';
import { createHints } from './hints.js';
import { createIntegrity, programHash, FOLDER_BEFORE_LEGACY } from './integrity.js';
import { emergencyLocked } from './emergency.js';
import { createMuchFetch } from './heavy-fetch.js';
import { createIpLog } from './ip-log.js';
import { createLog } from './log.js';
import { programFolder } from './config.js';
import { setting, isPlateFull } from './helpers.js';
import { setTimezone } from './wish-states.js';
import { readBody, rememberShortDeadline, sendJson } from './http-helpers.js';
import { createAccounts } from './accounts.js';
import { createSessions } from './sessions.js';
import { createRebuild } from './rebuild.js';
import { createWishSync } from './wish-sync.js';
import { createNonceStorage, checkRequest } from './signature.js';
import { RequestError, createSync } from './sync.js';
import { DIALECT_ENGLISH, headerNames, keysToWire9 } from './sync-names.js';
import { syncRoute, urlToInternal, bodyToInternal, prepareResponse, protocolMismatchBody } from './sync-dialect.js';
import { cutText } from './cut-text.js';

const MS_PER_SECOND = 1000;
/**
 * Each guest request has at most this long until its body has arrived. JSON bodies are at most 16 KB. An upload lifts this deadline as soon as
 * login, quota and readiness are checked (see http-helpers.js), and then has its own deadline (start.js, files.js). Kept short, so half-sent
 * requests do not hold the gateway's connections for long.
 */
export const BODY_DEADLINE_MS = 10000;
/** from this status on, a response is an error */
const HTTP_ERROR_AB = 400;
/** Disk full: 507 "Insufficient Storage" instead of 500, so the cause is recognizable (bt11-2, bt11-13) */
const HTTP_PLATE_FULL = 507;
/** Body of the 404 before the dialect is known: German, as the versions before wrote it. */
const UNKNOWN_BODY = /** @type {object} */ (keysToWire9({ error: 'nicht gefunden' }));
const UPLOAD_PATH = /^\/api\/(?:dateien|images|wishes\/[a-z0-9]{1,40}\/datei)$/;
const PHOTO_PATH = '/sync/photo';
/** The image of the workshop for a guest (PUT, raw bytes, ?ext_id=): the biggest body is what the gateway takes for an image */
const WISH_IMAGE_PATH = '/sync/wish-image';
/** Paths with raw bytes in the body (photo of the finished print, image from the workshop) */
const BYTES_PATHS = new Set([PHOTO_PATH, WISH_IMAGE_PATH]);
/** Length of the number of a wish (log line for a state) */
const REF_LENGTH = 12;
const SYNC_FILE = /^\/sync\/files\/([0-9a-f]{16})(\/result)?$/;
const SYNC_IMAGE = /^\/sync\/images\/([0-9a-f]{16})$/;
const SYNC_INFO = /^\/sync\/info\/([^/]{1,64})$/;

/**
 * Is the database reachable? (for /health, without data)
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {boolean}
 */
function dbReachable(db) {
  try { return db.prepare('SELECT 1 AS x').get()?.x === 1; } catch (e) {
    console.error(`Gesundheitsabfrage: Datenbank nicht lesbar (${e.code || e.message})`);
    return false;
  }
}

const BASE = 'http://pforte.invalid';

/**
 * Path without query; null if the request line has no path.
 * @param {string|undefined} raw req.url
 * @returns {{ path: string, url: URL }|null}
 */
function splitPath(raw) {
  // "//…" and "/\…" are a host name and not a path for URL (and "//" alone throws): there is no such address here (s12d2-3)
  if (!raw || !/^\/(?![/\\])/.test(raw) || !URL.canParse(raw, BASE)) return null;
  const url = new URL(raw, BASE);
  return { path: url.pathname, url };
}

/**
 * JSON body of a signed request from the app (empty = empty object).
 * @param {Buffer} body
 * @returns {any}
 * @throws {RequestError} 400
 */
function jsonBody(body) {
  try { return body.length ? JSON.parse(body.toString('utf8')) : {}; } catch (e) {
    throw new RequestError(400, 'Die Anfrage ist nicht lesbar.', { causeKind: e instanceof Error ? 'json' : '' });
  }
}

/**
 * How much body the signed port reads for a path: a photo or an image of the workshop its own limit, everything else the usual one.
 * @param {ReturnType<typeof createImages>} images
 * @param {number} usual
 * @param {string} path internal path
 * @returns {number}
 */
function bodyLimit(images, usual, path) {
  if (path === PHOTO_PATH) return PHOTO_MAX_BYTES;
  return path === WISH_IMAGE_PATH ? images.biggest() : usual;
}

/**
 * Image of the workshop for a guest (PUT /sync/wish-image?ext_id=N, raw bytes); the signature is checked already.
 * @param {ReturnType<typeof createImages>} images
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {URL} url
 * @param {Buffer} body
 * @returns {Promise<void>}
 */
async function wishImageRequest(images, req, res, url, body) {
  if (req.method !== 'PUT') return sendJson(res, 405, { error: 'Methode nicht erlaubt' });
  const extId = /^\d{1,10}$/.test(url.searchParams.get('ext_id') || '') ? Number(url.searchParams.get('ext_id')) : null;
  return sendJson(res, 200, await images.workshopUpload(/** @type {number} */ (extId), body));
}

/**
 * Build the handler for both ports.
 * @param {{ db: import('node:sqlite').DatabaseSync, config: any, key: Buffer, keyVersion: number,
 *   nonces: ReturnType<typeof createNonceStorage>, nowSec?: () => number, log?: ReturnType<typeof createLog> }} ctx
 *   config.bodyDeadlineMs (tests only): shorter deadline until the body
 * @returns {{ isPublic: import('node:http').RequestListener, internal: import('node:http').RequestListener }}
 */
export function createHandler(ctx) {
  const nowSec = ctx.nowSec || (() => Math.floor(Date.now() / MS_PER_SECOND));
  const log = ctx.log || createLog({ sink: createIpLog({ db: ctx.db, nowSec }) });
  setTimezone(setting(ctx.db, 'timezone', ''));
  const hints = createHints({ db: ctx.db, nowSec });
  const integrity = createIntegrity({ folder: programFolder(), nowSec });
  const integrityBefore = createIntegrity({ folder: programFolder(), nowSec, hash: (folder) => programHash(folder, FOLDER_BEFORE_LEGACY) });
  const muchFetch = createMuchFetch({ nowSec, report: () => hints.tally('heavy_fetch') });
  const sync = createSync({ db: ctx.db, config: ctx.config, keyVersion: ctx.keyVersion, nowSec, hints: hints.current, integrity: integrityBefore.value,
    integrityFull: integrity.value,
    emergency: () => emergencyLocked(ctx.db) });
  const sessions = createSessions({ db: ctx.db, nowSec });
  const throttle = createThrottle({
    /** If the throttle applies, the hint counts too and the log gets the line. */
    report: (kind, address, account) => {
      hints.tally('throttle');
      if (!account) { log('throttle_hit', { kind, address }); return; }
      // s3-3: an account name is locked - the log names the number of the account (only if it exists; invented names end up nowhere), the owner gets a message
      hints.tally('throttle_account');
      const k = ctx.db.prepare('SELECT ext_id FROM accounts WHERE name_lower = ?').get(account);
      log('throttle_hit', { kind, address, ext_id: k?.ext_id ?? null });
    } });
  const accounts = createAccounts({ db: ctx.db, nowSec, sessions, throttle, log, filesFolder: ctx.config.files ? ctx.config.filesFolder :
    null });
  const files = createFiles({ db: ctx.db, config: ctx.config, nowSec, scanner: ctx.config.files && ctx.config.clamd ? createClamd(ctx.config.clamd) : null,
    /** Log line of the files; a scan error and a virus finding also count for the hint to the owner. */
    log: (kind, fields) => { if (kind === 'scan_error' || kind === 'file_virus') hints.tally(kind === 'file_virus' ? 'virus' : 'scan_error'); log(kind, fields); } });
  const fileSync = createFileSync({ db: ctx.db, pathFrom: files.pathFrom, nowSec });
  const images = createImages({ db: ctx.db, config: ctx.config, nowSec, scanner: ctx.config.clamd ? createClamd(ctx.config.clamd) : null,
    /** Log line of the images; a scan error and a virus find count for the hint to the owner like with the files. */
    log: (kind, fields) => { if (kind === 'scan_error' || kind === 'file_virus') hints.tally(kind === 'file_virus' ? 'virus' : 'scan_error'); log(kind, fields); } });
  // the commands come after the images: wish_for_guest attaches images and makes the wish the way the guest form does
  const commands = createCommands({ db: ctx.db, nowSec, filesFolder: ctx.config.files ? ctx.config.filesFolder : null, log,
    wishes: createWishes({ db: ctx.db, nowSec, 'images': images }) });
  const guest = createGuestApi({ db: ctx.db, config: ctx.config, accounts, sessions, files, images, log, nowSec,
    onFetch: muchFetch.tally });
  const rebuild = createRebuild({ db: ctx.db, nowSec });
  const info = createInfo({ db: ctx.db });
  const photoSync = createPhotoSync({ db: ctx.db, nowSec });
  const wishSync = createWishSync({ db: ctx.db, nowSec, files: fileSync.list, images: images.forSync });
  /** Routes of the internal port: "method path" -> action (query address, JSON body). */
  const routes = {
    'GET /sync/events': (/** @type {URL} */ url) => sync.events(url),
    'GET /sync/accounts-capsule': (/** @type {URL} */ url) => commands.capsule(url),
    'POST /sync/ack': (/** @type {URL} */ _url, /** @type {any} */ b) => commands.receipt(b),
    'POST /sync/command': (/** @type {URL} */ _url, /** @type {any} */ b) => commands.runCommand(b),
    'GET /sync/wish': (/** @type {URL} */ url) => wishSync.read(url),
    'POST /sync/state': (/** @type {URL} */ _url, /** @type {any} */ b) => wishSync.state(b),
    'GET /sync/reconcile': (/** @type {URL} */ url) => wishSync.reconcile(url),
    'POST /sync/rebuild-accounts': (/** @type {URL} */ _url, /** @type {any} */ b) => rebuild.rebuildAccounts(b),
    'POST /sync/rebuild-wishes': (/** @type {URL} */ _url, /** @type {any} */ b) => rebuild.wishes(b),
  };
  const syncPaths = new Set(Object.keys(routes).map((r) => r.split(' ')[1]));

  /** Health answer: only "ok" or "error", no counters and no data. */
  const health = (/** @type {import('node:http').ServerResponse} */ res, /** @type {boolean} */ onlyHead) => {
    if (dbReachable(ctx.db)) return sendJson(res, 200, { status: 'ok' }, onlyHead);
    return sendJson(res, 503, { status: 'error' }, onlyHead);
  };

  /** Check a signed request from the app; on rejection one line into the log (without details about the request). */
  const checked = (/** @type {import('node:http').IncomingMessage} */ req, /** @type {Buffer} */ body, /** @type {9|10|11} */ dialect) => {
    const result = checkRequest({ key: ctx.key, nonces: ctx.nonces, windowSec: ctx.config.windowSec, nowSec: nowSec() },
      { httpMethod: req.method || '', path: req.url || '', payload: body, headers: req.headers, dialect });
    if (!result.ok) log('sync_rejected', { reason: result.reason, address: req.socket.remoteAddress });
    return result;
  };

  /** Handle a request on the internal port. */
  const internalRequest = async (/** @type {import('node:http').IncomingMessage} */ req, /** @type {import('node:http').ServerResponse} */ res) => {
    const z = splitPath(req.url);
    if (z && z.path === '/health' && (req.method === 'GET' || req.method === 'HEAD')) return health(res, req.method === 'HEAD');
    // The dialect (protocol 9, 10 or 11) follows from the sent path; everything behind works with the English names (sync-dialect.js)
    const route = z ? syncRoute(z.path, req.headers[headerNames(DIALECT_ENGLISH).protocol]) : null;
    const path = route ? route.path : '';
    const file = SYNC_FILE.exec(path);
    const infoPath = SYNC_INFO.exec(path);
    const imagePath = SYNC_IMAGE.exec(path);
    if (!z || !route || (!syncPaths.has(path) && !file && !infoPath && !imagePath && !BYTES_PATHS.has(path))) return sendJson(res, 404, UNKNOWN_BODY);
    prepareResponse(res, route.dialect, path);
    const requestBody = await readBody(req, bodyLimit(images, ctx.config.maxBodyBytes, path));
    // First the signature over path and body as they were sent; translation happens only afterwards, nothing unchecked reaches the routes
    const result = checked(req, requestBody, route.dialect);
    // Same answer for every reason - only with a valid signature and a wrong protocol version (update window) does the gateway name the reason and its version,
    // so the app recognizes it as "update running" and counts no error (M5)
    if (!result.ok) return sendJson(res, 401, result.reason === 'protocol' ? protocolMismatchBody(route.dialect) : { error: 'nicht erlaubt' });
    const { parse, url } = internalReaders(route.dialect, path, z.url);
    if (file) return fileRequest(req, res, file, requestBody, parse);
    if (imagePath) return req.method === 'GET' ? images.stream(imagePath[1], res) : sendJson(res, 405, { error: 'Methode nicht erlaubt' });
    if (infoPath) return req.method === 'GET' ? sendJson(res, 200, info.forAccount(infoPath[1])) : sendJson(res, 405, { error: 'Methode nicht erlaubt' });
    if (path === PHOTO_PATH) return photoRequest(req, res, url, requestBody);
    if (path === WISH_IMAGE_PATH) return wishImageRequest(images, req, res, url, requestBody);
    return routeRequest(req, res, { path, url, payload: requestBody, parse, dialect: route.dialect });
  };

  /** Run a route of the internal port with a JSON body (signature and dialect are already settled). */
  const routeRequest = (/** @type {import('node:http').IncomingMessage} */ req, /** @type {import('node:http').ServerResponse} */ res,
    /** @type {{ path: string, url: URL, payload: Buffer, parse: (b: Buffer) => any, dialect: 9|10|11 }} */ r) => {
    const action = Object.hasOwn(routes, `${req.method} ${r.path}`) ? routes[/** @type {keyof typeof routes} */ (`${req.method} ${r.path}`)] : null;
    if (!action) return sendJson(res, 405, { error: 'Methode nicht erlaubt' });
    const body = req.method === 'POST' ? r.parse(r.payload) : {};
    const answer = /** @type {any} */ (stateLog(r.path, body, () => action(r.url, body)));
    if (r.path === '/sync/command') log('command', { kind: body && body.kind, repeated: answer && answer.repeated ? 1 : 0 });
    if (r.path === '/sync/events') answer.protocol = r.dialect;
    return sendJson(res, 200, answer);
  };

  /** State action with log line (loggedState). */
  const stateLog = (/** @type {string} */ path, /** @type {any} */ body, /** @type {() => any} */ run) => loggedState(log, path, body, run);

  /** Files for the app: fetch bytes (GET) or report the check result (POST …/result). The signature is already checked. */
  const fileRequest = async (/** @type {import('node:http').IncomingMessage} */ req, /** @type {import('node:http').ServerResponse} */ res,
    /** @type {RegExpExecArray} */ m, /** @type {Buffer} */ body, /** @type {(b: Buffer) => any} */ parse) => {
    if (req.method === 'GET' && !m[2]) return fileSync.stream(m[1], res);
    if (req.method === 'POST' && m[2]) return sendJson(res, 200, fileSync.result(m[1], parse(body)));
    return sendJson(res, 405, { error: 'Methode nicht erlaubt' });
  };

  /** Photo of the finished print: store (PUT) or remove (DELETE). The signature is already checked. */
  const photoRequest = async (/** @type {import('node:http').IncomingMessage} */ req, /** @type {import('node:http').ServerResponse} */ res,
    /** @type {URL} */ url, /** @type {Buffer} */ body) => {
    if (req.method === 'PUT') return sendJson(res, 200, photoSync.put(url, body));
    if (req.method === 'DELETE') return sendJson(res, 200, photoSync.remove(url));
    return sendJson(res, 405, { error: 'Methode nicht erlaubt' });
  };

  /** Handle a request on the guest port. */
  const publicRequest = async (/** @type {import('node:http').IncomingMessage} */ req, /** @type {import('node:http').ServerResponse} */ res) => {
    const z = splitPath(req.url);
    if (z && z.path === '/health' && (req.method === 'GET' || req.method === 'HEAD')) return health(res, req.method === 'HEAD');
    // The short deadline applies to every request, also uploads: only after login, quota and readiness does the upload lift it (see http-helpers.js).
    // An upload that fails before that leaves its body unread: then the connection is closed after the response.
    const deadline = setTimeout(() => req.destroy(), ctx.config.bodyDeadlineMs || BODY_DEADLINE_MS);
    deadline.unref();
    rememberShortDeadline(req, deadline);
    res.once('close', () => clearTimeout(deadline));
    if (z && req.method === 'POST' && UPLOAD_PATH.test(z.path)) res.once('finish', () => { if (res.statusCode >= HTTP_ERROR_AB) req.socket?.destroy(); });
    if (z && await guest.handleRequest(req, res, z.path)) return undefined;
    return guest.notFound(req, res, z ? z.path : '');
  };

  return { isPublic: wrap(publicRequest), internal: wrap(internalRequest) };
}

/**
 * A state of the app (/sync/state) is logged with the wish number, state and revision, a rejected one with the status (j11-2): without names and texts.
 * @param {ReturnType<typeof createLog>} log
 * @param {string} path
 * @param {any} body
 * @param {() => any} run the action
 * @returns {any} Answer of the action
 */
function loggedState(log, path, body, run) {
  if (path !== '/sync/state') return run();
  const ref = String(body && body.ref).slice(0, REF_LENGTH);
  try {
    const answer = run();
    log('state_set', { ref, state: body && body.state, rev: answer && answer.rev });
    return answer;
  } catch (error) {
    log('state_rejected', { ref, status: /** @type {any} */ (error)?.status });
    throw error;
  }
}

/**
 * Reader for a request in internal names, whatever dialect it came in: the body (JSON) and the address with translated query keys.
 * @param {9|10|11} dialect
 * @param {string} internalPath
 * @param {URL} url Address as it arrived
 * @returns {{ parse: (buf: Buffer) => any, url: URL }}
 */
function internalReaders(dialect, internalPath, url) {
  return { parse: (buf) => bodyToInternal(dialect, internalPath, jsonBody(buf)), url: urlToInternal(url, internalPath, dialect) };
}

/**
 * Wrap a request function so that no error ends the process: known errors with a status, everything else as 500 without details.
 * @param {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<unknown>} f
 * @returns {import('node:http').RequestListener}
 */
export function wrap(f) {
  return (req, res) => {
    f(req, res).catch((raw) => {
      // Disk errors outside database transactions (creating, renaming a file …): 507 instead of 500 (bt11-13)
      const full = !(raw instanceof RequestError) && isPlateFull(raw);
      const e = full ? Object.assign(new RequestError(HTTP_PLATE_FULL, 'Der Gast-Zugang hat gerade keinen Speicher frei. Versuche es später noch einmal.'),
        { closeAfter: true }) : raw;
      const known = e instanceof RequestError;
      if (full) console.error(`${new Date().toISOString()} gateway disk_full (Die Platte des Gast-Zugangs ist voll: bitte Platz schaffen)`);
      else if (!known) console.error(`${new Date().toISOString()} gateway request_error ${cutText(String(e && e.message).replace(/\p{Cc}+/gu, ' '), 200)}`);
      if (!res.headersSent) sendJson(res, known ? e.status : 500, { error: known ? e.message : 'Fehler', ...(known ? e.extra : {}) });
      if (known && (e.status === 413 || e.closeAfter)) res.once('finish', () => req.socket?.destroy());
    });
  };
}
