// Shared helpers of the gateway tests: start the gateway as a real process (as in the service, with --permission) and send signed requests.
import { headersOfProtocol9, oldCommand } from './legacy/old-gateway.mjs';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { client, freePort, startServer, tempDir, TESTS, waitUntil } from './helpers.mjs';
import { signedHeaders } from '../layerholm/gateway/lib/signature.js';
import { PROTOCOL_LATEST } from '../layerholm/gateway/lib/protocol.js';
import { startWireRecorder } from './wire-recorder.mjs';

export const GATEWAY = path.resolve(TESTS, '..', 'layerholm', 'gateway');
export const START_DEADLINE_MS = 120000; // same limit as START_WAIT_MS in helpers.mjs: a start under load takes 30 s and more; the wait ends early when the process exits

if (/^(\\\\|\/\/)/.test(GATEWAY)) {
  throw new Error(`Die Pforten-Tests laufen nicht von einem UNC-Pfad (${GATEWAY}): Node --permission verträgt ihn nicht. `
    + 'Ordne den Arbeitsordner einem Laufwerksbuchstaben zu (net use oder subst) und starte von dort.');
}

/** Node arguments as in layerholm-gateway.service, plus read access to tests/ (network lock from NODE_OPTIONS);
 * dir: gateway folder (default: this clone; the comparison tests also take an older state). */
export const nodeArgs = (data, dir = GATEWAY) => ['--disable-warning=ExperimentalWarning', '--permission', `--allow-fs-read=${dir}`, `--allow-fs-read=${data}`,
  `--allow-fs-read=${TESTS}`, `--allow-fs-write=${data}`, `--import=${pathToFileURL(path.join(TESTS, 'parent-watch.mjs')).href}`,
  `--import=${pathToFileURL(path.join(TESTS, 'keep-alive-preload.mjs')).href}`, path.join(dir, 'server.js')];

/** Environment for the gateway without switches from the runner's environment. */
export const environment = (data, extra = {}) => ({ ...process.env, GATEWAY_DATA_DIR: data, LAYERHOLM_PARENT_PID: String(process.pid), ...extra });

/** Run the gateway once and return the output with the exit code (for off / without key / create key); dir: gateway folder. */
export const run = (data, extra, ...more) => runIn(GATEWAY, data, extra, ...more);

/** Like run, but with the gateway from another folder (e.g. an older state). */
export const runIn = (dir, data, extra, ...args) => {
  const r = spawnSync(process.execPath, [...nodeArgs(data, dir), ...args], { env: environment(data, extra), encoding: 'utf8', timeout: START_DEADLINE_MS });
  return { code: r.status, text: `${r.stdout}${r.stderr}` };
};

const START_TRIES = 4; // attempts with new ports if self-chosen ones have been taken in the meantime

