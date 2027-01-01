// Does an address belong to this printer? One answer for every place that compares printer addresses: typed with or without
// port and http(s)://, in any spelling, as a computer name or as an IP (Spoolman reports, network search).
import dns from 'node:dns/promises';
import net from 'node:net';
import os from 'node:os';

/** A looked-up name is asked again after this time; the last good answer stays if the next lookup fails */
const NAME_FRESH_MS = 60000;
/** A lookup that takes longer does not hold up the request */
const NAME_WAIT_MS = 3000;
/** Ports that say nothing about which device is meant: web (80, 443), Moonraker (7125), Creality (9999), Elegoo (3030), Flashforge (8898) */
const DEFAULT_PORTS = ['', '80', '443', '7125', '9999', '3030', '8898'];
/** One key for every address of this machine */
const THIS_MACHINE = 'this-machine';

/** @type {Map<string, { at: number, ips: string[] }>} */
const names = new Map();

/** Address text as a URL (scheme added if missing). @param {string} s @returns {URL|null} */
function asUrl(s) {
  const bare = net.isIPv6(s) ? `[${s}]` : s;
  try { return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(bare) ? bare : `http://${bare}`); } catch { return null; }
}

/**
 * Host and port of a printer address: "Name", "IP:Port", "http(s)://host[:port]/path".
 * @param {unknown} address as typed or as found
 * @returns {{ host: string, port: string }} host lowercase without brackets and trailing dot; empty = no address
 */
export function addressParts(address) {
  const s = String(address ?? '').trim();
  const url = s ? asUrl(s) : null;
  if (!url) return { host: '', port: '' };
  return { host: url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/(?<!\.)\.+$/, ''), port: url.port };
}

/** The addresses of the computer the app runs on. @returns {Set<string>} */
function ownIps() {
  return new Set(Object.values(os.networkInterfaces()).flat().map((x) => String(x?.address || '').toLowerCase()));
}

/** One spelling per device address; every address of this machine counts as one. @param {string} ip @returns {string} */
function ipKey(ip) {
  const bare = String(ip || '').toLowerCase().replace(/%.*$/, '').replace(/^::ffff:(?=\d+\.)/, '');
  const plain = net.isIPv6(bare) ? addressParts(bare).host : bare;
  return plain === '::1' || /^127\./.test(plain) || ownIps().has(plain) ? THIS_MACHINE : plain;
}

/** Look a name up, at most NAME_WAIT_MS long. @param {string} host @returns {Promise<string[]>} empty = not found */
async function lookUp(host) {
  const late = new Promise((resolve) => { setTimeout(resolve, NAME_WAIT_MS, []).unref(); });
  const found = dns.lookup(host, { all: true }).then((list) => list.map((x) => x.address), () => []);
  return /** @type {Promise<string[]>} */ (Promise.race([found, late]));
}

/** The IPs a host stands for. @param {string} host @returns {Promise<string[]>} */
async function hostIps(host) {
  if (net.isIP(host)) return [host];
  const known = names.get(host);
  if (known && Date.now() - known.at < NAME_FRESH_MS) return known.ips;
  const ips = await lookUp(host);
  const next = ips.length ? ips : known?.ips || [];
  names.set(host, { at: Date.now(), ips: next });
  return next;
}

/** All keys a printer address stands for, without its port. @param {unknown} address @returns {Promise<string[]>} */
export async function deviceKeys(address) {
  const { host } = addressParts(address);
  if (!host) return [];
  return [...new Set([host, ...(await hostIps(host))].map(ipKey))];
}

/**
 * Is the device that sent something the one behind this printer address? The port cannot be compared: a report comes from
 * any port of the device.
 * @param {unknown} printerAddress address of the printer
 * @param {string} senderIp address of the sender
 * @returns {Promise<boolean>}
 */
export async function isPrinterDevice(printerAddress, senderIp) {
  return (await deviceKeys(printerAddress)).includes(ipKey(senderIp));
}

/**
 * The registered printer a device found in the network is: same device and same port (a port that says nothing counts as
 * none). Two printers on one computer keep apart by their ports.
 * @param {Array<{ id: number, ip: unknown }>} printers registered printers
 * @returns {Promise<(found: unknown) => Promise<number|null>>}
 */
export async function registeredPrinters(printers) {
  /** Port for comparing. @param {unknown} address @returns {string} */
  const portOf = (address) => { const { port } = addressParts(address); return DEFAULT_PORTS.includes(port) ? '' : port; };
  const known = await Promise.all(printers.map(async (p) => ({ id: p.id, port: portOf(p.ip), keys: await deviceKeys(p.ip) })));
  return async (found) => {
    const keys = await deviceKeys(found), port = portOf(found);
    return known.find((p) => p.port === port && p.keys.some((k) => keys.includes(k)))?.id ?? null;
  };
}
