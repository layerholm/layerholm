// Shared helpers for the test scripts in tests/.
// No test framework: every *-test.mjs runs on its own (node tests/<name>-test.mjs) and prints one line per check, starting with the
// result word that the runner tests/all.mjs counts (see count() there); exit code 1 on a failure.
// Server and API (always through these helpers, never with a fixed port or an own spawn/fetch: tests/all.mjs runs scripts in parallel):
//   const s = await startServer(opts)   free port, temporary data folder, network block, HMS dummy, no Telegram bot
//     opts.env        extra environment variables (e.g. { LAYERHOLM_TESSERACT: dummy })
//     opts.data       preset data folder (create and fill it with tempDir() first); removed by stop()
//     opts.keepData   stop() keeps the data folder (e.g. for a second instance on the same data)
//     opts.args       extra node arguments before server.js · opts.port only when the caller dictates it
//     opts.noPrinter  a really empty installation; otherwise the first account (POST auth/setup through client()) gets printer 1 "Drucker"
//     opts.awaitState false = do not wait for /api/auth/state (the start is meant to fail or similar)
//   s.H / s.B / s.port / s.data / s.isReady / s.srv / s.log()   origin, API address, port, data folder, reachable?, process, output
//   await s.stop()                  end the process, wait for the end, remove the data folder (unless keepData)
//   s = await s.restartServer(env?)  end the process and start again on the same data folder and port (env extends opts.env)
//   const call = client(s.H, opts)  one cookie per account: await call(m, path, body?, who = 'a', raw?)
//     raw           Content-Type: body is sent unchanged (Buffer/text) instead of as JSON
//     answer        { status, body (JSON or text), headers, text, buf } · call.jar = cookies per account (for an own fetch)
//     opts.whoFirst order call(who, m, path, body?, raw?)
//     opts.short     answer { s, j, ct, cd, buf, nosniff, headers }; j = JSON for a JSON answer (unreadable: {}), else the buffer
//     opts.strictMode answer is only the body; status >= 400 throws Error("METHOD path: status text")
//     call.plain(m, path, body?, who?, raw?)  the same cookies, always the basic form - for shared helpers such as setFeatures()
//   const { s, admin, peer } = await sharedServer()   one server for several parts of a script (merged tests)
//   await setFeatures(call, { wishes: true }, who?)   switch features like Settings > Features (answer of PUT settings)
// A missing system program: if (await fontsMissing('receipt PDFs')) …  prints one skip line once
//   and returns true - never an error.
//   pdfBody(answer) returns the PDF body and throws the message of the app on status 501 (instead of a later "undefined").
// Waiting: await waitUntil(() => condition, ms = 10000) instead of fixed sleep() times (polls every 50 ms; true = met)
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fontsPresent } from './environment.mjs';
import { tempDir } from '../tools/temp-run.mjs';
import { checked, failureNamed } from './exit-report.mjs';

// The update check is on by default: no test may ask GitHub. Every server a test starts inherits this address (nothing listens on port 9);
// tests of the check set their own dummy. tests/network-block.mjs sets the same for runs through tests/all.mjs.
process.env.LAYERHOLM_UPDATE_URL ||= 'http://127.0.0.1:9/update-off';

// Every connection of a test script to the database of the test instance waits up to 5 s on a lock instead of reporting "database is locked" at once.
// The running app writes on the side (start backup, session, log); with the default of 0 ms tests failed under load on these short
// overlaps. The setting is made on the first prepare/exec of a connection (node:sqlite cannot be replaced); whoever sets
// PRAGMA busy_timeout itself keeps its value. The connections of the app are set by the app itself (1 s), they run in their own process.
const START_TRIES = 4; // tries with a new port when the chosen one has been taken in the meantime
// A cold start takes 30 s and more when the machine is busy (250 CPU loops plus 10 parallel starts: 5 of 10 servers needed over 37 s).
// The wait ends early when the process exits, so a generous limit costs nothing for a server that fails fast. A too short limit
// made startServer() return isReady = false for a server that was still starting, and the first request then failed with "fetch failed".
const START_WAIT_MS = 120000;
const ALREADY_SET = new WeakSet();
for (const name of ['prepare', 'exec']) {
  const original = DatabaseSync.prototype[name];
  DatabaseSync.prototype[name] = /** @this {DatabaseSync} */ function (...args) {
    if (!ALREADY_SET.has(this)) {
      ALREADY_SET.add(this);
      if (this.isOpen) DatabaseSync.prototype.exec.call(this, 'PRAGMA busy_timeout = 5000');
    }
    return original.apply(this, args);
  };
}

