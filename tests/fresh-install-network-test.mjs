// A freshly installed app and gateway reach out to nobody on their own, except for the search for new versions once the setup wizard
// is over. Bambu is asked only when a Bambu printer is entered, the filament database only when somebody uses it. The servers run
// with their real timers (sped up by tests/net-record.mjs) and without the address overrides of the other tests.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { APP, ok, tempDir, freePort, client, waitUntil, TESTS } from './helpers.mjs';
import * as gateway from './gateway-helpers.mjs';

const RECORD = pathToFileURL(path.join(TESTS, 'net-record.mjs')).href;
// long enough for every first timer: the longest one (update check, up to 6 min) takes 3.6 s when sped up
const QUIET_MS = 8000;
/** Wait. @param {number} ms @returns {Promise<unknown>} */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PRINTER_ADDRESS = '192.0.2.10'; // documentation address: never a real device

/** Targets the process tried to reach. @param {string} log @returns {string[]} */
const targets = (log) => [...new Set([...log.matchAll(/^NETREC (.+)$/gm)].map((m) => m[1]))].sort();

/** The environment without the overrides the test runner sets. @returns {Record<string, string>} */
function plainEnvironment() {
  const env = { ...process.env };
  for (const name of ['NODE_OPTIONS', 'NO_BOT', 'LAYERHOLM_HMS_URL', 'LAYERHOLM_UPDATE_URL', 'LAYERHOLM_REPO']) delete env[name];
  return /** @type {Record<string, string>} */ (env);
}

const port = await freePort();
const data = tempDir('lh-fresh-');
const env = { ...plainEnvironment(), PORT: String(port), HOST: '127.0.0.1', DATA_DIR: data, LAYERHOLM_NO_NETWORK_PROFILE: '1', LAYERHOLM_SETUP_CODE: '0',
  LAYERHOLM_PARENT_PID: String(process.pid) };
const watch = `--import=${pathToFileURL(path.join(TESTS, 'parent-watch.mjs')).href}`;
const app = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', `--import=${RECORD}`, watch, 'server.js'], { cwd: APP, env, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
app.stdout.on('data', (d) => { log += d; });
app.stderr.on('data', (d) => { log += d; });
const gatewayData = tempDir('lh-fresh-gw-');
ok(gateway.run(gatewayData, {}, '--create-key').code === 0, 'gateway key created');
const gate = await gateway.start(gatewayData, { NODE_OPTIONS: `--import=${RECORD}` });
try {
  ok(await waitUntil(() => log.includes(`:${port}`) || app.exitCode !== null, 60000) && app.exitCode === null, 'the app is up');
  const call = client(`http://127.0.0.1:${port}`, { strictMode: true });
  await sleep(QUIET_MS);
  ok(targets(log).length === 0, `fresh app without an account: no target (${targets(log)})`);
  ok(gate.running && targets(gate.log()).length === 0, `fresh gateway: no target (${targets(gate.log())}) ${gate.running ? '' : gate.log()}`);

  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  // what the interface loads by itself after the first sign-in
  for (const route of ['settings', 'spools', 'sorts', 'suggest', 'locations', 'ams_units', 'spool_tare', 'status', 'update', 'printer/list', 'color-table']) {
    await call('GET', route);
  }
  await sleep(QUIET_MS);
  ok(targets(log).length === 0, `first account, wizard still open: no target (${targets(log)})`);
  const status = await call('GET', 'status');
  const line = JSON.stringify(status).includes('noch nicht geladen. Sie kommt, sobald du Rollen anlegst');
  ok(line, 'status page says in plain words that the filament database is not there yet');

  await call('PUT', 'settings', { setup_wizard_done: true });
  await sleep(QUIET_MS);
  ok(String(targets(log)) === 'api.github.com', `wizard finished: only the search for new versions (${targets(log)})`);

  await call('PUT', 'printer/config', { iface: 'bambu', ip: PRINTER_ADDRESS, serial: '00M00A000000000', code: 'abcd1234', enabled: false });
  await sleep(QUIET_MS);
  ok(String(targets(log)) === 'api.github.com,e.bambulab.com', `Bambu printer entered: its error texts are fetched (${targets(log)})`);

  const began = Date.now();
  const found = await call('GET', 'filamentdb?q=polymaker');
  ok(Date.now() - began < 10000 && /noch nicht geladen|gerade geladen/.test(String(found.error)), `search without internet answers with a sentence: ${found.error}`);
  await waitUntil(() => targets(log).includes('donkie.github.io')); // the answer and the log line come through two channels, in any order
  ok(String(targets(log)) === 'api.github.com,donkie.github.io,e.bambulab.com', `the search fetches the filament database (${targets(log)})`);
  ok(targets(gate.log()).length === 0, `gateway still quiet (${targets(gate.log())})`);
} catch (e) {
  ok(false, e.stack);
  console.log(log.slice(-3000));
} finally {
  app.kill();
  if (app.exitCode === null) await new Promise((r) => app.once('exit', r));
  await gate.stop();
}
console.log(process.exitCode ? 'fresh-install-network-test: FEHLER' : 'fresh-install-network-test: alles OK');
