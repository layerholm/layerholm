// The own HTTPS server while the app runs: open, change and close it without a restart of the service. Requests and WebSocket go on to the HTTP
// server. A change never takes the old server away before the new one listens. For installations without a proxy in front (Home Assistant add-on,
// Windows, Docker). Entry points: startHttps(options) at the start (called by server.js), httpsApply(cfg) and httpsRunning() for the settings page.
import https from 'node:https';
import net from 'node:net';
import { guardIdleSockets, REQUEST_TIMEOUT_MS } from './server-start.js';
import { portProblem } from '../../shared/port-open.js';
import { errorText } from '../util/util.js';
import { httpsStateSet, httpsStatusRow } from './https-state.js';
import { envConfig, filesProblem, httpsResetApply, httpsStored, isWindowsApp, loadFiles, portBusyText } from './https-choice.js';

/** Refresh of the certificates: every twelve hours */
const CERTIFICATE_RELOAD_MS = 12 * 3600000;
/** Open connections of a closed server end after this time: the answer that switched it off still arrives */
const STOP_GRACE_MS = 1000;
/** A probe for a listening program gives up after this time */
const PROBE_MS = 1000;

/** @typedef {import('./https-choice.js').HttpsConfig} HttpsConfig */
/** @typedef {{ tls: import('node:https').Server, cfg: HttpsConfig, name: string, notAfter: number, sockets: Set<import('node:stream').Duplex>, timer?: NodeJS.Timeout }} Running */
/** @typedef {{ server: import('node:http').Server, host: string, log: (text: string) => void, event: (level: string, area: string, text: string) => void }} Deps */

/** @type {Running|null} */
let current = null;
/** @type {Deps|null} */
let deps = null;

/** What the server needs; only after the start. @returns {Deps} */
export function httpsDeps() {
  if (!deps) throw new Error('HTTPS: not set up');
  return deps;
}

/** What runs now. @returns {{ port: number, name: string }|null} */
export const httpsRunning = () => (current ? { port: current.cfg.port, name: current.name } : null);

/** Remember what the status page shows; a problem also goes into the event log. @param {import('./https-state.js').HttpsState} state @returns {void} */
function report(state) {
  httpsStateSet(state);
  const row = httpsStatusRow();
  if (row && row[0] !== 'ok') httpsDeps().log(`HTTPS ${row[1]}`);
}

/** Say why HTTPS did not start at the start of the app; the console line names no file. @param {HttpsConfig} cfg @param {any} e @returns {void} */
function startFailed(cfg, e) {
  console.error(`HTTPS nicht gestartet. ${e.sentence || 'Mehr › Status & Updates nennt den Grund.'}`);
  report({ port: cfg.port, problem: e.sentence || filesProblem(e, cfg) });
}

/** Does any program listen on the port of this computer? Windows lets a second one open 0.0.0.0 beside 127.0.0.1. @param {number} port @returns {Promise<boolean>} */
export async function portBusy(port) {
  /** @param {string} host @returns {Promise<boolean>} */
  const answers = (host) => new Promise((resolve) => {
    const socket = net.connect({ host, port, timeout: PROBE_MS });
    /** @param {boolean} busy */
    const done = (busy) => { socket.destroy(); resolve(busy); };
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
  return (await Promise.all([answers('127.0.0.1'), answers('::1')])).some(Boolean);
}

/** A server with the loaded files, not yet listening. @param {HttpsConfig} cfg @param {ReturnType<typeof loadFiles>} loaded @returns {Running} */
function create(cfg, loaded) {
  const { server } = httpsDeps();
  const tls = https.createServer({ ...loaded.options, requestTimeout: REQUEST_TIMEOUT_MS }, (req, res) => server.emit('request', req, res));
  guardIdleSockets(tls, { event: 'secureConnection' });
  /** @type {Set<import('node:stream').Duplex>} */
  const sockets = new Set();
  tls.on('connection', (socket) => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)); });
  tls.on('upgrade', (req, socket, head) => server.emit('upgrade', req, socket, head));
  // failed TLS handshakes (scanners, wrong protocol) are normal and no reason for messages
  tls.on('tlsClientError', () => {});
  return { tls, cfg, name: loaded.name, notAfter: loaded.notAfter, sockets };
}