/** Folder tests/ */
export const TESTS = path.dirname(fileURLToPath(import.meta.url));
/** Program folder layerholm/ (server.js, lib/ and public/ live there) */
export const APP = path.resolve(TESTS, '..', 'layerholm');
/** Program folder as a file:// address - for import(`${APP_URL}/lib/x.js`) */
export const APP_URL = pathToFileURL(APP).href;
/** Fixed test data (sample e-invoices, test certificate) */
export const DATA = path.join(TESTS, 'data');

/**
 * Report a check; on failure set the exit code of the script to 1.
 * @param {unknown} c condition (true = passed)
 * @param {string} m description
 * @returns {void}
 */
export function ok(c, m) {
  console.log(`${c ? 'OK ' : 'FEHLER'}  ${m}`);
  checked(m);
  if (c) return;
  failureNamed();
  process.exitCode = 1;
}

/**
 * Leave out a check on purpose (e.g. ffmpeg is missing) - does not count as a failure.
 * @param {string} m what is left out and why
 * @returns {void}
 */
export function skip(m) {
  console.log(`ÜBERSPRUNGEN  ${m}`);
}

const fontMessage = new Set();
/**
 * Are the system fonts for PDF receipts missing? If so: print a skip line once per part (naming the package) and return true.
 * @param {string} what what is not checked without a font (appears in the message)
 * @returns {Promise<boolean>} true = font is missing, leave the part out
 */
export async function fontsMissing(what) {
  if (await fontsPresent()) return false;
  if (!fontMessage.has(what)) {
    fontMessage.add(what);
    skip(`Umgebung unvollständig: fonts-dejavu-core fehlt (Debian/Ubuntu: apt install fonts-dejavu-core) – ${what} ausgelassen`);
  }
  return true;
}

/**
 * Body of a PDF answer; on status 501 ("font missing") the message of the app is thrown instead of a cryptic follow-up error.
 * @param {{ status?: number, body?: any, s?: number, j?: any }} answer answer of client() in basic form ({ status, body }) or short form ({ s, j })
 * @returns {any} PDF body
 */
export function pdfBody(answer) {
  const b = answer.body ?? answer.j;
  if ((answer.status ?? answer.s) === 501) {
    throw new Error(`PDF nicht möglich (501): ${(b && b.error) || (Buffer.isBuffer(b) ? b.toString('utf8') : String(b))}`);
  }
  return b;
}

// Working folders of the tests (tempDir(prefix)): below the run folder, removed when the script ends (tools/temp-run.mjs)
export { tempDir };

/**
 * Ask for a free port on 127.0.0.1.
 * @returns {Promise<number>} port number
 */
export function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const { port } = /** @type {net.AddressInfo} */ (s.address()); s.close(() => resolve(port)); });
  });
}

// Ports below the ephemeral range of Linux (32768+) and Windows (49152+): a port from listen(0) is handed back and taken again only
// when the gateway starts, and in that gap any outgoing connection could use it as its local port (EADDRINUSE, Linux chain 16.12.2026).
const FIXED_PORT_MIN = 20000;
const FIXED_PORT_SPAN = 12000;
const FIXED_PORT_TRIES = 50;
/** Scripts that run next to each other (tests/all.mjs) take their ports from separate parts of the range */
const PORT_SLOTS = 8;
/** Ports this process has handed out: a port counts as taken even while its server is being replaced. @type {Set<number>} */
const handedOut = new Set();

