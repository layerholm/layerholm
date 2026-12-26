// Sign-in throttle (SEC-6): failed attempts per account name with address (plus a high limit per name across all addresses), per address and per invitation with address,
// in memory only (addresses are never stored).
// Entry: createThrottle(). Blocking also applies to names that do not exist – so the throttle does not reveal which accounts exist.
// Invitations count per invitation AND sender: whoever tries wrong links blocks only themselves, never the invitation of another guest.
// IPv6 addresses count as a whole /64 network (one connection has millions of addresses in it).
import net from 'node:net';

const MS_PER_MINUTE = 60000;
const MAX_ACCOUNT = 5;
/** All failed attempts with one name, regardless of the addresses (distributed attempts); so foreign attempts do not block already after five failures. */
const MAX_ACCOUNT_TOTAL = 50;
const MAX_ADDRESS = 20;
const MAX_INVITATION = 5;
const MAX_INVITATION_ADDRESS = 20;
const LOCK_MS = 15 * MS_PER_MINUTE;
const MAX_ENTRIES = 10000;
/** From this many failed attempts an entry is the last to be dropped when space runs out (a11a-x1). */
const SPARE_AB = 3;
const IPV6_GROUPS = 8;
const IPV6_PREFIX_GROUPS = 4;
const HEX_BASE = 16;
const HEX_PLACES = 4;
const BYTE_BITS = 8;

/**
 * Key of an address for the counters: IPv4 unchanged, IPv6 as /64 prefix, "::ffff:1.2.3.4" like the IPv4 address.
 * @param {string} address
 * @returns {string}
 */
export function addressKey(address) {
  const a = String(address || '').replace(/^::ffff:/i, '').toLowerCase();
  if (!net.isIPv6(a)) return a;
  const [head, end] = a.split('::');
  /** Groups of a part; an appended IPv4 part counts as two groups. */
  const groups = (/** @type {string|undefined} */ t) => (t ? t.split(':').flatMap((g) => {
    if (!g.includes('.')) return [g];
    const [b1, b2, b3, b4] = g.split('.').map(Number);
    return [((b1 << BYTE_BITS) | b2).toString(HEX_BASE), ((b3 << BYTE_BITS) | b4).toString(HEX_BASE)];
  }) : []);
  const front = groups(head);
  const back = end === undefined ? [] : groups(end);
  const all = end === undefined ? front : [...front, ...Array(Math.max(0, IPV6_GROUPS - front.length - back.length)).fill('0'), ...back];
  return `${all.slice(0, IPV6_PREFIX_GROUPS).map((g) => g.padStart(HEX_PLACES, '0')).join(':')}::/64`;
}

/**
 * Name as counter key: like the account lookup (NFC, lower case) and without whitespace at the edges (a11a-2).
 * @param {string} name
 * @returns {string}
 */
export function nameKey(name) {
  return String(name).trim().normalize('NFC').toLowerCase();
}

/**
 * Create the throttle.
 * @param {{ nowMs?: () => number, maxAccount?: number, maxAccountTotal?: number, maxAddress?: number, maxInvitation?: number, maxInvitationAddress?: number, lockMs?: number,
 *   report?: (kind: string, address: string, account?: string) => void }} [opt] report is called once when a counter reaches the limit (for the log);
 *   for the counters per account name the name (key) comes along, the gateway looks it up and writes only the number of a really existing account to the log
 * @returns {{ isBlocked: (account: string, address: string) => boolean, failure: (account: string, address: string) => void,
 *   accountBlocked: (kid: string) => boolean, accountFailure: (kid: string) => void, accountSuccess: (kid: string) => void,
 *   halfway: (account: string, address: string) => void, success: (account: string, address?: string) => void, invitationBlocked: (invitation: string, address: string) => boolean,
 *   invitationFailure: (invitation: string, address: string) => void }}
 */
