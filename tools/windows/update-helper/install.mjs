// Runs the checked setup without a window and makes sure that Layerholm runs again afterwards.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { installedVersion, serviceValue } from './request.mjs';
import { rename } from './rename.mjs';

/** Exit code of the setup: the new version did not start, the previous one is back and runs (layerholm.iss, CurStepChanged) */
const ROLLED_BACK = 10;
const SETUP_MS = 30 * 60 * 1000;
const COMMAND_MS = 2 * 60 * 1000;
const HEALTH_TRIES = 40;
const HEALTH_MS = 2000;
const PAUSE_MS = 1000;
const APP_USERS = ['*S-1-5-18:F', '*S-1-5-32-544:F'];
const SYSTEM32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');

/** @param {number} ms */
const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });

/** Run a program and wait. @param {string} program @param {string[]} args @returns {void} */
function command(program, args) { spawnSync(program, args, { windowsHide: true, stdio: 'ignore', timeout: COMMAND_MS }); }

/**
 * End a program that takes too long, with everything it started: the setup works in a second program, which would go on copying.
 * @param {import('node:child_process').ChildProcess} child
 * @param {number} ms
 * @returns {void}
 */
export function endAfter(child, ms) {
  const timer = setTimeout(() => command(path.join(SYSTEM32, 'taskkill.exe'), ['/T', '/F', '/PID', String(child.pid)]), ms);
  for (const event of ['error', 'close']) child.on(event, () => clearTimeout(timer));
}

/**
 * Arguments of the setup: silent, into the folder of this helper, and the helper stays. After a folder change that was rolled back, Windows
 * remembers the other folder and the other choice.
 * @param {string} root program folder
 * @param {string} log
 * @returns {string[]}
 */
export const setupArguments = (root, log) => ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/SP-', `/DIR=${root}`, '/MERGETASKS=updatehelper', `/LOG=${log}`];

/**
 * Run the setup. Tasks, data folder, port and access stay as chosen before: the setup reads them from the last installation.
 * @param {{ root: string, setup: string, log: string, temp: string }} v
 * @returns {Promise<{ code: number|null, blocked: boolean }>} code null = ended from outside or did not start; blocked = Windows did not let it start
 */
export function setupRun({ root, setup, log, temp }) {
  return new Promise((done) => {
    const blocked = () => done({ code: null, blocked: true });
    let child;
    try {
      child = spawn(setup, setupArguments(root, log),
        { stdio: 'ignore', windowsHide: true, env: { ...process.env, TEMP: temp, TMP: temp } });
    } catch { blocked(); return; /* Node throws at once for most reasons Windows can have, only a few arrive as the event "error" */ }
    endAfter(child, SETUP_MS);
    child.on('error', blocked);
    child.on('close', (code) => done({ code, blocked: false }));
  });
}

/** Does the app answer twice in a row? @param {number} port @param {number} [tries] @returns {Promise<boolean>} */
export async function healthy(port, tries = HEALTH_TRIES) {
  let hits = 0;
  for (let i = 0; i < tries; i++) {
    try {
      const answer = await fetch(`http://127.0.0.1:${port}/health`, { redirect: 'manual', signal: AbortSignal.timeout(HEALTH_MS) });
      await answer.body?.cancel();
      hits = answer.ok ? hits + 1 : 0;
    } catch { hits = 0; /* not up yet */ }
    if (hits > 1) return true;
    await pause(PAUSE_MS);
  }
  return false;
}

/**
 * An aborted setup leaves the program folder half copied and the good version in app.old: put that one back. The new version never started then,
 * so the data are untouched.
 * @param {string} root program folder
 * @returns {void}
 */
export function foldersBack(root) {
  const [app, old, older] = ['app', 'app.old', 'app.older'].map((n) => path.join(root, n));
  const half = !fs.existsSync(path.join(app, 'server.js')) || fs.existsSync(path.join(app, '.setup-running'));
  if (!half || !fs.existsSync(path.join(old, 'server.js'))) return;
  fs.rmSync(app, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 });
  rename(old, app);
  if (fs.existsSync(older)) rename(older, old);
}

