// Shared source for app and gateway (concept 4.1): gateway/lib/ip-shorten.js is an identical copy (check: node layerholm/shared/sync-check.mjs).
// Shortened internet addresses: wherever an address can live longer than seven days (service log of the machine, log of the app), only the short form is kept.
import net from 'node:net';

const IPV6_GROUPS_KEEP = 3;
const IPV6_GROUPS = 8;
const BYTE_BITS = 8;
const HEX_BASE = 16;

/**
 * The two groups of an IPv4 tail inside an IPv6 address.
 * @param {string} v4
 * @returns {string[]}
 */
function ipv4Groups(v4) {
  const [a, b, c, d] = v4.split('.').map(Number);
  return [((a << BYTE_BITS) | b).toString(HEX_BASE), ((c << BYTE_BITS) | d).toString(HEX_BASE)];
}

/**
 * All eight groups of an IPv6 address ("::" expanded, f3d3-08), without leading zeros.
 * @param {string} address valid IPv6 address
 * @returns {string[]}
 */
function ipv6Groups(address) {
  const [head, end] = address.split('::');
  /** Groups of one part (an attached IPv4 part counts as two). */
  const parts = (/** @type {string|undefined} */ t) => (t ? t.split(':').flatMap((g) => (g.includes('.') ? ipv4Groups(g) : [g])) : []);
  const front = parts(head);
  const back = end === undefined ? [] : parts(end);
  const middle = end === undefined ? [] : Array(Math.max(0, IPV6_GROUPS - front.length - back.length)).fill('0');
  return [...front, ...middle, ...back].map((g) => g.replace(/^0+(?=.)/, '').toLowerCase());
}

/**
 * Shorten an address for logs: IPv4 without the last byte (a.b.c.0), IPv6 only the first three groups (a:b:c::), anything else "unknown".
 * @param {unknown} address
 * @returns {string}
 */
export function shortenAddress(address) {
  const a = String(address ?? '');
  const v4 = a.match(/^(?:::ffff:)?(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/i);
  if (v4) return `${v4[1]}.0`;
  if (net.isIPv6(a)) return `${ipv6Groups(a).slice(0, IPV6_GROUPS_KEEP).join(':')}::`;
  return a ? 'unknown' : '';
}
