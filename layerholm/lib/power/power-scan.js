// Network scan of the power page (GET /api/power/scan?ips=...): queries addresses that are not stored yet (e.g. during setup).
// So that the server is no use as a port scanner (test run 10, a3cd3-02): only private addresses, only expected ports,
// at most SCAN_MAX addresses, at most SCAN_RATE_MAX scans per minute, every scan and every rejection is in the log.
import net from 'node:net';
import { environment } from '../core/environment.js';
import dns from 'node:dns/promises';
import { isPrivateIp } from '../inventory/spoolman.js';
import { parseSource } from './powersrc.js';

/** at most this many addresses per scan */
export const SCAN_MAX = 16;
/** at most this many scans per minute (all accounts together) */
const SCAN_RATE_MAX = 6;
const SCAN_RATE_MS = 60000;
/** Ports on which Shelly and Tasmota listen */
const SCAN_PORTS_STANDARD = [80, 8080];
const PORT_MAX = 65535;

/**
 * Allowed ports: the usual ones, plus what is in LAYERHOLM_SCAN_PORTS (comma separated, for tests and special cases).
 * @param {Record<string, string|undefined>} [env]
 * @returns {Set<number>}
 */
export function scanPorts(env = process.env) {
  const extra = String(environment('SCAN_PORTS', env) || '').split(',').map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0 && n <= PORT_MAX);
  return new Set([...SCAN_PORTS_STANDARD, ...extra]);
}

/**
 * Is the host name only in the home network? (address directly or after name resolution)
 * @param {string} host
 * @returns {Promise<boolean>}
 */
export async function hostPrivate(host) {
  if (net.isIP(host)) return isPrivateIp(host);
  const addresses = await dns.lookup(host, { all: true }).catch(() => /** @type {{ address: string }[]} */ ([])); // name not resolvable: counts as not private
  return addresses.length > 0 && addresses.every((a) => isPrivateIp(a.address));
}

/**
 * Check one source of the scan; Shelly and Tasmota need a private address and an expected port, other sources pass.
 * @param {string} key normalized source
 * @param {Set<number>} ports allowed ports
 * @returns {Promise<string|null>} reason of the rejection or null
 */
export async function scanTargetError(key, ports) {
  const source = parseSource(key);
  if (!source || (source.type !== 'shelly' && source.type !== 'tasmota')) return null;
  const [host, port] = source.id.split(':');
  if (port !== undefined && !ports.has(Number(port))) return `${source.id}: Port ${port} ist nicht erlaubt (erwartet: ${[...ports].join(', ')})`;
  return await hostPrivate(host) ? null : `${host} liegt nicht im Heimnetz. Der Scan fragt nur private Adressen ab`;
}

/**
 * Throttle for the number of scans: at most SCAN_RATE_MAX per minute.
 * @param {() => number} [now] clock (tests)
 * @returns {() => boolean} true = allowed, false = too many
 */
export function createScanThrottle(now = Date.now) {
  /** @type {number[]} */
  let times = [];
  return () => {
    const t = now();
    times = times.filter((z) => t - z < SCAN_RATE_MS);
    if (times.length >= SCAN_RATE_MAX) return false;
    times.push(t);
    return true;
  };
}

/**
 * Scan check for the server: throttle, count, targets; writes the result to the log (area "Netzscan").
 * @param {{ HttpError: import('../core/types.js').HttpErrorClass, expand: (l: string[]) => Promise<string[]>, splitSources: (v: unknown) => string[] }} deps
 * @param {{ env?: Record<string, string|undefined>, now?: () => number }} [opt]
 * @returns {(ips: string, who: string) => Promise<string[]>} returns the checked sources or throws HttpError
 */
export function createScanCheck({ HttpError, expand, splitSources }, opt = {}) {
  const ports = scanPorts(opt.env), may = createScanThrottle(opt.now);
  /**
   * Log and report the rejection.
   * @param {number} status
   * @param {string} reason
   * @param {string} who
   * @param {string} ips
   * @returns {never}
   */
  function reject(status, reason, who, ips) {
    console.warn(`Netzscan: ${who} abgewiesen (${reason}): ${String(ips).slice(0, 200)}`);
    throw new HttpError(status, reason);
  }
  return async (ips, who) => {
    if (!may()) reject(429, 'Zu viele Scans, in einer Minute wieder versuchen', who, ips);
    let sources;
    try { sources = await expand(splitSources(ips)); } catch (e) { throw new HttpError(400, e.message); }
    if (sources.length > SCAN_MAX) reject(400, `Der Scan fragt höchstens ${SCAN_MAX} Adressen ab`, who, ips);
    for (const key of sources) {
      const error = await scanTargetError(key, ports);
      if (error) reject(400, error, who, ips);
    }
    console.info(`Netzscan: ${who} fragt ${sources.length} Adresse(n) ab: ${sources.join(', ').slice(0, 200)}`);
    return sources;
  };
}
