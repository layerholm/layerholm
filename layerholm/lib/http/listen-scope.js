// Who may reach Layerholm: the home network (all network cards, as before) or only this PC (127.0.0.1 and ::1).
// The choice applies at the next start of the service. Order of precedence:
//   1. the environment variable HOST (set permanently by the operator, the app does not change it),
//   2. the setting `listen_scope` (settings page, account and users section, reachability option),
//   3. the default of the Windows setup (environment variable LAYERHOLM_BIND_DEFAULT, set only for the "only this PC" choice),
//   4. home network.
// Docker and the Home Assistant add-on always stay in home network mode: the port is forwarded to the container from outside there,
// listening only on 127.0.0.1 inside the container would mean nobody can reach the app any more.
import fs from 'node:fs';
import { settingSet } from '../core/setting-save.js';

/** Name of the setting in the settings table */
export const BIND_SETTING = 'listen_scope';
/** Allowed values */
export const BIND_SCOPES = ['network', 'local'];
/** Addresses per choice */
const HOSTS = { network: ['0.0.0.0'], local: ['127.0.0.1', '::1'] };
const LOOPBACK = /^(127\.\d+\.\d+\.\d+|::1|localhost)$/i;

/**
 * @typedef {object} ListPlan
 * @property {'network'|'local'} scope chosen reachability
 * @property {string[]} hosts addresses the server binds to (the first carries HTTP and HTTPS, the others HTTP only)
 * @property {'env'|'setting'|'setup'|'default'|'platform'} source where the choice comes from
 * @property {boolean} locked the app may not change it (HOST set, or Docker/Home Assistant)
 */

/**
 * Runs the app in Docker, Podman or the Home Assistant add-on?
 * Order: LAYERHOLM_CONTAINER=1|0 decides (the image sets 1; tests set 0 or 1), then the add-on token, then the marker files
 * of Docker (/.dockerenv) and Podman (/run/.containerenv). A plain Linux host has none of them.
 * @param {NodeJS.ProcessEnv} env environment
 * @returns {boolean}
 */
export function isContainer(env = process.env) {
  if (env.LAYERHOLM_CONTAINER === '1') return true;
  if (env.LAYERHOLM_CONTAINER === '0') return false;
  if (env.SUPERVISOR_TOKEN) return true;
  const markers = ['/.dockerenv', '/run/.containerenv'];
  try { return process.platform !== 'win32' && markers.some((m) => fs.existsSync(m)); } catch { return false; } // file system not readable: assume no container
}

/**
 * Evaluate the choice.
 * @param {object} [input]
 * @param {NodeJS.ProcessEnv} [input.env] environment (default: that of the process)
 * @param {unknown} [input.stored] stored value of the setting listen_scope
 * @param {boolean} [input.container] Docker or Home Assistant (default: detected)
 * @returns {ListPlan}
 */
export function bindPlan({ env = process.env, stored = undefined, container = isContainer(env) } = {}) {
  const host = String(env.HOST || '').trim();
  if (host) return { scope: LOOPBACK.test(host) ? 'local' : 'network', hosts: [host], source: 'env', locked: true };
  if (container) return { scope: 'network', hosts: HOSTS.network, source: 'platform', locked: true };
  /** @type {'network'|'local'|null} */
  let scope = null;
  /** @type {ListPlan['source']} */
  let source = 'default';
  if (stored === 'network' || stored === 'local') { scope = stored; source = 'setting'; }
  else if (env.LAYERHOLM_BIND_DEFAULT === 'local') { scope = 'local'; source = 'setup'; }
  const chosen = scope || 'network';
  return { scope: chosen, hosts: HOSTS[chosen], source, locked: false };
}

/** Marker file the Windows setup writes into the data folder when the user chose the scope on purpose */
export const BIND_RESET_FLAG = 'listen-reset.flag';

/**
 * Apply the setup's deliberate choice: delete the stored scope setting once, then remove the flag file.
 * @param {import('../core/types.js').Db} db database
 * @param {string} dataDir data folder
 * @returns {boolean} true when the stored choice was dropped
 */