/** Listen on the port of this server. @param {Running} next @returns {Promise<void>} rejects with the error of listen, with a German sentence in "sentence" */
function listen(next) {
  const { host } = httpsDeps(), { port, guard } = next.cfg;
  return new Promise((resolve, reject) => {
    /** @param {NodeJS.ErrnoException & { sentence?: string }} e */
    const failed = (e) => {
      e.sentence = guard && e.code === 'EADDRINUSE' ? portBusyText(port) : portProblem(e, { port, host, portName: 'HTTPS_PORT', hostName: 'HOST' });
      reject(e);
    };
    next.tls.once('error', failed);
    next.tls.listen(port, host, () => {
      next.tls.removeListener('error', failed);
      // the app keeps running over HTTP; without this handler the safety net would only print a stack
      next.tls.on('error', (e) => console.error('HTTPS:', errorText(e)));
      resolve();
    });
  });
}

/** Pick up renewed certificates (e.g. Let's Encrypt in Home Assistant). @param {Running} run @returns {void} */
function reload(run) {
  clearInterval(run.timer);
  run.timer = setInterval(() => {
    try {
      const next = loadFiles(run.cfg);
      run.tls.setSecureContext(next.options);
      Object.assign(run, { notAfter: next.notAfter, name: next.name });
      report({ port: run.cfg.port, notAfter: run.notAfter });
    } catch (e) {
      console.error('HTTPS: Zertifikat nicht lesbar');
      report({ port: run.cfg.port, notAfter: run.notAfter, stale: filesProblem(e, run.cfg) });
    }
  }, CERTIFICATE_RELOAD_MS).unref();
}

/** Close the port at once; the connections follow shortly after. @param {Running|null} run @returns {void} */
function stop(run) {
  if (!run) return;
  clearInterval(run.timer);
  run.tls.close();
  setTimeout(() => run.sockets.forEach((s) => s.destroy()), STOP_GRACE_MS).unref();
}

/** The same port keeps its server: only certificate and key change. @param {Running} run @param {HttpsConfig} cfg @param {ReturnType<typeof loadFiles>} loaded */
function swap(run, cfg, loaded) {
  run.tls.setSecureContext(loaded.options);
  Object.assign(run, { cfg, name: loaded.name, notAfter: loaded.notAfter });
  reload(run);
  report({ port: cfg.port, notAfter: loaded.notAfter });
}

/** Another port (or none before): the new server listens first, then the old one closes. @param {Running} next @returns {Promise<void>} */
async function replace(next) {
  await listen(next);
  stop(current);
  current = next;
  console.log(`HTTPS auf Port ${next.cfg.port}`);
  report({ port: next.cfg.port, notAfter: next.notAfter });
  reload(next);
}

/**
 * Make this the running HTTPS; null switches it off. When it fails, the old one stays as it was.
 * @param {HttpsConfig|null} cfg
 * @returns {Promise<void>}
 * @throws {Error} files unusable (HttpsRefused) or port not to be had (error of listen with a German "sentence")
 */
export async function httpsApply(cfg) {
  if (!cfg) {
    stop(current);
    current = null;
    httpsStateSet(null);
    return;
  }
  const loaded = loadFiles(cfg);
  if (current && current.cfg.port === cfg.port) swap(current, cfg, loaded);
  else await replace(create(cfg, loaded));
}

/** What to run at the start: on Windows the choice of the settings page counts over the environment. @returns {HttpsConfig|null} */
function startConfig(/** @type {NodeJS.ProcessEnv} */ env, /** @type {import('../core/types.js').Db|undefined} */ db, /** @type {string} */ dataDir) {
  if (!db || !isWindowsApp(env)) return envConfig(env);
  httpsResetApply(db, dataDir); // the setup chose HTTPS on purpose: its choice replaces the one stored in the app
  const stored = httpsStored(db);
  if (!stored) return envConfig(env);
  return stored.on ? { port: stored.port, cert: stored.cert, key: stored.key, guard: true } : null;
}

/**
 * Own HTTPS at the start of the app. A start before (tests) is closed.
 * @param {{ server: import('node:http').Server, host: string, env?: NodeJS.ProcessEnv, log?: Deps['log'], event?: Deps['event'],
 *   db?: import('../core/types.js').Db, dataDir?: string }} options log = warnings of HTTPS, event = event log
 * @returns {void}
 */
export function startHttps({ server, host, env = process.env, log = () => {}, event = () => {}, db, dataDir = '' }) {
  stop(current);
  current = null;
  deps = { server, host, log, event };
  httpsStateSet(null);
  const cfg = startConfig(env, db, dataDir);
  if (cfg) httpsApply(cfg).catch((e) => startFailed(cfg, e));
}