/** Part of the range for this process; without a slot from tests/all.mjs the whole range. @returns {{ min: number, span: number }} */
function portRange() {
  const slot = Number(process.env.LAYERHOLM_TEST_SLOT || NaN);
  if (!(slot >= 0 && slot < PORT_SLOTS)) return { min: FIXED_PORT_MIN, span: FIXED_PORT_SPAN };
  const span = Math.floor(FIXED_PORT_SPAN / PORT_SLOTS);
  return { min: FIXED_PORT_MIN + slot * span, span };
}

/**
 * A free port outside the ephemeral range, for a server that is started (and restarted) later on the same port.
 * @returns {Promise<number>}
 */
export async function fixedPort() {
  const { min, span } = portRange();
  for (let i = 0; i < FIXED_PORT_TRIES; i++) {
    const port = min + Math.floor(Math.random() * span);
    if (handedOut.has(port)) continue;
    const free = await new Promise((resolve) => {
      const s = net.createServer();
      s.once('error', () => resolve(false));
      s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
    });
    if (!free) continue;
    handedOut.add(port);
    return port;
  }
  return freePort();
}

/**
 * Wait until a condition holds - instead of a fixed wait time (ends after ms at the latest, the check after that decides).
 * @param {() => unknown} condition true = done (may return a promise)
 * @param {number} [ms] longest wait
 * @param {number} [interval] time between the checks
 * @returns {Promise<boolean>} true = condition met
 */
export async function waitUntil(condition, ms = 10000, interval = 50) {
  // performance.now(): some tests set Date.now to a made-up time
  for (const end = performance.now() + ms; performance.now() < end; await new Promise((r) => setTimeout(r, interval))) {
    if (await condition()) return true;
  }
  return false;
}

/**
 * Wait until the server answers on /api/auth/state.
 * @param {string} base address up to and including /api/
 * @param {number} [tries] tries of 250 ms each
 * @returns {Promise<boolean>} true = reachable
 */
export async function waitForServer(base, tries = 60) {
  return waitUntil(() => fetch(`${base}auth/state`).then(() => true, () => false), tries * 250, 250);
}

/**
 * Wait until the own server process reports that it listens on this port (the start line carries the port).
 * @param {{ srv: import('node:child_process').ChildProcess, log: () => string }} p process from processStart()
 * @param {number} port expected port
 * @param {number} [ms] longest wait
 * @returns {Promise<boolean>} false when the process ended before or the time runs out
 */
async function startLineWait(p, port, ms = START_WAIT_MS) {
  const line = new RegExp(`läuft auf http://[^\\s:]+:${port}\\b`);
  // a taken port: the server would try again for a while (shared/port-open.js), the caller takes a new port at once
  return waitUntil(() => line.test(p.log()) || /EADDRINUSE/.test(p.log()) || p.srv.exitCode !== null || p.srv.signalCode !== null, ms, 50)
    .then(() => line.test(p.log()));
}

/**
 * Start the server process (always with network block and HMS dummy - also when a test script runs on its own).
 * @param {number} port port on 127.0.0.1
 * @param {string} data data folder
 * @param {{ env?: Record<string, string>, args?: string[], dir?: string }} opts environment, arguments, program folder (dir: this clone by default)
 * @returns {{ srv: import('node:child_process').ChildProcess, exited: Promise<unknown>, log: () => string }}
 */
