// BT13B-1/-2/-5: one server per data folder, a port that does not open ends with 1 and a sentence, a read-only database too.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ok, skip, startServer, client, setFeatures, freePort, waitUntil, tempDir, APP } from './helpers.mjs';
import { start as gatewayStart, run as gatewayRun, nodeArgs, environment } from './gateway-helpers.mjs';
import { LOCK_FILE } from '../layerholm/shared/data-guard.js';

const NO_NET = { NO_BOT: '1', LAYERHOLM_HMS_URL: 'http://127.0.0.1:9/hms-off', LAYERHOLM_NO_NETWORK_PROFILE: '1', LAYERHOLM_SETUP_CODE: '0' };

/** End of a log on one line: a line of its own that starts like a failure would count as a failed check. @param {string} log @param {number} n @returns {string} */
const tail = (log, n) => log.slice(-n).replace(/\s+/g, ' ');
/** Start a process and collect its output until it ends (killed after a minute). @returns {Promise<{ code: number|null, log: string }>} */
function toEnd(argv, options) {
  const p = spawn(process.execPath, argv, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  for (const stream of [p.stdout, p.stderr]) stream?.on('data', (d) => { log += d; });
  const timer = setTimeout(() => p.kill(), 60000); // the time itself matters: a process that hangs must not hang the test
  return new Promise((r) => p.once('exit', (code) => { clearTimeout(timer); r({ code, log }); }));
}

/** Run server.js (or another script of the app) to its end. */
const run = (data, port, { args = [], script = 'server.js', host = '127.0.0.1' } = {}) => toEnd(['--disable-warning=ExperimentalWarning',
  `--import=${pathToFileURL(path.join(APP, '..', 'tests', 'network-block.mjs')).href}`, script, ...args],
{ cwd: APP, env: { ...process.env, ...NO_NET, DATA_DIR: data, PORT: String(port), HOST: host } });

// ---- 2. a second start on the same data folder, also on another port, touches nothing ----
const first = await startServer({ keepData: true });
const data = first.data;
const call = client(first.H);
await call('POST', 'auth/setup', { name: 'chef', password: 'secret123' });
await setFeatures(call, { library: true });
// a running upload: half of the body is there, the other half follows after the second start
const body = Buffer.alloc(200000, 'x');
body.write('solid big\n'); // a plausible start: the library refuses files that are no STL
let answer = null;
const upload = http.request(`${first.H}/api/library/upload?name=Big.stl`, { method: 'POST',
  headers: { 'content-type': 'application/octet-stream', 'content-length': body.length, cookie: call.jar.a, origin: first.H } }, (res) => {
  let text = '';
  res.on('data', (d) => { text += d; });
  res.on('end', () => { answer = { status: res.statusCode, text }; });
});
upload.on('error', (e) => { answer = { status: 0, text: e.message }; }); // counter-check: the old code cuts the upload off
upload.write(body.subarray(0, body.length / 2));
/** Is the unfinished upload still in the data folder? @returns {boolean} */
const partFile = () => fs.existsSync(path.join(data, 'library')) && fs.readdirSync(path.join(data, 'library'), { recursive: true }).some((f) => String(f).endsWith('.part'));
ok(await waitUntil(partFile), 'Upload läuft (halbe Datei liegt da)');
const second = await run(data, await freePort());
ok(second.code === 1, `zweiter Start endet mit 1 (${second.code})`);
ok(/läuft schon mit dem Datenordner/.test(second.log), `zweiter Start sagt „läuft schon“ (${tail(second.log, 200)})`);
ok(!/abgebrochene/.test(second.log) && !/läuft auf/.test(second.log), 'zweiter Start räumt nichts auf und öffnet keinen Port');
ok(partFile(), 'die halbe Datei des laufenden Uploads bleibt');
upload.end(body.subarray(body.length / 2));
await waitUntil(() => answer);
ok(answer?.status === 201 && JSON.parse(answer.text).size === body.length, `der Upload endet mit 201 (${answer?.status} ${answer?.text.slice(0, 120)})`);
const same = await run(data, first.port);
ok(same.code === 1 && /läuft schon/.test(same.log), 'auch mit demselben Port: „läuft schon“');
// maintenance commands stay usable next to the running app
const reset = await run(data, await freePort(), { args: ['--reset-2fa'] });
ok(reset.code === 0 && /Zwei-Faktor/.test(reset.log), `--reset-2fa neben der laufenden App (${reset.code})`);
const copy = await run(data, 0, { script: 'lib/backup/ha-backup.js' });
ok(copy.code === 0, `ha-backup.js neben der laufenden App (${copy.code}: ${tail(copy.log, 200)})`);

// ---- the lock is gone after a hard kill ----
first.srv.kill('SIGKILL');
await waitUntil(() => first.srv.exitCode !== null || first.srv.signalCode !== null);
ok(fs.existsSync(path.join(data, LOCK_FILE)), 'Sperrdatei bleibt liegen');
const again = await startServer({ data, keepData: true });
ok(again.isReady, `Start nach harter Beendigung (${tail(again.log(), 300)})`);

// ---- an ending instance: the next start waits a few seconds instead of giving up ----
const waiting = startServer({ data, keepData: true });
setTimeout(() => again.srv.kill(), 2000); // the time itself matters: the old instance ends while the next one waits for the lock
const next = await waiting;
ok(next.isReady, `Start während die alte Instanz endet (${tail(next.log(), 300)})`);
await next.stop();

// ---- 1. a port that does not open: sentence and exit code 1 ----
const blocker = http.createServer();
await new Promise((r) => blocker.listen(0, '127.0.0.1', () => r(undefined)));
const taken = /** @type {net.AddressInfo} */ (blocker.address()).port;
const busy = await run(tempDir('lh-busy-'), taken);
ok(busy.code === 1, `belegter Port: Code 1 (${busy.code})`);
ok(/Der Port \d+ ist belegt/.test(busy.log) && !/Unerwarteter Fehler/.test(busy.log), `belegter Port: deutscher Satz (${tail(busy.log, 250)})`);
blocker.close();
const nowhere = await run(tempDir('lh-addr-'), await freePort(), { host: '192.0.2.1' });
ok(nowhere.code === 1 && /Die Adresse 192\.0\.2\.1 gibt es auf diesem Gerät nicht/.test(nowhere.log), `fehlende Adresse: Code 1 und Satz (${nowhere.code})`);

// ---- 5. read-only database: sentence with the path ----
const ro = tempDir('lh-ro-');
const boot = await startServer({ data: ro, keepData: true });
await boot.stop();
const dbFile = path.join(ro, 'layerholm.db');
fs.chmodSync(dbFile, 0o444);
if (process.getuid?.() === 0) skip('schreibgeschützte Datenbank: root darf trotzdem schreiben');
else {
  const locked = await run(ro, await freePort());
  ok(locked.code === 1 && locked.log.includes(dbFile) && /nicht beschreibbar/.test(locked.log) && !/at .*\.js:\d+/.test(locked.log),
    `schreibgeschützte Datenbank: Satz mit Pfad (${locked.code}: ${tail(locked.log, 300)})`);
}
fs.chmodSync(dbFile, 0o644);
// ---- the guest gateway: the same guards ----
/** Run the gateway to its end on two ports. */
const gatewayEnd = (folder, guests, internal) => toEnd(nodeArgs(folder), { env: environment(folder, { GATEWAY_ENABLED: '1', GATEWAY_HOST: '127.0.0.1',
  GATEWAY_PORT: String(guests), GATEWAY_SYNC_PORT: String(internal) }) });
const gw = tempDir('lh-gw-');
gatewayRun(gw, {}, '--create-key');
const running = await gatewayStart(gw);
const twice = await gatewayEnd(gw, await freePort(), await freePort());
ok(twice.code === 1 && /Der Gast-Zugang läuft schon mit dem Datenordner/.test(twice.log), `zweite Pforte endet mit 1 (${twice.code}: ${tail(twice.log, 200)})`);
ok(gatewayRun(gw, {}, '--check-separation').code === 0, '--check-separation neben der laufenden Pforte');
await running.stop();
const stranger = http.createServer();
await new Promise((r) => stranger.listen(0, '127.0.0.1', () => r(undefined)));
const gwBusy = await gatewayEnd(gw, /** @type {net.AddressInfo} */ (stranger.address()).port, await freePort());
ok(gwBusy.code === 1 && /ist belegt .*GATEWAY_PORT/.test(gwBusy.log), `Pforte, belegter Port: Code 1 und Satz (${gwBusy.code}: ${tail(gwBusy.log, 200)})`);
stranger.close();
for (const d of [data, ro, gw]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 });