/** Start the gateway as a process; log() returns the output. */
export function gatewayProcess(data, dir, extra, guests, internal) {
  const env = environment(data, { GATEWAY_ENABLED: '1', GATEWAY_PORT: String(guests), GATEWAY_SYNC_PORT: String(internal), GATEWAY_HOST: '127.0.0.1', ...extra });
  const p = spawn(process.execPath, nodeArgs(data, dir), { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  p.stdout.on('data', (d) => { log += d; });
  p.stderr.on('data', (d) => { log += d; });
  return { p, log: () => log };
}

/** Wait for the start line; a taken port ends the wait at once (the gateway would try again for a while, lib/port-open.js). */
async function lineOrBusy(proc, line) {
  await waitUntil(() => proc.log().includes(line) || /EADDRINUSE/.test(proc.log()) || proc.p.exitCode !== null, START_DEADLINE_MS);
  return proc.log().includes(line);
}

/** Start the gateway as a service; waits until it reports its ports. Fixed ports in extra (GATEWAY_PORT, GATEWAY_SYNC_PORT) apply, dir: gateway folder.
 * Self-chosen ports are released by freePort() before the start: if another process takes one in between, the gateway fails with EADDRINUSE and
 * starts again with new ports. It is only ready when its own process prints its start line with exactly these ports.
 * pick: source of the ports (default freePort; tests feed an occupied port in here). */
export async function start(data, extra = {}, dir = GATEWAY, pick = freePort) {
  const chosen = !extra.GATEWAY_PORT || !extra.GATEWAY_SYNC_PORT;
  let guests = 0, internal = 0, proc, ready = false;
  for (let tries = 0; tries < START_TRIES; tries++) {
    guests = extra.GATEWAY_PORT ? Number(extra.GATEWAY_PORT) : await pick();
    internal = extra.GATEWAY_SYNC_PORT ? Number(extra.GATEWAY_SYNC_PORT) : await pick();
    if (guests === internal) continue; // a freed port may be handed out again at once (Linux chain 24.12.2026)
    proc = gatewayProcess(data, dir, extra, guests, internal);
    const line = `läuft: Gäste-Port ${guests}, interner Port ${internal}`;
    ready = await lineOrBusy(proc, line);
    if (ready || !chosen || !/EADDRINUSE/.test(proc.log())) break;
    if (proc.p.exitCode === null) { proc.p.kill(); await new Promise((r) => proc.p.once('exit', r)); }
  }
  const { p, log } = proc;
  // LAYERHOLM_WIRE_RECORD=<file>: a recording proxy sits in front of the internal port (list of all names on the wire)
  const recorder = process.env.LAYERHOLM_WIRE_RECORD ? await startWireRecorder(internal, { file: process.env.LAYERHOLM_WIRE_RECORD }) : null;
  /** Stop the process and wait for it to end. */
  const stop = async () => {
    if (recorder) await recorder.stop();
    if (p.exitCode !== null || p.signalCode !== null) return;
    p.kill();
    await new Promise((r) => p.once('exit', r));
  };
  return { p, log, G: `http://127.0.0.1:${guests}`, I: recorder ? recorder.url : `http://127.0.0.1:${internal}`, running: ready && p.exitCode === null, stop };
}

/** Signed request to the internal port (protocol 11; opt.dialect 9 or 10 claims another one, for a previous gateway); opt.head changes headers after signing. */
export async function sync(I, key, route = '/sync/events', opt = {}) {
  const method = opt.httpMethod || 'GET';
  const signed = signedHeaders(key, {
    httpMethod: method, path: route, payload: opt.payload || '', now: opt.atSec, nonce: opt.nonce, protocol: opt.dialect ?? PROTOCOL_LATEST,
  });
  const head = { ...(opt.dialect === 9 ? headersOfProtocol9(signed) : signed), ...(opt.head || {}) };
  const r = await fetch(`${I}${route}`, { method, headers: head, body: opt.payload });
  return { status: r.status, text: await r.text(), head: r.headers };
}


/** Command of the app (signed) to the internal port; the sequence number makes the command ID unique. */
export async function sendCommand(I, key, number, kind, fields = {}, dialect = undefined) {
  const id = `b${number}-${crypto.randomBytes(6).toString('hex')}`;
  const old = dialect === 9; // protocol 9: German path and names of the command wrapper
  const { path: oldPath, body: oldBody } = oldCommand(id, kind, fields);
  const body = old ? oldBody : { command_id: id, kind, ...fields };
  const r = await sync(I, key, old ? oldPath : '/sync/command', { httpMethod: 'POST', payload: JSON.stringify(body), dialect });
  return { status: r.status, data: JSON.parse(r.text) };
}

/**
 * Request function for the guest port: (method, path, body, cookie) -> { status, data, text, bytes, head, cookie }.
 * The requests carry the header of the English dialect; { legacy: true } leaves it out (a page from before the English names).
 * @param {string} G address of the guest port
 * @param {{ legacy?: boolean }} [opt]
 * @returns {(method: string, route: string, body?: unknown, cookie?: string) => Promise<Record<string, any>>}
 */
export function guestRequest(G, opt = {}) {
  return async (method, route, body, cookie = '') => {
    const head = {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...(opt.legacy ? {} : { 'X-Guest-Dialect': 'en2' }),
    };
    const r = await fetch(`${G}${route}`, { method, headers: head, body: body !== undefined ? JSON.stringify(body) : undefined });
    const bytes = Buffer.from(await r.arrayBuffer());
    const text = bytes.toString('utf8');
    let data = {};
    try { data = JSON.parse(text); } catch { data = {}; } // not JSON (image, page): empty data
    return { status: r.status, data, text, bytes, head: r.headers, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
  };
}

/** Start the gateway (real process) and the app with key and interval; returns both, the app's client and the guests' request helper. */
export async function startWithApp(prefix) {
  const data = tempDir(prefix);
  run(data, {}, '--create-key');
  const keyFile = `${data}/sync-key.json`;
  const gateway = await start(data);
  const app = await startServer({ env: { GATEWAY_URL: gateway.I, GATEWAY_KEY_FILE: keyFile, GATEWAY_INTERVAL_MS: '200' } });
  /** Stop both. */
  const stopAll = async () => { await app.stop(); await gateway.stop(); };
  const call = client(app.H);
  const guest = guestRequest(gateway.G);
  return { gateway, app, call, guest, stopServers: stopAll, ...wishHelpers(call, guest) };
}

/** Invite a guest through the app and log in; returns { id, cookie }. */
export async function guestInvite(call, guest, name) {
  const e = await call('POST', 'gateway/guests', { name, permanent: true });
  if (!e.body?.path) throw new Error(`POST gateway/guests (${name}) answered without path: ${e.status} ${JSON.stringify(e.body)}`);
  const r = await guest('POST', `/api/public/invitation/${e.body.path.slice(3)}`, { password: 'Lila-Pinguin-Tanzt-77!' });
  return { id: e.body.guest.user_id, cookie: r.cookie };
}

/** Print the first line if something does not run: start of the gateway or the app failed. */
export const startError = (gateway, app) => `Start fehlgeschlagen: Gateway ${gateway.log()} App ${app.log()}`;

/** Start the gateway as a process with a new sync key; returns { data, KEY, s }. */
export async function startWithKey(prefix) {
  const data = tempDir(prefix);
  run(data, {}, '--create-key');
  const KEY = Buffer.from(JSON.parse(fs.readFileSync(path.join(data, 'sync-key.json'), 'utf8')).key, 'hex');
  return { data, GATEWAY_KEY: KEY, s: await start(data) };
}

/** Create an account via an invitation by signed command; returns the cookie of the logged-in guest. */
export async function accountPerCommand(guest, command, name, ext) {
  const token = crypto.randomBytes(18).toString('base64url');
  const invitation = { token_hash: crypto.createHash('sha256').update(token).digest('hex'), name, ext_id: ext, valid_until: Math.floor(Date.now() / 1000) + 3600 };
  await command('account_create_invitation', { ...invitation, account_expires_at: null, permanent: 0 });
  return (await guest('POST', `/api/public/invitation/${token}`, { password: 'Lila-Pinguin-Tanzt-77!' })).cookie;
}

/** Signed request of the app to the internal port; answer as { status, data, text, head } (data empty if not JSON). */
export function appRequest(I, key, dialect = undefined) {
  return async (method, route, body) => {
    const r = await sync(I, key, route, { httpMethod: method, payload: body === undefined ? undefined : JSON.stringify(body), dialect });
    let data = {};
    try { data = JSON.parse(r.text); } catch { data = {}; } // no JSON answer
    return { status: r.status, data, text: r.text, head: r.head };
  };
}

/**
 * Wait until the app has finished `rounds` more exchanges with the gateway (its status names the time of the last one): the sign for a check
 * that another exchange changes nothing.
 * @param {(...a: any[]) => Promise<any>} call app client of an administrator, answers { body }
 * @param {number} [rounds] exchanges to wait for
 * @returns {Promise<boolean>} true = they happened
 */
export async function syncRounds(call, rounds = 3) {
  /** Time of the last exchange. @returns {Promise<string>} */
  const lastSync = async () => (await call('GET', 'gateway/status')).body.last_sync;
  let last = await lastSync(), seen = 0;
  return waitUntil(async () => {
    const now = await lastSync();
    if (now !== last) { last = now; seen += 1; }
    return seen >= rounds;
  }, 30000);
}

/** Helpers for wishes: wish in the app, wish at the guest and waiting for a condition (8 s). */
export function wishHelpers(call, guest) {
  /** Wish in the app (admin's list). */
  const appWish = async (title) => ((await call('GET', 'wishes')).body.items || []).find((w) => w.title === title);
  /** Wish at the guest in the gateway. */
  const gatewayWish = async (cookie, ref) => (await guest('GET', `/api/wishes/${ref}`, undefined, cookie)).data;
  /** Waits until the condition holds. */
  const until = (f) => waitUntil(f, 8000, 150);
  return { appWish, gatewayWish, waitUntil: until };
}

/**
 * Set up the app, switch on guest gateway and wishes, and wait until the gateway is connected.
 * @param {Record<string, any>} h Result of startWithApp
 * @param {(call: any, on: Record<string, boolean>) => Promise<void>} switchOn Switch features on ('funktionen' from helpers.mjs)
 * @returns {Promise<void>}
 */
export async function setupConnected(h, switchOn) {
  if (!h.gateway.running || !h.app.isReady) throw new Error(startError(h.gateway, h.app));
  await h.call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
  await switchOn(h.call, { guest_gateway: true, wishes: true });
  if (!(await h.waitUntil(async () => (await h.call('GET', 'gateway/status')).body.connected === true))) throw new Error('Gateway not connected');
}

/**
 * Requests to the guest port of a gateway, with the dialect of the current pages.
 * @param {string} base address of the guest port
 * @returns {(method: string, route: string, body?: object, cookie?: string) => Promise<{ status: number, data: any, cookie: string }>}
 */
export function guestPort(base) {
  return async (method, route, body, cookie = '') => {
    const head = { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), 'X-Guest-Dialect': 'en2' };
    const r = await fetch(`${base}${route}`, { method, headers: head, body: body && JSON.stringify(body) });
    const text = await r.text();
    return { status: r.status, data: text.startsWith('{') ? JSON.parse(text) : {}, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
  };
}