/** The services of Layerholm: name, service program, the folder it may write (variable in its description) and its logs */
const SERVICES = [
  { id: 'Layerholm', file: 'layerholm-service', data: 'DATA_DIR', logs: 'logs', account: false },
  { id: 'LayerholmGateway', file: 'layerholm-gateway-service', data: 'GATEWAY_DATA_DIR', logs: 'logs-gateway', account: true },
];
/** @param {string} root @returns {typeof SERVICES} the services this installation has */
const servicesOf = (root) => SERVICES.filter((s) => ['exe', 'xml'].every((end) => fs.existsSync(path.join(root, `${s.file}.${end}`))));

/**
 * Give a service its rights again. The setup takes all rights of the program folder away before it copies and grants them after it (layerholm.iss,
 * SecureFolders and [Run]); without them the service cannot open its log and ends.
 * @param {string} root program folder
 * @param {typeof SERVICES[number]} service
 * @returns {void}
 */
function rightsBack(root, service) {
  const account = `NT SERVICE\\${service.id}`;
  /** Change rights. @param {string} entry @param {string[]} change */
  const rights = (entry, ...change) => { if (entry && fs.existsSync(entry)) command(path.join(SYSTEM32, 'icacls.exe'), [entry, ...change]); };
  const xml = fs.readFileSync(path.join(root, `${service.file}.xml`), 'utf8');
  const data = serviceValue(xml, service.data);
  for (const folder of [path.join(root, service.logs), data]) rights(folder, '/grant', `${account}:(OI)(CI)M`);
  // the key for the gateway stays readable for the app only
  if (data && !service.account) rights(path.join(data, 'gateway-key.json'), '/inheritance:r', '/grant:r', ...APP_USERS, `${account}:R`, '/L');
  // what the helper writes stays closed to other users (same rights as in update-task.ps1)
  if (!service.account) {
    rights(path.join(root, 'update-state'), '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F', `${account}:(OI)(CI)RX`);
  }
  // the gateway stays shut out of the data of the app; library and print folder may allow all users, so they need the entry themselves
  const app = serviceValue(xml, 'GATEWAY_APP_DATA');
  for (const inner of app ? ['', 'library', 'printfiles'] : []) {
    // inside the data folder a link itself, never what it points to
    const self = inner ? ['/L'] : [];
    rights(path.join(app, inner), '/remove:d', account, ...self);
    rights(path.join(app, inner), '/deny', `${account}:(OI)(CI)F`, ...self);
  }
}

/** Stop whatever the aborted setup has started already, or the program folder cannot be changed. @param {string} root @returns {void} */
function servicesStop(root) { for (const { file } of servicesOf(root).reverse()) command(path.join(root, `${file}.exe`), ['stop']); }

/**
 * Set up the services again and start them (the setup removes them before it copies). Each command that is not needed just fails.
 * @param {string} root program folder
 * @returns {void}
 */
function servicesBack(root) {
  for (const service of servicesOf(root)) {
    const shell = path.join(root, `${service.file}.exe`);
    command(shell, ['install']);
    // without its own SID the service may not write its folder
    command(path.join(SYSTEM32, 'sc.exe'), ['sidtype', service.id, 'unrestricted']);
    if (service.account) command(path.join(SYSTEM32, 'sc.exe'), ['config', service.id, 'obj=', `NT SERVICE\\${service.id}`]);
    rightsBack(root, service);
    command(shell, ['start']);
  }
}

/** Files a setup was writing when it was ended (Inno Setup gives them their name only at the end). @param {string} root @returns {void} */
function leftoversDrop(root) {
  for (const name of fs.readdirSync(root).filter((n) => /^is-[0-9A-Z]+\.tmp$/.test(n))) {
    try { fs.rmSync(path.join(root, name), { force: true }); } catch { /* still in use: harmless, the next update tries again */ }
  }
}

/**
 * After a setup that did not succeed: does the version from before run? If nothing runs, bring it back.
 * @param {{ root: string, port: number, from: string, code: number|null, repair?: (root: string) => void, tries?: number }} v repair and tries for tests
 * @returns {Promise<boolean>} true = the version from before runs
 */
export async function previousRuns({ root, port, from, code, repair = servicesBack, tries = HEALTH_TRIES }) {
  if (code !== ROLLED_BACK && !(installedVersion(root) === from && await healthy(port, Math.ceil(tries / 2)))) {
    servicesStop(root);
    foldersBack(root);
    leftoversDrop(root);
    repair(root);
  }
  return installedVersion(root) === from && healthy(port, tries);
}