function processStart(port, data, opts) {
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: data, NO_BOT: '1', LAYERHOLM_HMS_URL: 'http://127.0.0.1:9/hms-off',
    LAYERHOLM_NO_NETWORK_PROFILE: '1', // no PowerShell network-profile query in test servers (a hung query stalled whole runs, netprof)
    LAYERHOLM_SETUP_CODE: '0', // most tests set up without the set-up code; tests/setup-code-test.mjs turns it on
    LAYERHOLM_PARENT_PID: String(process.pid), // tests/parent-watch.mjs: the server ends itself when this test process is gone
    ...(opts.env || {}) };
  const lock = `--import=${pathToFileURL(path.join(TESTS, 'network-block.mjs')).href}`;
  const watch = `--import=${pathToFileURL(path.join(TESTS, 'parent-watch.mjs')).href}`;
  const keep = `--import=${pathToFileURL(path.join(TESTS, 'keep-alive-preload.mjs')).href}`;
  const argv = ['--disable-warning=ExperimentalWarning', lock, watch, keep, ...(opts.args || []), 'server.js'];
  const srv = spawn(process.execPath, argv, { cwd: opts.dir || APP, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  srv.stdout.on('data', (d) => { out += d; });
  srv.stderr.on('data', (d) => { out += d; });
  const end = new Promise((r) => srv.once('exit', r));
  return { srv, exited: end, log: () => out };
}

/**
 * One part of the app that calls another before it exists (lib/core/core.js) is caught and only logged, no answer shows it: red here.
 * @param {string} log output of the server
 * @returns {void}
 */
function noEarlyCall(log) {
  const early = /^.*Core: \S+ (?:fehlt|ist keine Funktion)$/m.exec(log);
  if (early) ok(false, `the app called a part that was not there: ${early[0]}`);
}

/**
 * stop() and restartServer() for a started server.
 * @param {{ srv: import('node:child_process').ChildProcess, exited: Promise<unknown> }} p process
 * @param {number} port port
 * @param {string} data data folder
 * @param {{ env?: Record<string, string>, keepData?: boolean }} opts options of startServer()
 * @returns {{ stop: () => Promise<void>, restartServer: (env?: Record<string, string>) => Promise<any> }}
 */
function control(p, port, data, opts) {
  const end = async () => { p.srv.ref(); p.srv.kill(); await p.exited; noEarlyCall(p.log()); }; // ref: sharedServer() lets go of the process (j13-9)
  /**
    * End the process, wait for the end and remove the data folder (unless keepData).
   * @returns {Promise<void>}
   */
  const stop = async () => {
    await end();
    if (!opts.keepData) fs.rmSync(data, { recursive: true, force: true, maxRetries: 5 });
  };
  /**
    * End the process and start again on the same data folder and port.
    * @param {Record<string, string>} [env] extra environment variables
    * @returns {Promise<any>} new server object like startServer()
   */
  const restart = async (env) => {
    await end();
    return startServer({ ...opts, port, data, env: { ...(opts.env || {}), ...(env || {}) } });
  };
  return { stop, restartServer: restart };
}

/**
 * The server no longer keeps the test process alive, and is ended when the process ends.
 * @param {import('node:child_process').ChildProcess} srv
 * @returns {void}
 */
function endsWithScript(srv) {
  srv.unref();
  for (const pipe of [srv.stdout, srv.stderr]) /** @type {import('node:net').Socket} */ (pipe).unref();
  process.once('exit', () => srv.kill());
}

/** Make every printer a record as versions before 29.12.2026 left it, not created or saved by a person. @param {string} data data folder */
export async function printersAsBefore(data) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(data, 'layerholm.db'));
  try { db.exec('UPDATE printers SET added_by_user = NULL'); } finally { db.close(); }
}
/**
 * Start a Layerholm server with its own data folder (only 127.0.0.1, free port, no Telegram bot). Options: see the file header.
 * @param {{ port?: number, ports?: () => Promise<number>, dir?: string, data?: string, env?: Record<string, string>, args?: string[],
 *   keepData?: boolean, awaitState?: boolean, noPrinter?: boolean }} [opts]
 * @returns {Promise<{ srv: import('node:child_process').ChildProcess, H: string, B: string, port: number, data: string, isReady: boolean,
 *   log: () => string, stop: () => Promise<void>, restartServer: (env?: Record<string, string>) => Promise<any> }>}
 */