export function createThrottle(opt = {}) {
  const now = opt.nowMs || Date.now;
  const maxAccount = opt.maxAccount ?? MAX_ACCOUNT;
  const maxAccountTotal = opt.maxAccountTotal ?? MAX_ACCOUNT_TOTAL;
  const maxAddress = opt.maxAddress ?? MAX_ADDRESS;
  const maxInvitation = opt.maxInvitation ?? MAX_INVITATION;
  const maxInvitationAddress = opt.maxInvitationAddress ?? MAX_INVITATION_ADDRESS;
  const lock = opt.lockMs ?? LOCK_MS;
  const report = opt.report || (() => {});
  /** @type {Map<string, { n: number, ab: number }>} */
  const counter = new Map();

  /** Read an entry; expired entries count as empty. */
  const read = (/** @type {string} */ key) => {
    const e = counter.get(key);
    return e && now() - e.ab < lock ? e : null;
  };
  /** Make room: drop expired entries; if everything is still fresh (flood with changing keys), the oldest are dropped. */
  const roomsOn = () => {
    for (const [k, e] of counter) if (now() - e.ab >= lock) counter.delete(k);
    // a11a-x1: first the entries with few failed attempts (a flood of changing keys), never first those that already block or are close to it
    for (const [k, e] of counter) {
      if (counter.size < MAX_ENTRIES) return;
      if (e.n < SPARE_AB) counter.delete(k);
    }
    for (const k of counter.keys()) {
      if (counter.size < MAX_ENTRIES) return;
      counter.delete(k);
    }
  };
  /** Count a failed attempt (the deadline starts with the last failed attempt); returns the new state. */
  const count = (/** @type {string} */ key) => {
    if (counter.size >= MAX_ENTRIES) roomsOn();
    const n = (read(key)?.n || 0) + 1;
    counter.delete(key);
    counter.set(key, { n, ab: now() });
    return n;
  };
  /** Count and report when the limit is reached. */
  const countAndReport = (/** @type {string} */ key, /** @type {number} */ limit, /** @type {string} */ kind,
    /** @type {string} */ address, /** @type {string} */ account = '') => {
    if (count(key) === limit) report(kind, address, account);
  };
  /** Address as counter key (IPv6 as /64). */
  const adr = (/** @type {string} */ a) => addressKey(a);
  /** Key for the password checks of a signed-in account (d1-n1): per account, without address and without a shared counter with other accounts. */
  const accountCounter = (/** @type {string} */ kid) => `ck:${kid}`;
  /** Key for name and address together. */
  const nameAddress = (/** @type {string} */ account, /** @type {string} */ address) => `kp:${nameKey(account)}|${adr(address)}`;
  return {
    /** Is this combination blocked right now? Per name AND address (a3cd3-01: foreign failed attempts do not block the guest), per address, and all addresses together per name. */
    isBlocked: (account, address) => (read(nameAddress(account, address))?.n || 0) >= maxAccount || (read(`a:${adr(address)}`)?.n || 0) >= maxAddress
      || (read(`k:${nameKey(account)}`)?.n || 0) >= maxAccountTotal,
    /** Record a failed attempt. */
    failure(account, address) {
      countAndReport(nameAddress(account, address), maxAccount, 'account', address, nameKey(account));
      countAndReport(`k:${nameKey(account)}`, maxAccountTotal, 'account_total', address, nameKey(account));
      countAndReport(`a:${adr(address)}`, maxAddress, 'address', address);
    },
    /** Right password, second factor still missing: counts for this name from this address only (success() resets it). */
    halfway(account, address) {
      countAndReport(nameAddress(account, address), maxAccount, 'account', address, nameKey(account));
    },
    /** Are the password checks of this signed-in account blocked? Counts only this account (d1-n1), foreign failed attempts do not block. */
    accountBlocked: (kid) => (read(accountCounter(kid))?.n || 0) >= maxAccount,
    /** Record a wrong password on change/delete (for this account only). */
    accountFailure(kid) {
      countAndReport(accountCounter(kid), maxAccount, 'account_signed_in', '');
    },
    /** Right password: reset this account's counters. */
    accountSuccess(kid) {
      counter.delete(accountCounter(kid));
    },
    /** A successful sign-in resets the counters of this name from this address (not those of the address overall, not the attempts of other addresses). */
    success(account, address = '') {
      counter.delete(nameAddress(account, address));
    },
    /** Invitation blocked? Only for this invitation from this address, or if the address has tried too many wrong links. */
    invitationBlocked: (invitation, address) => (read(`e:${invitation}|${adr(address)}`)?.n || 0) >= maxInvitation
      || (read(`ae:${adr(address)}`)?.n || 0) >= maxInvitationAddress,
    /** Record a failed attempt on an invitation. */
    invitationFailure(invitation, address) {
      countAndReport(`e:${invitation}|${adr(address)}`, maxInvitation, 'invitation', address);
      countAndReport(`ae:${adr(address)}`, maxInvitationAddress, 'invitation_address', address);
    },
  };
}
