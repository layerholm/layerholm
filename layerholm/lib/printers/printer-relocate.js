// A Bambu printer got a new IP address (feature printer_relocate, off by default): find it again with the search of discover.js.
// Only printers that are set up, switched on, out of reach for a while and have a serial number. Anyone in the network can send
// an SSDP packet with any serial number, so the packet alone never moves a printer: the device at the new address has to show
// the certificate remembered for the old address (printer-certificate.js). The TLS handshake proves that it holds the private
// key; nothing is sent over that connection, above all no access code. Without a remembered certificate the app only asks
// „übernehmen?“, with a different one it says so and changes nothing.
import { onlyView } from '../core/view-visibility.js';
import tls from 'node:tls';
import { discoverBambu, isPrivateIp } from './discover.js';
import { certificatePinned, certificateMoved, certificateForgotten } from './printer-certificate.js';
import { monoMs } from '../util/clock.js';
import { MS_PER_MINUTE } from '../util/time-units.js';
import { errorText } from '../util/util.js';
import { HttpError } from '../http/http-error.js';

/** So long a printer has to be out of reach before the app searches. */
export const DOWN_MS = 3 * MS_PER_MINUTE;
/** Pause between two searches. */
export const SEARCH_GAP_MS = 10 * MS_PER_MINUTE;
const MQTT_PORT = 8883;
const PEER_TIMEOUT_MS = 5000;
/** States in which searching makes no sense: connected, switched off, or the printer answered and refused the code. */
const NOT_LOST = new Set(['connected', 'off', 'rejected']);

/**
 * Fingerprint of the certificate at an address. Only the handshake, then the connection is closed.
 * @param {string} host
 * @returns {Promise<string|null>} null = no TLS answer
 */
export function peerFingerprint(host) {
  return new Promise((done) => {
    const sock = tls.connect({ host, port: MQTT_PORT, rejectUnauthorized: false });
    /** Close and answer. @param {string|null} fp @returns {void} */
    const end = (fp) => { sock.destroy(); done(fp); };
    sock.setTimeout(PEER_TIMEOUT_MS, () => end(null));
    sock.once('error', () => end(null));
    sock.once('secureConnect', () => end(sock.getPeerCertificate()?.fingerprint256 || null));
  });
}

/**
 * The IP was entered by hand or by a script: found address and "moved" notice belong to the old one.
 * @param {Record<string, any>} existing printer before
 * @param {Record<string, any>} change fields to write, gets the empty columns
 * @returns {void}
 */
export function forgetMoveStamp(existing, change) {
  if ('ip' in change && String(change.ip ?? '') !== String(existing.ip ?? '')) {
    Object.assign(change, { ip_before: null, ip_moved_at: null, ip_found: null, ip_found_why: null });
  }
}

/**
 * What the tile says about the address.
 * @param {{ ip?: string|null, ip_before?: string|null, ip_moved_at?: string|null, ip_found?: string|null, ip_found_why?: string|null }} row
 * @returns {{ found: string, why: string }|{ ip: string, before: string }|null}
 */
export function movedOf(row) {
  if (row.ip_found && row.ip_found !== row.ip && row.ip_found_why !== 'ignored') return { found: row.ip_found, why: row.ip_found_why || 'unproven' };
  return row.ip_moved_at && row.ip_before ? { ip: String(row.ip || ''), before: row.ip_before } : null;
}

/**
 * The overview without the addresses in „moved“: not for `Nur ansehen` (view only) and API keys, like in GET printers.
 * @param {Record<string, any>[]} overview
 * @param {any} me signed-in account
 * @returns {Record<string, any>[]}
 */
export const withoutMoved = (overview, me) => (onlyView(me) || me?.api ? overview.map((p) => ({ ...p, moved: null })) : overview);

/**
 * The periodic look for lost printers.
 * @param {{ db: import('../core/types.js').Db, functionAn: (key: string) => boolean, runtimes: Map<number, any>,
 *   printerConfig: (pid: number) => any, syncPrinters: () => void, logEvent: Function, notify: Function,
 *   discover?: () => Promise<Array<{ ip: string, serial: string }>>, peer?: (host: string) => Promise<string|null>, now?: () => number }} deps
 * @returns {{ check: () => Promise<void> }}
 */
