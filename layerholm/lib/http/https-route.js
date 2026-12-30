// Route /api/auth/https (admin only, never from outside): the own HTTPS on Windows, chosen on the settings page beside "who may reach Layerholm".
// GET: state for the page. PUT { on, port, cert, key }: everything is checked, then HTTPS starts, changes or stops at once; only what works is
// saved. Only Windows without a container has this section; everywhere else GET says { available: false }. The app never changes the firewall (the
// service may not), the page shows the command for it. Entry point: createReachRoute(action, deps) for /api/auth/bind, listen and https (called by auth.js).
import os from 'node:os';
import { settingSet } from '../core/setting-save.js';
import { errorText } from '../util/util.js';
import { bindState, createBindRoute } from './listen-scope.js';
import { httpsStatusRow } from './https-state.js';
import { httpsApply, httpsDeps, httpsRunning, portBusy } from './https-server.js';
import { DEFAULT_PORT, HTTPS_SETTING, WEB_PORT, HttpsRefused, checkChoice, envConfig, isWindowsApp, httpsStored, portBusyText, readChoice } from './https-choice.js';

/** Name of the firewall rule of the Windows setup, so that setup and uninstall take it away again */
export const FIREWALL_RULE = 'Layerholm (HTTPS Heimnetz)';

/** A PowerShell text in single quotes; typographic quotes end it as well. @param {string} text @returns {string} */
const psText = (text) => `'${text.replace(/['‘’‚‛]/g, '$&$&')}'`;

/**
 * The firewall rule as narrow as the one of the setup (private network, own subnet, TCP, this program, this port); an older one of the same name goes.
 * @param {number} port
 * @param {string} [program] node.exe that listens
 * @returns {string} command for PowerShell run as administrator
 */
export function firewallCommand(port, program = process.execPath) {
  return `Remove-NetFirewallRule -DisplayName ${psText(FIREWALL_RULE)} -ErrorAction SilentlyContinue; New-NetFirewallRule -DisplayName ${psText(FIREWALL_RULE)} ` +
    `-Direction Inbound -Action Allow -Protocol TCP -LocalPort ${port} -Profile Private -RemoteAddress LocalSubnet -Program ${psText(program)} | Out-Null`;
}

/** What the page shows as chosen: the stored choice, else the one of the setup (environment), else off. */
function chosen(/** @type {import('../core/types.js').Db} */ db, /** @type {NodeJS.ProcessEnv} */ env) {
  const stored = httpsStored(db);
  if (stored) return { ...stored, source: 'app' };
  const cfg = envConfig(env);
  return cfg ? { on: true, port: cfg.port, cert: cfg.cert, key: cfg.key, source: 'setup' } : { on: false, port: DEFAULT_PORT, cert: '', key: '', source: 'none' };
}

/** Port of the app over http. @returns {number} */
const httpPort = () => /** @type {import('node:net').AddressInfo} */ (httpsDeps().server.address()).port;

/** State of GET auth/https. @param {import('../core/types.js').Db} db @param {NodeJS.ProcessEnv} env */
function state(db, env) {
  const choice = chosen(db, env), running = httpsRunning(), localOnly = bindState(db, env).running === 'local';
  const host = localOnly ? 'localhost' : running?.name || os.hostname().toLowerCase();
  const address = running ? `https://${host}${running.port === WEB_PORT ? '' : `:${running.port}`}` : '';
  return { available: true, ...choice, running_port: running?.port ?? null, status: httpsStatusRow(), address, http_port: httpPort(), local_only: localOnly,
    command: running && !localOnly ? firewallCommand(running.port) : '' };
}

/** Check, start or stop, then save. @param {import('../core/types.js').Db} db @param {any} body */
async function save(db, body) {
  const choice = readChoice(body);
  if (!choice.on) await httpsApply(null);
  else {
    const cfg = checkChoice(choice, httpPort());
    if (httpsRunning()?.port !== cfg.port && await portBusy(cfg.port)) throw new HttpsRefused(portBusyText(cfg.port));
    await httpsApply(cfg);
  }
  settingSet(db, HTTPS_SETTING, choice);
  httpsDeps().event('info', 'HTTPS', choice.on ? `HTTPS in den Einstellungen eingeschaltet (Port ${choice.port})` : 'HTTPS in den Einstellungen ausgeschaltet');
}

/** One change after the other. @type {Promise<unknown>} */
let queue = Promise.resolve();
/** Run a change after those before it. @param {() => Promise<void>} change @returns {Promise<void>} */
function inTurn(change) {
  const next = queue.then(change, change);
  queue = next.catch(() => {}); // the caller gets the error; the queue goes on
  return next;
}

/**
 * The route of the own HTTPS.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, send: import('../core/types.js').SendFn,
 *   readBody: import('../core/types.js').ReadBodyFn, env?: NodeJS.ProcessEnv }} deps
 * @returns {(req: any, res: any, me: any) => Promise<boolean>}
 */
export function createHttpsRoute({ db, HttpError, send, readBody, env = process.env }) {
  /** Save the choice; refusals are a 400 with their German sentence. @param {any} body */
  async function change(body) {
    try { await inTurn(() => save(db, body)); } catch (e) {
      const said = e instanceof HttpsRefused ? e.message : /** @type {{ sentence?: string }} */ (e).sentence;
      if (said) throw new HttpError(400, said);
      console.error('HTTPS:', errorText(e)); // an error of the program or the database would otherwise leave no trace
      throw new HttpError(400, 'HTTPS lässt sich mit diesen Dateien nicht starten.');
    }
  }
  /** Route auth/https (GET, PUT). @param {any} req @param {any} res @param {any} me @returns {Promise<boolean>} */
  return async function handleHttps(req, res, me) {
    if (req.method !== 'GET' && req.method !== 'PUT') return false;
    if (!me || me.role !== 'admin') throw new HttpError(403, 'Nur für Admins');
    if (!isWindowsApp(env)) {
      if (req.method === 'PUT') throw new HttpError(409, 'HTTPS lässt sich hier nur unter Windows einstellen.');
      send(res, 200, { available: false });
      return true;
    }
    if (req.isExternal) throw new HttpError(403, 'HTTPS stellst du nur aus dem Heimnetz ein.');
    if (req.method === 'PUT') await change(await readBody(req));
    send(res, 200, state(db, env));
    return true;
  };
}

/**
 * The routes of "who may reach Layerholm": https here, bind (and its old name listen) in listen-scope.js; any other action is not one of them.
 * @param {string} action second part of the path
 * @param {Parameters<typeof createHttpsRoute>[0]} deps
 * @returns {(req: any, res: any, me: any) => Promise<boolean>}
 */
export function createReachRoute(action, deps) {
  if (action === 'https') return createHttpsRoute(deps);
  return /^(bind|listen)$/.test(action) ? createBindRoute(deps) : async () => false;
}