export async function startServer(opts = {}) {
  const data = opts.data || tempDir('lh-test-');
  const pick = opts.ports || freePort, wait = opts.awaitState !== false;
  let tries = 0, started = false, port = opts.port || await pick(), p = processStart(port, data, opts);
  // freePort() frees the port before the start: under load another process sometimes takes it in between (the dummy of a
  // parallel test). The server then fails with EADDRINUSE, but fetch reaches the other process. So the server counts as ready only
  // when its own process has printed the start line for exactly this port. On EADDRINUSE with a self-chosen port: take a new port.
  for (; wait && !opts.port && tries < START_TRIES - 1; tries++) {
    started = await startLineWait(p, port);
    if (started || !/EADDRINUSE/.test(p.log())) break;
    p.srv.kill(); await p.exited; // still trying, and it holds the lock of the data folder
    port = await pick(); p = processStart(port, data, opts);
    started = false;
  }
  const H = `http://127.0.0.1:${port}`, B = `${H}/api/`;
  if (opts.noPrinter) withoutPrinter.add(H); else withoutPrinter.delete(H);
  const ready = wait && (started || await startLineWait(p, port)) && await waitForServer(B);
  return { srv: p.srv, H, B, port, data, isReady: ready, log: p.log, ...control(p, port, data, opts) };
}

/**
 * Build a request for fetch: JSON body, or raw (Buffer/text) with an own Content-Type.
 * @param {string} m HTTP method
 * @param {unknown} body body (undefined = none)
 * @param {string} cookie cookie of the account
 * @param {string} H server address (origin like the browser)
 * @param {string} [raw] Content-Type for a raw body
 * @returns {RequestInit}
 */
function request(m, body, cookie, H, raw) {
  const headers = { 'content-type': raw || 'application/json', cookie, origin: H };
  if (body === undefined) return { method: m, headers };
  return { method: m, headers, body: raw ? /** @type {any} */ (body) : JSON.stringify(body) };
}

/**
 * Read an answer: raw bytes, text and - when possible - JSON.
 * @param {Response} r answer
 * @returns {Promise<{ status: number, body: any, headers: Headers, text: string, buf: Buffer }>}
 */
async function answerRead(r) {
  const buf = Buffer.from(await r.arrayBuffer());
  const text = buf.toString('utf8');
  let body; try { body = JSON.parse(text); } catch { body = text; }
  return { status: r.status, body, headers: r.headers, text, buf };
}

/**
 * Short form { s, j, ct, cd, buf, nosniff }: for JSON answers j is the parsed JSON (unreadable: {}), else the buffer.
 * @param {{ status: number, body: any, headers: Headers, text: string, buf: Buffer }} a answer read
 * @returns {{ s: number, j: any, ct: string, cd: string, buf: Buffer, nosniff: string | null, headers: Headers }}
 */
function shortForm(a) {
  const ct = a.headers.get('content-type') || '';
  let j = a.buf;
  if (ct.includes('json')) { try { j = JSON.parse(a.text); } catch { j = {}; } }
  return { s: a.status, j, ct, cd: a.headers.get('content-disposition') || '', buf: a.buf, nosniff: a.headers.get('x-content-type-options'), headers: a.headers };
}

/**
 * Return the answer in the chosen form; strict mode throws on status >= 400 ("METHOD path: status text").
 * @param {{ status: number, body: any, headers: Headers, text: string, buf: Buffer }} a answer read
 * @param {{ short?: boolean, strictMode?: boolean }} opts form
 * @param {string} m HTTP method (for the error message)
 * @param {string} p path (for the error message)
 * @returns {any}
 */
function answerForm(a, opts, m, p) {
  if (opts.strictMode && a.status >= 400) throw new Error(`${m} ${p}: ${a.status} ${a.text}`);
  if (opts.strictMode) return a.body;
  return opts.short ? shortForm(a) : a;
}

/**
 * The cookies of an account after an answer, as a browser keeps them: by name, a cookie with Max-Age=0 is gone. An update sets the session cookie
 * under its new name and leaves the old one, which the previous version reads after a way back.
 * @param {string} before value of the Cookie header so far
 * @param {string[]} set Set-Cookie headers of the answer
 * @returns {string}
 */
export function cookiesAfter(before, set) {
  const kept = new Map(before.split('; ').filter(Boolean).map((pair) => [pair.split('=')[0], pair]));
  for (const line of set) {
    const pair = line.split(';')[0], name = pair.split('=')[0];
    if (/;\s*max-age=0\b/i.test(line)) kept.delete(name);
    else kept.set(name, pair);
  }
  return [...kept.values()].join('; ');
}