export function createRelocate(deps) {
  const { functionAn, runtimes, printerConfig, discover = () => discoverBambu(), now = monoMs } = deps;
  /** printer → since when it is out of reach */
  const downSince = new Map();
  let searched = -Infinity, busy = false;

  /** Printers out of reach for long enough. @returns {Array<{ id: number, ip: string, serial: string }>} */
  function lost() {
    const out = [];
    for (const [id, rt] of runtimes) {
      const cfg = printerConfig(id);
      if (rt.iface !== 'bambu' || !cfg.enabled || !cfg.serial || !cfg.code || NOT_LOST.has(rt.conn.live().status)) { downSince.delete(id); continue; }
      if (!downSince.has(id)) downSince.set(id, now());
      if (now() - downSince.get(id) >= DOWN_MS) out.push({ id, ip: cfg.ip, serial: String(cfg.serial).toUpperCase() });
    }
    return out;
  }

  /** One round: search, if a printer is lost and the last search is long enough ago. @returns {Promise<void>} */
  async function check() {
    if (busy || !functionAn('printer_relocate')) return;
    const missing = lost();
    if (!missing.length || now() - searched < SEARCH_GAP_MS) return;
    searched = now();
    busy = true;
    try {
      await judgeAll(deps, missing, await discover());
    } finally { busy = false; }
  }
  return { check };
}

/**
 * Every lost printer that announces itself at another address of the home network.
 * @param {Parameters<typeof createRelocate>[0]} deps
 * @param {Array<{ id: number, ip: string, serial: string }>} missing
 * @param {Array<{ ip: string, serial: string }>} found search result
 * @returns {Promise<void>}
 */
async function judgeAll(deps, missing, found) {
  for (const printer of missing) {
    const hit = found.find((f) => f.serial.toUpperCase() === printer.serial && f.ip !== printer.ip && isPrivateIp(f.ip));
    if (hit) await judge(deps, printer, hit.ip);
  }
}

/**
 * A lost printer announces itself at another address: move it, ask, or warn.
 * @param {Parameters<typeof createRelocate>[0]} deps
 * @param {{ id: number, ip: string }} printer
 * @param {string} ip new address
 * @returns {Promise<void>}
 */
async function judge(deps, printer, ip) {
  const { db, peer = peerFingerprint } = deps;
  if (db.prepare('SELECT 1 FROM printers WHERE id <> ? AND active = 1 AND ip = ?').get(printer.id, ip)) return;
  const pinned = certificatePinned(printer.ip);
  const shown = pinned ? await peer(ip) : null;
  if (pinned && !shown) return; // nobody answers with TLS there: nothing to say yet
  const row = /** @type {any} */ (db.prepare('SELECT name, ip, ip_found, ip_found_why FROM printers WHERE id = ?').get(printer.id));
  if (!row || row.ip !== printer.ip) return; // changed by hand in the meantime
  if (pinned && shown === pinned) return move(deps, printer, row.name, ip);
  const why = pinned ? 'cert' : 'unproven';
  if (row.ip_found === ip && (row.ip_found_why === why || row.ip_found_why === 'ignored')) return; // already said
  db.prepare('UPDATE printers SET ip_found = ?, ip_found_why = ? WHERE id = ?').run(ip, why, printer.id);
  tell(deps, why === 'cert'
    ? `Unter ${ip} meldet sich ein Gerät mit der Seriennummer von ${row.name}, aber mit anderem Zertifikat. Nichts umgestellt, kein Zugangscode gesendet`
    : `${row.name} meldet sich unter ${ip} statt ${printer.ip}. Nachweisen lässt sich das nicht. Übernimm die Adresse auf der Druckerseite, wenn sie stimmt`);
}