export function bindResetApply(db, dataDir) {
  const flag = `${dataDir}/${BIND_RESET_FLAG}`;
  if (!fs.existsSync(flag)) return false;
  db.prepare('DELETE FROM settings WHERE key = ?').run(BIND_SETTING);
  fs.rmSync(flag, { force: true });
  return true;
}

/**
 * Read the stored choice from the database (unreadable = no choice stored).
 * @param {import('../core/types.js').Db} db database
 * @returns {string|undefined}
 */
export function bindStored(db) {
  try {
    const row = /** @type {{ value: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(BIND_SETTING));
    return row ? JSON.parse(row.value) : undefined;
  } catch { return undefined; } // table or value unreadable: no choice stored
}

/** What was actually bound at start (for the "restart needed" hint) @type {ListPlan|null} */
let running = null;
/**
 * Remember what was bound at start.
 * @param {ListPlan} plan plan of the start
 * @returns {void}
 */
export function bindRunning(plan) { running = plan; }

/** Listening addresses that mean: every network card */
const ALL_CARDS = new Set(['0.0.0.0', '::']);
/**
 * Which of this computer's network addresses lead to the app as it runs now (p14c question 4)? All of them, none (only this PC), or the one
 * the operator set in HOST.
 * @param {string[]} ips network addresses of the computer
 * @param {string[]} [hosts] addresses the server is bound to (default: those of the start)
 * @returns {string[]}
 */
export function reachableAddresses(ips, hosts = running?.hosts) {
  if (!hosts || hosts.some((h) => ALL_CARDS.has(h))) return ips;
  return hosts.filter((h) => !LOOPBACK.test(h));
}

/**
 * State for the settings page.
 * @param {import('../core/types.js').Db} db database
 * @param {NodeJS.ProcessEnv} [env] environment
 * @returns {{ scope: 'network'|'local', running: 'network'|'local', restart_needed: boolean, locked: boolean, source: string,
 *   platform: 'windows'|'linux'|'container' }}
 */
export function bindState(db, env = process.env) {
  const plan = bindPlan({ env, stored: bindStored(db) });
  const now = running ? running.scope : plan.scope;
  return { scope: plan.scope, running: now, restart_needed: plan.scope !== now, locked: plan.locked, source: plan.source,
    platform: isContainer(env) ? 'container' : process.platform === 'win32' ? 'windows' : 'linux' };
}

/**
 * Route /api/auth/bind (admin only; auth/listen still works): read the state, save the choice. The choice applies only after a restart of the service.
 * The "home network" choice cannot be set from outside (like the external access setting): someone coming from the internet opens nothing further.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, send: import('../core/types.js').SendFn,
 *   readBody: import('../core/types.js').ReadBodyFn, env?: NodeJS.ProcessEnv }} deps
 * @returns {(req: any, res: any, me: any) => Promise<boolean>}
 */
export function createBindRoute({ db, HttpError, send, readBody, env = process.env }) {
  /** Route auth/bind (GET, PUT). @param {any} req @param {any} res @param {any} me @returns {Promise<boolean>} */
  return async function handleBind(req, res, me) {
    if (req.method !== 'GET' && req.method !== 'PUT') return false;
    if (!me || me.role !== 'admin') throw new HttpError(403, 'Nur für Admins');
    if (req.method === 'PUT') {
      const body = await readBody(req);
      const scope = body && typeof body === 'object' ? body.scope : undefined;
      if (!BIND_SCOPES.includes(scope)) throw new HttpError(400, 'Wähle „Im Heimnetz“ oder „Nur dieser PC“');
      const plan = bindPlan({ env, stored: bindStored(db) });
      if (plan.locked) throw new HttpError(409, plan.source === 'env'
        ? 'Der Betreiber hat die Adresse fest eingestellt (HOST). Hier lässt sie sich nicht ändern.'
        : 'In Docker und in Home Assistant lässt sich das nicht einstellen. Dort bestimmt der Port der Installation, wer die App erreicht.');
      if (scope === 'network' && req.isExternal) throw new HttpError(403, 'Auf „Im Heimnetz“ stellst du nur aus dem Heimnetz um.');
      settingSet(db, BIND_SETTING, scope);
    }
    send(res, 200, bindState(db, env));
    return true;
  };
}