/** Servers started with noPrinter. @type {Set<string>} */
const withoutPrinter = new Set();
/**
 * The app presets no printer. Most tests are about a workshop that has one, so it is created with the first account.
 * @param {string} H server address
 * @param {string} cookie of the new admin
 * @returns {Promise<void>}
 */
async function firstPrinter(H, cookie) {
  const list = await answerRead(await fetch(`${H}/api/printers`, request('GET', undefined, cookie, H)));
  if (Array.isArray(list.body) && !list.body.length) await (await fetch(`${H}/api/printers`, request('POST', { name: 'Drucker' }, cookie, H))).arrayBuffer();
}

/**
 * One call in basic form; remembers the cookie of the account.
 * @param {string} H server address
 * @param {Record<string, string>} jar cookies per account
 * @param {[string, string, unknown?, string?, string?]} a method, path below /api/, body, account (default "a"), Content-Type for a raw body
 * @returns {Promise<{ status: number, body: any, headers: Headers, text: string, buf: Buffer }>}
 */
async function invoke(H, jar, [m, p, body, who = 'a', raw = undefined]) {
  const r = await fetch(`${H}/api/${p}`, request(m, body, jar[who] || '', H, raw));
  const set = r.headers.getSetCookie();
  if (set.length) jar[who] = cookiesAfter(jar[who] || '', set);
  if (m === 'POST' && p === 'auth/setup' && r.ok && !withoutPrinter.has(H)) await firstPrinter(H, jar[who]);
  return answerRead(r);
}

/**
 * API calls with one cookie per account (who), origin like the browser. Options: see the file header.
 * @param {string} H server address without path
 * @param {{ whoFirst?: boolean, short?: boolean, strictMode?: boolean }} [opts] order of the arguments and form of the answer
 * @returns {((...a: any[]) => Promise<any>) & { jar: Record<string, string>, plain: (m: string, p: string, body?: unknown, who?: string, roh?: string) => Promise<any> }}
 */
export function client(H, opts = {}) {
  const jar = /** @type {Record<string, string>} */ ({});
  /** Call in basic form (m, path, body?, who = "a", raw?) -> { status, body, headers, text, buf }. */
  const base = (m, p, body, who, raw) => invoke(H, jar, [m, p, body, who, raw]);
  /**
    * One API call; arguments and answer as described in the file header.
    * @param {...any} a (m, path, body?, who?, raw?) or, with whoFirst, (who, m, path, body?, raw?)
   * @returns {Promise<any>}
   */
  const call = async (...a) => {
    const [who, m, p, body, raw] = opts.whoFirst ? a : [a[3], a[0], a[1], a[2], a[4]];
    return answerForm(await base(m, p, body, who, raw), opts, m, p);
  };
  return Object.assign(call, { jar, plain: base });
}

/**
 * One server for the parts of a merged script: `admin` sets the account up, `peer()` is a further client that is already signed in as the admin.
 * @returns {Promise<{ s: Awaited<ReturnType<typeof startServer>>, admin: ReturnType<typeof client>, peer: (opts?: Parameters<typeof client>[1]) => ReturnType<typeof client> }>}
 */
export async function sharedServer() {
  const s = await startServer();
  endsWithScript(s.srv); // a script that forgets s.stop() ends all the same instead of waiting without a word (j13-9)
  const admin = client(s.H);
  /** A further signed-in client. @param {Parameters<typeof client>[1]} [opts] */
  const peer = (opts) => { const further = client(s.H, opts); further.jar.a = admin.jar.a; return further; };
  return { s, admin, peer };
}

/**
 * Switch features like under Settings > Features: read the settings and add to ui.features.
 * @param {{ plain: (m: string, p: string, body?: unknown, who?: string) => Promise<any> }} call API caller from client()
 * @param {Record<string, boolean>} features e.g. { wishes: true }
 * @param {string} [who] account (default "a")
 * @returns {Promise<{ status: number, body: any }>} answer of PUT settings
 */