/**
 * Proven: write the new address, take the certificate along, keep the old address.
 * @param {Parameters<typeof createRelocate>[0]} deps
 * @param {{ id: number, ip: string }} printer
 * @param {string} name
 * @param {string} ip new address
 * @returns {void}
 */
function move(deps, printer, name, ip) {
  certificateMoved(printer.ip, ip);
  deps.db.prepare('UPDATE printers SET ip = ?, ip_before = ?, ip_moved_at = ?, ip_found = NULL, ip_found_why = NULL WHERE id = ?')
    .run(ip, printer.ip, new Date().toISOString(), printer.id);
  deps.runtimes.get(printer.id)?.conn.restart();
  deps.syncPrinters();
  tell(deps, `${name} hat eine neue Adresse: ${ip} (vorher ${printer.ip}). Das Zertifikat passt, die App verbindet sich dorthin`);
}

/** Event log and notification. @param {Parameters<typeof createRelocate>[0]} deps @param {string} text @returns {void} */
function tell(deps, text) {
  const { notify, logEvent } = deps;
  logEvent('warn', 'Drucker', text);
  notify('printer_address', null, { title: 'Drucker unter neuer Adresse', hash: '#printer?t=live', text });
}

/**
 * Check every minute (the module itself decides whether it may search).
 * @param {Parameters<typeof createRelocate>[0]} deps
 * @returns {void}
 */
export function startRelocate(deps) {
  const relocate = createRelocate(deps);
  setInterval(() => { relocate.check().catch((e) => console.error('Drucker wiederfinden:', errorText(e))); }, MS_PER_MINUTE).unref();
}

/**
 * Answer of the person: adopt the found address, ignore it, or mark the "moved" notice as read.
 * @param {Record<string, any>} deps
 * @param {Record<string, any>} printer
 * @param {string} action
 * @returns {void}
 */
function answer({ db, syncPrinters, runtimes }, printer, action) {
  if (action === 'seen') { db.prepare('UPDATE printers SET ip_moved_at = NULL WHERE id = ?').run(printer.id); return; }
  if (action === 'ignore') { db.prepare("UPDATE printers SET ip_found_why = 'ignored' WHERE id = ?").run(printer.id); return; }
  // adopt: only without a remembered certificate; with another certificate the access code would go to an unknown device
  if (action !== 'adopt' || printer.ip_found_why !== 'unproven' || !printer.ip_found) throw new HttpError(409, 'Diese Adresse kann die App nicht übernehmen');
  certificateForgotten(printer.ip);
  certificateForgotten(printer.ip_found);
  db.prepare('UPDATE printers SET ip = ip_found, ip_before = ip, ip_moved_at = NULL, ip_found = NULL, ip_found_why = NULL WHERE id = ?').run(printer.id);
  runtimes.get(printer.id)?.conn.restart();
  syncPrinters();
}

/**
 * Route POST printer/moved { id, action: 'adopt'|'ignore'|'seen' } (admin only, lib/auth/auth.js).
 * @param {{ db: any, getRow: Function, readBody: Function, reply: Function, logEvent: Function, syncPrinters: () => void,
 *   runtimes: Map<number, any>, functionAn: (key: string) => boolean }} deps
 * @returns {{ POST: (route: { req: any, res: any }) => Promise<any> }}
 */
export function createMovedRoutes(deps) {
  /**
   * Take the answer.
   * @param {{ req: any, res: any }} route
   */
  async function post({ req, res }) {
    if (!deps.functionAn('printer_relocate')) throw new HttpError(403, 'Das Wiederfinden ist unter Einstellungen › Funktionen ausgeschaltet');
    const body = await deps.readBody(req);
    const printer = deps.getRow('printers', Number(body.id));
    if (!printer) throw new HttpError(404, 'Drucker nicht gefunden');
    answer(deps, printer, String(body.action));
    if (body.action === 'adopt') deps.logEvent('info', 'Drucker', `${printer.name}: Adresse ${printer.ip_found} übernommen (vorher ${printer.ip})`, req.me?.name || null);
    return deps.reply(res, 200, { ok: true });
  }
  return { POST: post };
}
