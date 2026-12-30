// Where does a request come from: home network/VPN or internet, directly or through a reverse proxy? Entry points: comesFromOutside, clientIp.
// The list of registered proxies comes from the settings (setTrustedProxies, called by createAccessFromOutside in auth.js).
import os from 'node:os';
import { isIP } from 'node:net';
import { isPrivateIp } from '../inventory/spoolman.js';
import { isPublicOwnV6 } from '../util/util.js';

// ---------- Request from outside? (internet instead of home network/VPN) ----------
/** The first four groups of a (fully written out) IPv6 address. @param {string} address @returns {string} */
const ipv6Prefix64 = (address) => address.split(':').slice(0, 4).join(':').toLowerCase();

/** /64 prefixes of the own public IPv6 addresses. @returns {string[]} */
function ownV6Prefixes() {
  return Object.values(os.networkInterfaces()).flatMap((addresses) => addresses || []).filter(isPublicOwnV6).map((iface) => ipv6Prefix64(iface.address));
}

// ---------- Reverse proxy in front ----------
// A proxy on the same machine (127.0.0.1/::1) always counts as trusted. If it runs on another device
// (Nginx Proxy Manager, Traefik, NAS reverse proxy), its address must be entered in the settings for access from outside,
// otherwise the app cannot believe its headers: what it passes on from the internet stays locked out (viaUnknownProxy).
const LOOPBACK_IPS = ['127.0.0.1', '::1'];
let trustedProxyIps = new Set(LOOPBACK_IPS);

/** Make an address comparable: trimmed, without IPv4-in-IPv6 prefix, lower case. @param {unknown} ip @returns {string} */
export const plainIp = (ip) => String(ip || '').trim().replace(/^::ffff:/, '').toLowerCase();

/**
 * Set the list of proxy addresses (from the settings, at start and after saving).
 * @param {unknown} ips list of addresses (anything else = none)
 * @returns {void}
 */
export function setTrustedProxies(ips) {
  trustedProxyIps = new Set([...LOOPBACK_IPS, ...(Array.isArray(ips) ? ips : []).map(plainIp).filter(Boolean)]);
}

/**
 * Returns true if the request comes directly from a trusted proxy.
 * @param {import('node:http').IncomingMessage} req
 * @returns {boolean} true if the request comes directly from a trusted proxy
 */
export function fromTrustedProxy(req) { return isTrustedProxyAddress(req.socket.remoteAddress); }

/** Is this address the own machine or a registered proxy? @param {unknown} address @returns {boolean} */
export function isTrustedProxyAddress(address) {
  const ip = plainIp(address);
  return trustedProxyIps.has(ip) || ip.startsWith('127.'); // all of 127/8 is the own machine
}

/**
 * Address of the caller. If the request comes from a trusted proxy, the last entry of
 * X-Forwarded-For counts (the proxy sets that one; earlier entries can be sent by the caller itself).
 * @param {import('node:http').IncomingMessage} req
 * @returns {string}
 */
export function clientIp(req) {
  const socketIp = plainIp(req.socket.remoteAddress);
  return (fromTrustedProxy(req) && forwardedFor(req)) || socketIp;
}
/** Last entry of X-Forwarded-For, the one the nearest proxy set. @param {import('node:http').IncomingMessage} req @returns {string} */
const forwardedFor = (req) => plainIp(String(req.headers['x-forwarded-for'] || '').split(',').map((part) => part.trim()).filter(Boolean).pop());

/**
 * Does a device that is not registered as a proxy pass on somebody from the internet? Then the request counts as "from outside": a proxy
 * nobody entered must not turn the internet into the home network. The header can only take rights away here, never give any.
 * @param {import('node:http').IncomingMessage} req
 * @returns {boolean}
 */
export function viaUnknownProxy(req) {
  if (fromTrustedProxy(req)) return false;
  const address = forwardedFor(req).replace(/^\[([^\]]+)\](:\d+)?$/, '$1').replace(/^([\d.]+):\d+$/, '$1'); // some proxies add the port
  return isIP(address) !== 0 && isExternalIp(address);
}

/** From the internet, directly or through a proxy? @param {import('node:http').IncomingMessage} req @returns {boolean} */
export const comesFromOutside = (req) => isExternalIp(clientIp(req)) || viaUnknownProxy(req);

/**
 * Returns true for addresses from the internet (not home network, not VPN, not the own IPv6 network)
 * @param {string|null|undefined} ip
 * @returns {boolean} true for addresses from the internet (not home network, not VPN, not the own IPv6 network)
 */
export function isExternalIp(ip) {
  const address = String(ip || '');
  if (!address || isPrivateIp(address)) return false;
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(address)) return false; // 100.64/10: VPN such as Tailscale/WireGuard CGNAT
  if (address.includes(':') && ownV6Prefixes().includes(ipv6Prefix64(address))) return false; // IPv6 from the own network
  return true;
}