export async function setFeatures(call, features, who) {
  const st = (await call.plain('GET', 'settings', undefined, who)).body;
  return call.plain('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), ...features } } }, who);
}

/**
 * TOTP code like an authenticator app (RFC 6238, SHA-1, 6 digits, 30 s).
 * @param {string} secret Base32 key (with or without spaces)
 * @param {number} [step] time step offset (for a second, still unused code)
 * @returns {string}
 */
export function totp(secret, step = 0) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of secret.replace(/\s/g, '').toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + step));
  const h = crypto.createHmac('sha1', key).update(msg).digest();
  return String((h.readUInt32BE(h[h.length - 1] & 15) & 0x7fffffff) % 1e6).padStart(6, '0');
}

/**
 * Set up invoices: customers, jobs and quote/invoice, 19 % VAT, invented invoice details
 * (shared by the invoice and restore tests, test run 9).
 * @param {(m: string, p: string, b?: any) => Promise<any>} call strict client (throws on errors)
 * @returns {Promise<void>}
 */
export async function invoiceSetup(call) {
  const st = await call('GET', 'settings');
  const ui = st.ui || {};
  await call('PUT', 'settings', { ui: { ...ui, features: { ...(ui.features || {}), customers: true, board: true, invoicing: true } }, quote_vat_pct: 19 });
  await call('PUT', 'settings', { biz_name: 'Muster 3D', biz_owner: 'Max Muster', biz_street: 'Werkstattweg 1', biz_zip: '12345', biz_city: 'Musterstadt',
    biz_taxno: '12/345/67890', biz_email: 'rechnung@example.org', biz_iban: 'DE89 3704 0044 0532 0130 00', biz_bic: 'COBADEFFXXX', biz_pay_days: 14 });
}

/**
 * Read one row from the database of a test instance (own, read-only connection).
 * @param {string} data data folder (s.data)
 * @param {string} sql
 * @param {...any} values
 * @returns {any}
 */
export function lineRead(data, sql, ...values) {
  const d = new DatabaseSync(path.join(data, 'layerholm.db'), { readOnly: true });
  try { return d.prepare(sql).get(...values); } finally { d.close(); }
}

/**
 * Rebuild a gateway guest: shadow account (role "guest", no usable password) with a row in gateway_guests, and wishes on request.
 * There is no app way for this (M9) - the test writes into the database of the running test instance, as the gateway connection would.
 * @param {string} data data folder (s.data)
 * @param {string} name display name
 * @param {Array<Record<string, any>>} [wishes] wishes (title, status, note, link, material, color, qty, …)
 * @returns {{ userId: number, wishIds: number[] }}
 */
export function guestCreate(data, name, wishes = []) {
  const d = new DatabaseSync(path.join(data, 'layerholm.db'));
  try {
    d.exec('PRAGMA busy_timeout = 5000');
    const now = new Date().toISOString();
    const userId = Number(d.prepare("INSERT INTO users (name, pass, role, created_at) VALUES (?, 'x', 'guest', ?)").run(name, now).lastInsertRowid);
    d.exec(`CREATE TABLE IF NOT EXISTS gateway_guests (user_id INTEGER PRIMARY KEY, status TEXT NOT NULL DEFAULT 'invited', invitation_until INTEGER NOT NULL,
      expires_at INTEGER, permanent INTEGER NOT NULL DEFAULT 0, account_id TEXT, account_created_at TEXT NOT NULL)`);
    d.prepare("INSERT INTO gateway_guests (user_id, status, invitation_until, account_created_at) VALUES (?, 'active', 0, ?)").run(userId, now);
    const wishIds = wishes.map((w) => {
      const f = { status: 'new', qty: 1, ...w };
      const columns = Object.keys(f);
      const sql = `INSERT INTO wishes (user_id, user_name, created_at, updated_at, ${columns.join(', ')}) VALUES (?, ?, ?, ?, ${columns.map(() => '?').join(', ')})`;
      return Number(d.prepare(sql).run(userId, name, now, now, ...columns.map((k) => f[k])).lastInsertRowid);
    });
    return { userId, wishIds };
  } finally { d.close(); }
}

export { clientBeforeB3, clientBeforeB4 } from './legacy/old-clients.mjs';

/** A process number that no process has. The number of an ended process is given out again, on a busy machine at once. */
export const NO_PID = 2 ** 31 - 1;
