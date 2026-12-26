// Sign-in with users and roles.
// - On the first start there is no user: the app requires creating an admin account.
// - Passwords: scrypt with salt. Session: random token in the cookie (HttpOnly), stored in the DB only as SHA-256.
// - Roles: admin = everything · workshop = everything except settings, users, backups · view = read only.
// - There are no guests in the app (M9): they sign in only at the guest gateway. Of the role "guest" only shadow accounts of the
//   gateway guests remain in users (without a usable password, lib/gateway/gateway-guests.js); they can neither sign in nor reach a route.
// - Emergency: "node server.js --reset-password" deletes all users → the next request creates a new admin account.
// - Two-factor sign-in (TOTP, RFC 6238) with backup codes; mandatory from outside (internet), over HTTPS only, access from outside
//   only after approval in the settings.
import { monoMs } from '../util/clock.js';
import { nameKey, userByName } from '../util/name-key.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { isIP } from 'node:net';
import { shortenAddress } from '../../shared/ip-shorten.js';
import { hashPasswordAsync, passwordMatchesAsync } from '../../shared/password-hash.js';
import { checkTotp, newSecret } from '../../shared/totp.js';
import { qrMatrix } from '../util/qr.js';
import { isPrivateIp } from '../inventory/spoolman.js';
import { requireObjectBody } from '../http/routes-helper.js';
import { loginRemember } from './login-addresses.js';
import { settingSet } from '../core/setting-save.js';
import { WIZARD_OPEN } from '../core/update-check.js';
import { changelogRemember } from '../core/changelog.js';
import { startHintFields } from '../core/start-hints.js';
import { jsonOr } from '../util/util.js';
import { NO_SETUP_CODE, accountExists } from './setup-code.js';
import { createBindRoute } from '../http/listen-scope.js';

const ROLES = { admin: 'Admin', workshop: 'Werkstatt', view: 'Nur ansehen' };
/** Role of the shadow accounts of gateway guests: can never sign in, never appears in the user list */
const ROLE_GUEST = 'guest';

/**
 * @typedef {object} User row of the users table
 * @property {number} id
 * @property {string} name
 * @property {string} pass scrypt$salt$hash
 * @property {string} role key from ROLES
 * @property {string|null} totp_secret configured second factor (Base32)
 * @property {string|null} totp_pending second factor not yet confirmed
 * @property {number|null} totp_last last used time step (against reuse)
 * @property {string|null} recovery JSON list of the SHA-256 hashes of the backup codes
 * @property {string|null} [created_at] created
 * @property {string|null} [last_login] last signed in
 * @property {boolean} [api] true when signed in via API key (lib/core/interface.js)
 */

// ---------- TOTP: code and secret come from shared/totp.js (one source with the gateway) ----------
const QR_QUIET_ZONE = 4; // white border in modules so cameras find the code reliably
const QR_SVG_SIZE_PX = 220; // display size of the QR code in the setup

/**
 * SVG path of all dark modules (row by row, one square per module).
 * @param {boolean[][]} matrix square QR matrix
 * @param {number} margin border in modules
 * @returns {string}
 */
function qrPathData(matrix, margin) {
  const size = matrix.length;
  let pathData = '';
  for (let i = 0; i < size * size; i++) {
    const y = Math.floor(i / size), x = i % size;
    if (matrix[y][x]) pathData += `M${x + margin} ${y + margin}h1v1h-1z`;
  }
  return pathData;
}

/**
 * QR code as SVG (for setting up two-factor sign-in).
 * @param {string} text content (otpauth:// address)
 * @returns {string}
 * @throws {Error} if the text is too long for a QR code
 */
function qrSvg(text) {
  const matrix = qrMatrix(text), size = matrix.length, margin = QR_QUIET_ZONE;
  const pathData = qrPathData(matrix, margin);
  const box = size + 2 * margin;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}" width="${QR_SVG_SIZE_PX}" height="${QR_SVG_SIZE_PX}" shape-rendering="crispEdges">`
    + `<rect width="100%" height="100%" fill="#fff"/><path d="${pathData}" fill="#000"/></svg>`;
}

// ---------- Request from outside? (internet instead of home network/VPN) ----------
/** The first four groups of a (fully written out) IPv6 address. @param {string} address @returns {string} */
const ipv6Prefix64 = (address) => address.split(':').slice(0, 4).join(':').toLowerCase();

/** Own public IPv6 address (without link-local and ULA)? @param {import('node:os').NetworkInterfaceInfo} iface @returns {boolean} */
const isPublicOwnV6 = (iface) => iface.family === 'IPv6' && !iface.internal && !/^(fe80|fc|fd)/i.test(iface.address);

/** /64 prefixes of the own public IPv6 addresses. @returns {string[]} */
function ownV6Prefixes() {
  return Object.values(os.networkInterfaces()).flatMap((addresses) => addresses || []).filter(isPublicOwnV6).map((iface) => ipv6Prefix64(iface.address));
}

// ---------- Reverse proxy in front ----------
// A proxy on the same machine (127.0.0.1/::1) always counts as trusted. If it runs on another device
// (Nginx Proxy Manager, Traefik, NAS reverse proxy), its address must be entered in the settings for access from outside,
// otherwise the app would see every access as "from the proxy, so from the home network", and the protection for
// access from outside (e.g. mandatory two-factor sign-in) would not take effect.
const LOOPBACK_IPS = ['127.0.0.1', '::1'];
const MAX_TRUSTED_PROXIES = 10;
let trustedProxyIps = new Set(LOOPBACK_IPS);

/** Make an address comparable: trimmed, without IPv4-in-IPv6 prefix, lower case. @param {unknown} ip @returns {string} */
const plainIp = (ip) => String(ip || '').trim().replace(/^::ffff:/, '').toLowerCase();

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
function fromTrustedProxy(req) { return isTrustedProxyAddress(req.socket.remoteAddress); }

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
  if (!fromTrustedProxy(req)) return socketIp;
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',').map((part) => part.trim()).filter(Boolean).pop();
  return forwarded ? plainIp(forwarded) : socketIp;
}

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

/**
 * Encrypted (HTTPS)? Believe X-Forwarded-Proto only from a trusted proxy (otherwise anyone could claim "https").
 * @param {any} req request
 * @returns {boolean}
 */
const secure = (req) => !!req.socket.encrypted || (fromTrustedProxy(req) && req.headers['x-forwarded-proto'] === 'https');
/** For log lines (journal, app log): shortened address of the caller (the full one would stay longer than 7 days), possibly "(from outside)". @param {any} req @returns {string} */
const fromWhere = (req) => `von ${shortenAddress(clientIp(req))}${req.isExternal ? ' (von außen)' : ''}`;

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60000;
const MS_PER_HOUR = 3600000;
const SECONDS_PER_DAY = 86400;
const COOKIE = 'layerholm_session';
// Cookie name of earlier versions (data: lib/auth/legacy/session-cookie.json). It is still accepted and stays in place when the
// session moves to the current name, so the way back to an earlier version keeps the browser signed in. A new sign-in and
// signing out delete it. So a browser that holds both with different tokens signed in with an earlier version last, and its cookie counts first.
const OLD_COOKIE = JSON.parse(fs.readFileSync(new URL('./legacy/session-cookie.json', import.meta.url), 'utf8')).name;
const MAX_AGE = 365 * SECONDS_PER_DAY; // stay signed in for a year (seconds, as in the cookie)
// write "last seen" at most hourly, not on every request
const SESSION_TOUCH_MS = MS_PER_HOUR;
// if the write fails (database locked), retry only after this pause: otherwise every request pays for the lock wait
const SESSION_TOUCH_RETRY_MS = 60000;
// from this many remembered sessions on, stale entries are removed from the lastTouched cache
const TOUCHED_PRUNE_AT = 200;

/**
 * Remove stale entries from lastTouched (createAuth). An entry older than SESSION_TOUCH_MS has no effect anyway
 * (the next request updates last_seen then anyway) - without clean-up every session that ever
 * existed would stay in memory until restart. Runs only when the list has grown large.
 * @param {Map<string, number>} touched token hash → time (ms)
 * @param {number} [now]
 * @returns {void}
 */
export function pruneTouched(touched, now = monoMs()) {
  if (touched.size < TOUCHED_PRUNE_AT) return;
  const before = now - SESSION_TOUCH_MS;
  for (const [tokenHash, at] of touched) if (at < before) touched.delete(tokenHash);
}
const SESSION_TOKEN_BYTES = 32; // yields 64 hex characters (see COOKIE_RE)
const RECOVERY_CODE_COUNT = 10;
const RECOVERY_CODE_BYTES = 5; // yields 10 hex characters, shown as "abcde-12345"
const RECOVERY_CODE_HEX_LENGTH = 10;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 200;
const MAX_AGENT_LENGTH = 200;
const IPV6_GROUPS = 8;
// user list without the shadow accounts of the gateway guests (those are listed under guests)
const USERS_LIST_SQL = "SELECT u.* FROM users u WHERE u.role <> 'guest' ORDER BY sortkey(u.name)";
const CLEAR_2FA_SQL ='UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_last = NULL, recovery = NULL WHERE id = ?';
/** Token of one cookie name in the Cookie header. @param {any} req @param {string} name @returns {string|null} */
const cookieToken = (req, name) => String(req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${name}=([a-f0-9]{64})`))?.[1] ?? null;
/** Uniform wording for a failed sign-in (handleLogin) */
const LOGIN_WRONG = 'Name oder Passwort falsch.';

// ---------- Passwords and backup codes ----------
/** SHA-256 als Hex. @param {string} text @returns {string} */
const sha256Hex = (text) => crypto.createHash('sha256').update(text).digest('hex');
/** Public view of a user (without password and keys). @param {any} user @returns {object|null} */
const publicUser = (user) => (user ? { id: user.id, name: user.name, role: user.role, role_label: ROLES[user.role] || user.role,
  last_login: user.last_login, totp: !!user.totp_secret, created_at: user.created_at || null } : null);
/** Stored hashes of the backup codes; broken list = no backup codes. @param {any} user @returns {string[]} */
const recoveryList = (user) => jsonOr(user.recovery || '[]', []);
/** Number of remaining backup codes. @param {any} user @returns {number} */
const recoveryLeft = (user) => recoveryList(user).length;
/** Session tokens the browser sent, the one of the earlier name first (see OLD_COOKIE). @param {any} req @returns {string[]} */
const tokensOf = (req) => [...new Set([cookieToken(req, OLD_COOKIE), cookieToken(req, COOKIE)])].filter((token) => token !== null);
/** Hash of the session this request is signed in with (set by userOf; empty without one). @param {any} req @returns {string} */
const ownTokenHash = (req) => req.sessionHash || '';
/** Set-Cookie line that removes a cookie. @param {string} name @returns {string} */
const removeCookie = (name) => `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
/** Set-Cookie line of the session. @param {any} req @param {string} token @returns {string} */
const sessionCookie = (req, token) => `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE}${secure(req) ? '; Secure' : ''}`;
/** The removal line of the cookie of earlier versions, only when the browser has it. @param {any} req @returns {string[]} */
const oldCookieGone = (req) => (cookieToken(req, OLD_COOKIE) ? [removeCookie(OLD_COOKIE)] : []);

/** Create the users/sessions tables and add missing columns (two-factor, mfa). @param {import('../core/types.js').Db} db @returns {void} */
function ensureAuthTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE, pass TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'workshop', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, last_login TEXT)`);
  db.exec(`CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at TEXT NOT NULL, last_seen TEXT NOT NULL, agent TEXT)`);
  const userColumns = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  // blocked_at, extended_at, permanent, password_strong: mirror of the gateway guests in their shadow account (lib/gateway/gateway-guests.js)
  for (const [column, type] of [['totp_secret', 'TEXT'], ['totp_pending', 'TEXT'], ['totp_last', 'INTEGER'], ['recovery', 'TEXT'],
    ['blocked_at', 'TEXT'], ['extended_at', 'TEXT'], ['permanent', 'INTEGER NOT NULL DEFAULT 0'], ['password_strong', 'INTEGER']]) {
    if (!userColumns.includes(column)) db.exec(`ALTER TABLE users ADD COLUMN ${column} ${type}`);
  }
  const sessionColumns = db.prepare('PRAGMA table_info(sessions)').all().map((c) => c.name);
  if (!sessionColumns.includes('mfa')) db.exec('ALTER TABLE sessions ADD COLUMN mfa INTEGER NOT NULL DEFAULT 0'); // signed in with a second factor
}

// ---------- What may each role do? ----------
// Rules: (m = HTTP method, p = path parts after /api/) → true if the rule applies
/** admin only: settings and credentials (reading the settings stays open to all, access codes never leave anyway) @type {Array<(m: string, p: string[]) => boolean>} */
const ADMIN_ONLY = [
  (m, p) => p[0] === 'users',
  (m, p) => p[0] === 'settings' && m !== 'GET',
  (m, p) => p[0] === 'printers' && m !== 'GET',
  (m, p) => p[0] === 'printer' && p[1] === 'config' && m !== 'GET',
  // switching a socket by hand has no button in the app, and the idle switch-off makes the app switch it later: both stay with the admin (s13a-4)
  (m, p) => p[0] === 'printer' && p[1] === 'power' && m !== 'GET',
  (m, p) => p[0] === 'idle' && m !== 'GET',
  (m, p) => p[0] === 'power' && m !== 'GET' && p[1] !== 'cloud',
  (m, p) => p[0] === 'power' && p[1] === 'cloud' && m !== 'GET',
  (m, p) => p[0] === 'notify' && m !== 'GET' && p[1] !== 'test',
  (m, p) => p[0] === 'ai' && (p[1] === 'settings' || p[1] === 'config') && m !== 'GET',
  (m, p) => p[0] === 'backup' || (p[0] === 'backups' && m !== 'GET'),
  (m, p) => p[0] === 'import',
  (m, p) => p[0] === 'trash' && m === 'DELETE',
  (m, p) => p[0] === 'pv' && m !== 'GET',
  (m, p) => p[0] === 'statuslight' && m !== 'GET',
  (m, p) => p[0] === 'safety' && p[1] === 'smoke' && m !== 'GET', // switch the emergency shutdown on/off, queries Home Assistant with the admin's token
  // Accounting: correcting documents and reverting payments admin only (recording a payment and issuing an invoice is allowed for workshop)
  (m, p) => p[0] === 'invoices' && m !== 'GET' && (p[2] === 'cancel' || p[2] === 'credit-note' || p[1] === 'payment'),
  (m, p) => p[0] === 'storage' && m !== 'GET', // clean-up deletes files
  (m, p) => p[0] === 'status' && m !== 'GET', // update virus signatures
  (m, p) => p[0] === 'ui' && p[1] === 'background' && m !== 'GET', // background image applies to all devices
  (m, p) => p[0] === 'ui' && p[1] === 'image' && m !== 'GET', // own print graphic likewise (audit run 9, A9b-03)
  (m, p) => p[0] === 'library' && ['relocate', 'import', 'sources'].includes(p[1]) && m !== 'GET', // storage location, foreign folders
  (m, p) => p[0] === 'purchase-receipts' && m !== 'GET' && m !== 'HEAD', // purchase receipts: details, upload/delete file (lib/billing/purchase-receipt.js)
];
/** admin only even for reading (contains keys or the whole database) @type {Array<(m: string, p: string[]) => boolean>} */
const ADMIN_ALWAYS = [
  (m, p) => p[0] === 'users',
  (m, p) => p[0] === 'update', // window „Update verfügbar“: only admins install updates
  (m, p) => p[0] === 'overhead_contributions', // overhead contributions: only for you (feature "expense_share")
  (m, p) => p[0] === 'gateway', // create, block, delete guest accounts of the guest gateway (lib/gateway/gateway-guests.js)
  (m, p) => p[0] === 'scale' && p[1] === 'config',
  (m, p) => p[0] === 'printer' && p[1] === 'raw',
  (m, p) => p[0] === 'printer' && p[1] === 'config', // connection including extra camera address (often with credentials); needed only by the settings page
  (m, p) => p[0] === 'printer' && p[1] === 'discover', // serial numbers of the printers on the network
  (m, p) => p[0] === 'backup' || p[0] === 'backups',
  (m, p) => p[0] === 'offsite', // target and user of the backup copy
  (m, p) => p[0] === 'backup-plan', // full backup, retention, overview (lib/backup/backup.js)
  (m, p) => p[0] === 'receipt-archive', // target and user of the receipt archive; filing creates files with customer data
  (m, p) => p[0] === 'homeassistant', // broker and user for Home Assistant
  (m, p) => p[0] === 'spoolmanapi', // approval of the Spoolman interface
  (m, p) => p[0] === 'import', // spool import (creates many entries)
  (m, p) => p[0] === 'log', // log (who changed what, error messages)
  (m, p) => p[0] === 'comfort' && p[1] === 'all.zip', // all data as Excel/CSV
  (m, p) => p[0] === 'diagnosis', // record raw printer data (lib/core/diagnosis.js) - admin only even for reading
  (m, p) => p[0] === 'storage' && p[1] === 'files', // file list for clean-up (names, assignment to prints) - admin only even for reading
];
// What an API key (scripts, Home Assistant, AI assistant) must NEVER do, even with write permission: anything that triggers something on printers,
// outlets or heaters. A human should always do that in the app, with a confirmation prompt.
/** @type {Array<(m: string, p: string[]) => boolean>} */
const API_NEVER = [
  (m, p) => p[0] === 'printer' && m !== 'GET', // control, outlet, AMS slot, printer settings
  (m, p) => p[0] === 'power' && m !== 'GET',
  (m, p) => p[0] === 'update' && m !== 'GET', // „Jetzt prüfen“, „Später“, „Überspringen“: a person in the app
  // Idle shutdown: afterwards the app switches the printer outlet off itself - that is switching the outlet
  (m, p) => p[0] === 'idle' && m !== 'GET',
  (m, p) => p[0] === 'safety' && m !== 'GET', // emergency off, dryer
  (m, p) => p[0] === 'planned' && p[2] === 'send', // send a file to the printer and start it
  (m, p) => p[0] === 'label-printers' && m !== 'GET',
  (m, p) => p[0] === 'gateway' && m !== 'GET', // create and delete guest accounts: only a human in the app, never a script
  // own start page/bar belong to real users; "view" may change them only for that reason (viewerAllowed),
  // a key (even with read permission) must not be able to change the appearance of an account
  (m, p) => p[0] === 'comfort' && (p[1] === 'startpage' || p[1] === 'tabbar' || p[1] === 'charttypes') && m !== 'GET' && m !== 'HEAD',
  (m, p) => p[0] === 'glance' && m !== 'GET' && m !== 'HEAD', // own tile order of the dashboard belongs to a real user
  // diagnosis recording: only an admin in the app starts it and downloads the file, never a script
  (m, p) => p[0] === 'diagnosis',
  (m, p) => p[0] === 'storage' && p[1] === 'files' && m !== 'GET', // delete files: only a human in the app, with a confirmation prompt
];

/**
 * "View only": read, but no GETs that create something, and no customer or business data.
 * @param {string} method
 * @param {string[]} parts path parts after /api/
 * @returns {boolean}
 */
function viewerAllowed(method, parts) {
  // these GETs create something (assign cap numbers, sort numbers) - not for "view only"
  if (parts[0] === 'labels' && /^(cap|compartment|sample)\.3mf$/.test(parts[1] || '')) return false;
  if (parts[0] === 'sort-card' && parts[1] === 'from') return false;
  if (parts[0] === 'power' && parts[1] === 'scan') return false; // server queries foreign addresses
  if (parts[0] === 'comfort' && parts[1] === 'startpage') return true; // own start page applies only to the own account
  if (parts[0] === 'comfort' && parts[1] === 'tabbar') return true; // own bottom bar likewise (the server allows only what is permitted)
  if (parts[0] === 'comfort' && parts[1] === 'charttypes') return true; // own chart type applies only to the own account
  if (parts[0] === 'glance' && parts[1] === 'layout' && method === 'PUT') return true; // own tile selection of the dashboard likewise
  // no customer or business data: customer list, invoices/accounting, sales (board without customer/price, see sales.js), monthly report
  if (parts[0] === 'customers' || parts[0] === 'invoices') return false;
  // photos for wishes
  if (parts[0] === 'wishes' && (parts[2] === 'photo' || parts[2] === 'image')) return false;
  if (parts[0] === 'sales' && parts[1] !== 'board' && parts[1] !== 'calendar') return false; // calendar without customer/price (sales.js)
  if (parts[0] === 'comfort' && parts[1] === 'report') return false;
  // costing/quote per project and CSV exports (contain sales prices, margins, customers)
  if (parts[0] === 'projectquote' || parts[0] === 'export') return false;
  return method === 'GET' || method === 'HEAD';
}

/**
 * May this user make this request?
 * @param {User|null} user signed-in user
 * @param {string} method HTTP method
 * @param {string[]} parts path parts after /api/
 * @returns {boolean}
 */
export function allowed(user, method, parts) {
  if (!user) return false;
  if (user.api && API_NEVER.some((rule) => rule(method, parts))) return false;
  if (user.role === ROLE_GUEST) return false; // M9: guests exist only at the gateway, the app opens no route to them
  if (user.role === 'admin') return true;
  if (parts[0] === 'auth') return true; // own account (change password, sign out)
  if (ADMIN_ALWAYS.some((rule) => rule(method, parts))) return false;
  if (user.role === 'view') return viewerAllowed(method, parts);
  return !ADMIN_ONLY.some((rule) => rule(method, parts));
}

// ---------- Throttle sign-in attempts ----------
// From 5 failed attempts on a wait time that doubles with every further one (1, 2, 4 … at most 60 minutes).
const FAILS_BEFORE_WAIT = 5;
// Home network: counted per address AND account - so a storm of failed attempts behind the same address does not block all sign-ins.
// Failed attempts with unknown names are counted by a separate counter per address, only from NETWORK_FAILS_BEFORE_WAIT on (against trying out
// names); it throttles only such attempts, never an existing account, and a successful sign-in does not reset it.
const NETWORK_FAILS_BEFORE_WAIT = 30;
const FIRST_WAIT_MS = MS_PER_MINUTE;
const MAX_WAIT_MS = MS_PER_HOUR;
const FAIL_MEMORY_MS = 24 * MS_PER_HOUR; // after a day without a failed attempt the count starts over
const MAX_FAIL_ENTRIES = 10000;
const FAIL_ENTRIES_TO_DROP = 2000;

/**
 * Wait time after failed attempts (0 below FAILS_BEFORE_WAIT).
 * @param {{ n: number, at?: number }|undefined} fail counter of failed attempts
 * @param {number} [ab] wait from this many failed attempts on
 * @returns {number} ms
 */
const waitMs = (fail, ab = FAILS_BEFORE_WAIT) => (fail && fail.n >= ab ? Math.min(MAX_WAIT_MS, FIRST_WAIT_MS * 2 ** (fail.n - ab)) : 0);

/**
 * Key for the sign-in throttle. IPv6: the whole /64 network, otherwise an attacker simply switches the address.
 * @param {import('node:http').IncomingMessage} req
 * @returns {string}
 */
export function brakeAddressOf(req) {
  const ip = String(clientIp(req) || '').replace(/^::ffff:/, '');
  if (!ip.includes(':')) return ip;
  const [head, tail = ''] = ip.split('::');
  const headGroups = head ? head.split(':') : [], tailGroups = tail ? tail.split(':') : [];
  const missingGroups = Math.max(0, IPV6_GROUPS - headGroups.length - tailGroups.length);
  const full = [...headGroups, ...Array(missingGroups).fill('0'), ...tailGroups];
  return `${full.slice(0, 4).join(':')}::/64`;
}
/**
 * Throttle key of a request.
 * - from outside: per address and per account (as before; an account can thus be throttled only for sign-ins from outside);
 * - on the home network, existing account: per address + account. If all devices come through the same address (Docker port proxy, NAS), a
 *   storm of failed attempts hits only that one account, not all (decision 01.12., audit run 8 A8a-03);
 * - on the home network, unknown name: likewise per address + name (same answer as for an account - reveals no account names) and
 *   additionally per address ("netz:", high threshold NETWORK_FAILS_BEFORE_WAIT) against trying out names. This throttle never blocks an
 *   existing account; when it is full, only a wrong password there gets the same wait message (networkLock).
 * @param {any} req
 * @param {string} [name] account name entered
 * @param {boolean} [accountExists] an account with this name exists
 * @returns {string[]}
 */
const brakeKeysOf = (req, name, accountExists = false) => {
  const address = brakeAddressOf(req), account = nameKey(String(name || '').trim());
  if (req.isExternal) return [`ip:${address}`, ...(account ? [`u:${account}`] : [])];
  if (!account) return [`netz:${address}`];
  return accountExists ? [`ipu:${address}|${account}`] : [`ipu:${address}|${account}`, `netz:${address}`];
};
/** Threshold of a throttle key. @param {string} key @returns {number} */
const thresholdFrom = (key) => (key.startsWith('netz:') ? NETWORK_FAILS_BEFORE_WAIT : FAILS_BEFORE_WAIT);

/**
 * Access from outside (admin only; can be enabled only from the home network): read and save the external_access setting,
 * validate proxy addresses, route /api/auth/external. Takes over the stored proxy list on creation.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, send: import('../core/types.js').SendFn,
 *   readBody: import('../core/types.js').ReadBodyFn }} deps
 * @returns {{ getExternalAccess: () => { enabled: boolean, proxies: string[] },
 *   setExternalAccess: (value: { enabled: boolean, proxies?: string[] }) => void,
 *   handleExternal: (req: any, res: any, me: any) => Promise<boolean> }}
 */
function createAccessFromOutside({ db, HttpError, send, readBody }) {
  /** Access from outside (external_access setting); unreadable setting = off (safe fallback). @returns {{ enabled: boolean, proxies: string[] }} */
  const getExternalAccess = () => {
    try {
      const row = db.prepare("SELECT value FROM settings WHERE key = 'external_access'").get();
      const value = row ? JSON.parse(row.value) : {};
      const proxies = value && Array.isArray(value.proxies) ? value.proxies.filter((ip) => typeof ip === 'string') : [];
      return { enabled: !!(value && value.enabled), proxies };
    } catch { return { enabled: false, proxies: [] }; } // see above: unreadable = off
  };
  /**
   * Save access from outside and apply the proxy list immediately.
   * @param {{ enabled: boolean, proxies?: string[] }} value
   * @returns {void}
   */
  const setExternalAccess = (value) => {
    settingSet(db, 'external_access', value);
    setTrustedProxies(value.proxies);
  };
  setTrustedProxies(getExternalAccess().proxies); // take over from the settings at start

  /**
   * Send the state of "access from outside". Proxy addresses and remote end for admins only - they reveal the network layout
   * (for other accounts and API keys it is enough whether it is on and whether they are currently coming from outside).
   * @param {import('node:http').IncomingMessage & { isExternal?: boolean }} req
   * @param {import('node:http').ServerResponse} res
   * @param {User} me signed-in account
   * @returns {void}
   */
  function sendExternalState(req, res, me) {
    const externalAccess = getExternalAccess();
    if (me.role !== 'admin') { send(res, 200, { enabled: externalAccess.enabled, you_external: !!req.isExternal, admins_without_2fa: [] }); return; }
    const adminsWithout2fa = db.prepare("SELECT name FROM users WHERE role = 'admin' AND totp_secret IS NULL").all().map((r) => r.name);
    // seen_from: direct remote end of this request - helps when entering a proxy (e.g. Docker gateway on the NAS)
    send(res, 200, { ...externalAccess, you_external: !!req.isExternal, admins_without_2fa: adminsWithout2fa, seen_from: plainIp(req.socket.remoteAddress) });
  }
  /**
   * GET/PUT /api/auth/external: read the state or switch on/off and set proxies (admin).
   * @param {any} req
   * @param {any} res
   * @param {any} me
   * @returns {Promise<boolean>}
   */
  async function handleExternal(req, res, me) {
    if (req.method === 'GET') { sendExternalState(req, res, me); return true; }
    if (req.method !== 'PUT') return false;
    if (me.role !== 'admin') throw new HttpError(403, 'Nur für Admins');
    const body = requireObjectBody(await readBody(req), HttpError);
    const current = getExternalAccess();
    const enabled = 'enabled' in body ? !!body.enabled : current.enabled;
    if (enabled && !current.enabled && req.isExternal) throw new HttpError(403, 'Einschalten nur im Heimnetz');
    if (enabled && !current.enabled && !me.totp_secret) throw new HttpError(400, 'Erst für dein eigenes Konto die Zwei-Faktor-Anmeldung einrichten');
    const proxies = 'proxies' in body ? readProxyList(body.proxies, req) : current.proxies;
    setExternalAccess({ enabled, proxies });
    send(res, 200, getExternalAccess());
    return true;
  }
  /**
   * Proxy addresses: only IP addresses from the home network, changeable only from the home network (otherwise one could pose
   * as a "proxy" from outside and thus defeat the "from outside" detection).
   * @param {unknown} raw list or text (separated by space, comma, semicolon)
   * @param {any} req
   * @returns {string[]} addresses
   */
  function readProxyList(raw, req) {
    if (req.isExternal) throw new HttpError(403, 'Proxy-Adressen nur im Heimnetz ändern');
    const list = (Array.isArray(raw) ? raw : String(raw || '').split(/[\s,;]+/)).map((ip) => String(ip).trim()).filter(Boolean);
    if (list.length > MAX_TRUSTED_PROXIES) throw new HttpError(400, `Höchstens ${MAX_TRUSTED_PROXIES} Proxy-Adressen`);
    for (const ip of list) {
      if (!isIP(ip)) throw new HttpError(400, `„${ip}“ ist keine IP-Adresse (z. B. 192.168.178.20)`);
      if (!isPrivateIp(ip)) throw new HttpError(400, `${ip} liegt nicht im Heimnetz. Ein Proxy muss im eigenen Netz stehen`);
    }
    return [...new Set(list.map((ip) => ip.toLowerCase()))];
  }
  return { getExternalAccess, setExternalAccess, handleExternal };
}

/**
 * Two-factor sign-in of the own account: set up, enable, disable, new backup codes (/api/auth/2fa/…).
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, send: import('../core/types.js').SendFn,
 *   readBody: import('../core/types.js').ReadBodyFn,
 *   userById: (id: number) => User|undefined, newRecovery: (id: number) => string[],
 *   requireOwnPassword: (req: any, me: any, password: unknown, message: string) => Promise<void> }} deps
 * @returns {{ handle2fa: (req: any, res: any, me: any, action: string) => Promise<boolean> }}
 */
function createTwoFactor({ db, HttpError, send, readBody, userById, newRecovery, requireOwnPassword }) {
  /** Create a new (not yet confirmed) key and send it as text/QR code. @param {any} res @param {any} me @returns {void} */
  function handle2faSetup(res, me) {
    // already set up: disable first (with password) - otherwise a foreign session could swap the second factor
    if (me.totp_secret) throw new HttpError(409, 'Zwei-Faktor-Anmeldung ist schon an. Zum Wechseln erst abschalten (mit Passwort)');
    const secret = newSecret();
    db.prepare('UPDATE users SET totp_pending = ? WHERE id = ?').run(secret, me.id);
    const uri = `otpauth://totp/Layerholm:${encodeURIComponent(me.name)}?secret=${secret}&issuer=Layerholm`;
    let svg = null;
    try { svg = qrSvg(uri); } catch { /* too long - type the key in by hand */ }
    send(res, 200, { secret: secret.replace(/(.{4})/g, '$1 ').trim(), uri, svg });
  }
  /**
   * Enable two-factor with password and first code; returns the backup codes.
   * @param {any} req
   * @param {any} res
   * @param {any} me
   * @returns {Promise<void>}
   */
  async function handle2faEnable(req, res, me) {
    const body = await readBody(req);
    // password required: otherwise someone with a foreign, open session could set their own second factor
    // and lock the owner out (all other sessions are ended below)
    await requireOwnPassword(req, me, body.password, 'Passwort stimmt nicht');
    const counter = checkTotp(userById(me.id).totp_pending, body.code, 0);
    if (!counter) throw new HttpError(400, 'Code stimmt nicht. Prüfe die Uhrzeit am Handy, warte auf einen neuen Code und versuche es noch einmal.');
    db.prepare('UPDATE users SET totp_secret = totp_pending, totp_pending = NULL, totp_last = ? WHERE id = ?').run(counter, me.id);
    const codes = newRecovery(me.id);
    // this session now counts as signed in with a second factor, other devices must sign in again
    const tokenHash = ownTokenHash(req);
    db.prepare('UPDATE sessions SET mfa = 1 WHERE token = ?').run(tokenHash);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token <> ?').run(me.id, tokenHash);
    send(res, 200, { ok: true, recovery: codes });
  }
  /**
   * Disable two-factor or create new backup codes - both only with password.
   * @param {any} req
   * @param {any} res
   * @param {any} me
   * @param {string} action 'disable' | 'recovery'
   * @returns {Promise<any>}
   */
  async function handle2faDisableOrRecovery(req, res, me, action) {
    const body = await readBody(req);
    await requireOwnPassword(req, me, body.password, 'Passwort stimmt nicht');
    if (req.isExternal && action === 'disable') throw new HttpError(403, 'Abschalten nur im Heimnetz');
    if (action === 'recovery') {
      if (!me.totp_secret) throw new HttpError(400, 'Zwei-Faktor-Anmeldung ist nicht an');
      return send(res, 200, { ok: true, recovery: newRecovery(me.id) });
    }
    db.prepare(CLEAR_2FA_SQL).run(me.id);
    db.prepare('UPDATE sessions SET mfa = 0 WHERE user_id = ?').run(me.id);
    send(res, 200, { ok: true });
  }
  /**
   * Routes /api/auth/2fa/<action>.
   * @param {any} req
   * @param {any} res
   * @param {any} me
   * @param {string} action
   * @returns {Promise<boolean>} true if answered
   */
  async function handle2fa(req, res, me, action) {
    const method = req.method;
    if (!action && method === 'GET') { send(res, 200, { on: !!me.totp_secret, recovery_left: recoveryLeft(me) }); return true; }
    if (method !== 'POST') return false;
    if (action === 'setup') { handle2faSetup(res, me); return true; }
    if (action === 'enable') { await handle2faEnable(req, res, me); return true; }
    if (action === 'disable' || action === 'recovery') { await handle2faDisableOrRecovery(req, res, me, action); return true; }
    return false;
  }
  return { handle2fa };
}

/**
 * User management /api/users (admin only): list, create, change, delete accounts. Admin, workshop and view; there are no guests here (M9).
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, send: import('../core/types.js').SendFn,
 *   readBody: import('../core/types.js').ReadBodyFn,
 *   userById: (id: number) => User|undefined, checkedName: (name: unknown) => string, checkedPassword: (password: unknown) => string,
 *   checkedRole: (role: string) => string, authRequired: () => Error }} deps
 * @returns {{ handleUsers: (req: any, res: any, idPart: string, me: any) => Promise<boolean> }}
 */
function createUserAdmin({ db, HttpError, send, readBody, userById, checkedName, checkedPassword, checkedRole, authRequired }) {
  /** Number of admins. @returns {number} */
  const adminCount = () => db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get().n;
  /** Do not demote/delete the last admin. @param {any} user @returns {void} */
  const rejectLastAdmin = (user) => { if (user.role === 'admin' && adminCount() <= 1) throw new HttpError(400, 'Es muss mindestens einen Admin geben'); };
  /** Load an account or 404; shadow accounts of the gateway guests do not belong in the user management. @param {number} id @returns {User} */
  const existingUser = (id) => {
    const user = userById(id);
    if (!user || user.role === ROLE_GUEST) throw new HttpError(404, 'Benutzer nicht gefunden');
    return user;
  };
  /** Create an account (name, password, role). @param {any} req @param {any} res @returns {Promise<void>} */
  async function createUser(req, res) {
    const body = await readBody(req);
    const name = checkedName(body.name);
    if (userByName(db, name)) throw new HttpError(409, 'Den Namen gibt es schon');
    const password = checkedPassword(body.password);
    db.prepare('INSERT INTO users (name, pass, role) VALUES (?, ?, ?)').run(name, await hashPasswordAsync(password), checkedRole(body.role || 'workshop'));
    send(res, 201, { ok: true });
  }
  /** Change an account: role, new password, reset two-factor. @param {any} req @param {any} res @param {number} id @returns {Promise<void>} */
  async function updateUser(req, res, id) {
    const user = existingUser(id);
    const body = await readBody(req);
    // everything is checked (and the slow hash computed) before the first write: a refused value changes nothing
    const role = body.role && body.role !== user.role ? checkedRole(body.role) : null;
    const pass = body.password ? await hashPasswordAsync(checkedPassword(body.password)) : null;
    if (role) {
      rejectLastAdmin(user);
      db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
    }
    // new password or reset second factor: end all sessions of the user
    if (pass) {
      db.prepare('UPDATE users SET pass = ? WHERE id = ?').run(pass, id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
    // phone lost: reset the two-factor sign-in of a user
    if (body.reset_2fa) {
      db.prepare(CLEAR_2FA_SQL).run(id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
    send(res, 200, { ok: true });
  }
  /** Delete an account (not the own one, not the last admin). @param {any} res @param {number} id @param {any} me @returns {void} */
  function deleteUser(res, id, me) {
    const user = existingUser(id);
    if (user.id === me.id) throw new HttpError(400, 'Das eigene Konto lässt sich nicht löschen');
    rejectLastAdmin(user);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    send(res, 200, { ok: true });
  }

  /**
   * Routes /api/users[/id] (admin only).
   * @param {any} req
   * @param {any} res
   * @param {string} idPart
   * @param {any} me
   * @returns {Promise<boolean>} true if answered
   */
  async function handleUsers(req, res, idPart, me) {
    if (!me) throw authRequired();
    if (me.role !== 'admin') throw new HttpError(403, 'Nur für Admins');
    const method = req.method;
    const id = idPart && /^\d+$/.test(idPart) ? Number(idPart) : null;
    if (method === 'GET' && !idPart) { send(res, 200, { roles: ROLES, users: db.prepare(USERS_LIST_SQL).all().map(publicUser) }); return true; }
    if (method === 'POST' && !idPart) { await createUser(req, res); return true; }
    if (method === 'PUT' && id) { await updateUser(req, res, id); return true; }
    if (method === 'DELETE' && id) { deleteUser(res, id, me); return true; }
    return false;
  }
  return { handleUsers };
}

/**
 * Throttle sign-in attempts: per address AND per account (own factory so that createAuth stays manageable).
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @param {(name: string) => boolean} [accountExists] does an account with this name exist? (keys see brakeKeysOf)
 * @returns {{ brake: (req: any, name?: string) => void, failed: (req: any, name?: string) => void, succeeded: (req: any, name: string) => void,
 *   networkLock: (req: any) => string|null }}
 */
function createLoginThrottle(HttpError, accountExists = (/** @type {string} */ _name) => false) {
  const fails = new Map(); // key → { n: count, t: time of the last failed attempt }
  /** Keys of a request including the account check. @type {(req: any, name?: string) => string[]} */
  const brakeKeys = (req, name) => brakeKeysOf(req, name, !!name && accountExists(String(name).trim()));
  /**
   * Too many failed attempts? Then HttpError 429 with wait time.
   * @param {any} req
   * @param {string} [name] account name
   * @returns {void}
   */
  function brake(req, name) {
    for (const key of brakeKeys(req, name)) {
      const fail = fails.get(key), wait = waitMs(fail, thresholdFrom(key));
      if (wait && monoMs() - fail.t < wait) {
        throw new HttpError(429, `Zu viele Fehlversuche. Warte ${Math.ceil((wait - (monoMs() - fail.t)) / MS_PER_MINUTE)} Minute(n)`);
      }
    }
  }
  /**
   * Count a failed attempt (per address and, if applicable, account).
   * @param {any} req
   * @param {string} [name] account name
   * @returns {void}
   */
  function failed(req, name) {
    // do not grow endlessly: discard the oldest entries (not all - otherwise the throttle could be reset deliberately)
    if (fails.size > MAX_FAIL_ENTRIES) {
      const oldest = [...fails.entries()].sort((a, b) => a[1].t - b[1].t).slice(0, FAIL_ENTRIES_TO_DROP);
      for (const [key] of oldest) fails.delete(key);
    }
    for (const key of brakeKeys(req, name)) {
      const fail = fails.get(key) || { n: 0, t: -Infinity };
      fails.set(key, { n: monoMs() - fail.t > FAIL_MEMORY_MS ? 1 : fail.n + 1, t: monoMs() });
    }
  }
  /**
   * Wait message when the address counter for unknown names is full (otherwise null) - for wrong passwords of existing accounts,
   * so that the answer does not reveal whether the name exists.
   * @param {any} req
   * @returns {string|null}
   */
  function networkLock(req) {
    if (req.isExternal) return null;
    const fail = fails.get(`netz:${brakeAddressOf(req)}`), wait = waitMs(fail, NETWORK_FAILS_BEFORE_WAIT);
    return wait && monoMs() - fail.t < wait ? `Zu viele Fehlversuche. Warte ${Math.ceil((wait - (monoMs() - fail.t)) / MS_PER_MINUTE)} Minute(n)` : null;
  }
  /** Signed in successfully: delete counters (not the address counter "netz:" - otherwise an own account would reset it). @type {(req: any, name: string) => void} */
  const succeeded = (req, name) => { for (const key of brakeKeys(req, name)) if (!key.startsWith('netz:')) fails.delete(key); };
  return { brake, failed, succeeded, networkLock };
}

/**
 * Backup codes and second factor at sign-in (own factory so that createAuth stays manageable).
 * @param {import('../core/types.js').Db} db
 * @returns {{ newRecovery: (id: number) => string[], secondFactor: (user: any, code: string) => boolean }}
 */
function createBackupCodes(db) {
  /** Create new backup codes "abcde-12345"; only the hash without the hyphen is stored. @type {(id: number) => string[]} */
  const newRecovery = (id) => {
    const codes = Array.from({ length: RECOVERY_CODE_COUNT }, () => {
      const hex = crypto.randomBytes(RECOVERY_CODE_BYTES).toString('hex');
      return `${hex.slice(0, 5)}-${hex.slice(5)}`;
    });
    db.prepare('UPDATE users SET recovery = ? WHERE id = ?').run(JSON.stringify(codes.map((code) => sha256Hex(code.replace(/-/g, '')))), id);
    return codes;
  };
  /**
   * Check and consume a backup code.
   * @param {any} user
   * @param {unknown} code entered
   * @returns {boolean} valid
   */
  function useRecoveryCode(user, code) {
    const normalized = String(code || '').toLowerCase().replace(/[^a-f0-9]/g, '');
    if (normalized.length !== RECOVERY_CODE_HEX_LENGTH) return false;
    const list = recoveryList(user);
    const index = list.indexOf(sha256Hex(normalized));
    if (index < 0) return false;
    list.splice(index, 1);
    db.prepare('UPDATE users SET recovery = ? WHERE id = ?').run(JSON.stringify(list), user.id);
    return true;
  }
  /**
   * Second factor: code from the app or a backup code (is consumed).
   * @param {any} user
   * @param {string} code
   * @returns {boolean} valid
   */
  function secondFactor(user, code) {
    const counter = checkTotp(user.totp_secret, code, user.totp_last);
    if (!counter) return useRecoveryCode(user, code);
    db.prepare('UPDATE users SET totp_last = ? WHERE id = ?').run(counter, user.id);
    return true;
  }
  return { newRecovery, secondFactor };
}

/**
 * Sessions from the cookie: check, update "last seen", create (own factory so that createAuth stays manageable).
 * Shadow accounts of the gateway guests never have a valid session (M9).
 * @param {import('../core/types.js').Db} db
 * @param {(id: number) => User|undefined} userById
 * @returns {{ userOf: (req: any, res?: any) => User|null, startSession: (req: any, res: any, user: any, mfa?: boolean) => void, forgetSession: (tokenHash: string) => void }}
 */
function createSessions(db, userById) {
  const lastTouched = new Map(); // token hash → last update of last_seen (cleaned up: pruneTouched)
  /** Delete a session. @type {(tokenHash: string) => null} */
  const drop = (tokenHash) => { db.prepare('DELETE FROM sessions WHERE token = ?').run(tokenHash); lastTouched.delete(tokenHash); return null; };
  /** User of one session (null: none or not valid here). @param {any} req @param {string} tokenHash @returns {User|null} */
  function userOfSession(req, tokenHash) {
    const session = db.prepare('SELECT * FROM sessions WHERE token = ?').get(tokenHash);
    if (!session) { lastTouched.delete(tokenHash); return null; } // session deleted (signed out, account removed …)
    if (Date.now() - Date.parse(session.last_seen) > MAX_AGE * MS_PER_SECOND) return drop(tokenHash);
    const user = userById(session.user_id);
    if (!user || user.role === ROLE_GUEST) return drop(tokenHash); // M9: guest sessions of the app no longer exist
    // from outside a session counts only with a second factor (otherwise a home network sign-in would also count on the go)
    if (req.isExternal && !session.mfa) return null;
    if (monoMs() - (lastTouched.get(tokenHash) ?? -Infinity) > SESSION_TOUCH_MS) touchSession(tokenHash);
    return user;
  }
  /**
   * Signed-in user from the cookies. A session found under the earlier cookie name is also set under the current one.
   * @param {any} req
   * @param {any} [res] response for the new cookie
   * @returns {User|null}
   */
  function userOf(req, res) {
    for (const token of tokensOf(req)) {
      const tokenHash = sha256Hex(token);
      const user = userOfSession(req, tokenHash);
      if (!user) continue;
      req.sessionHash = tokenHash;
      if (res && cookieToken(req, COOKIE) !== token) res.setHeader('Set-Cookie', sessionCookie(req, token));
      return user;
    }
    return null;
  }
  /**
   * Update "last seen" of the session. Only an extra detail: if a foreign program holds the database locked,
   * not every request should fail because of it - it is caught up after SESSION_TOUCH_RETRY_MS.
   * @param {string} tokenHash session
   * @returns {void}
   */
  function touchSession(tokenHash) {
    pruneTouched(lastTouched);
    lastTouched.set(tokenHash, monoMs());
    try {
      db.prepare('UPDATE sessions SET last_seen = ? WHERE token = ?').run(new Date().toISOString(), tokenHash);
    } catch (e) {
      lastTouched.set(tokenHash, monoMs() - SESSION_TOUCH_MS + SESSION_TOUCH_RETRY_MS);
      // not via console.* - that would write to the app log, i.e. again into the locked database
      process.stderr.write(`Sitzung: zuletzt gesehen nicht gespeichert: ${e.message}\n`);
    }
  }
  /**
   * Create a new session and set the cookie.
   * @param {any} req
   * @param {any} res
   * @param {any} user
   * @param {boolean} [mfa] with second factor
   * @returns {void}
   */
  function startSession(req, res, user, mfa = false) {
    const token = crypto.randomBytes(SESSION_TOKEN_BYTES).toString('hex');
    const now = new Date().toISOString();
    db.prepare('INSERT INTO sessions (token, user_id, created_at, last_seen, agent, mfa) VALUES (?, ?, ?, ?, ?, ?)')
      .run(sha256Hex(token), user.id, now, now, String(req.headers['user-agent'] || '').slice(0, MAX_AGENT_LENGTH), mfa ? 1 : 0);
    db.prepare('UPDATE users SET last_login = ? WHERE id = ?').run(now, user.id);
    res.setHeader('Set-Cookie', [sessionCookie(req, token), ...oldCookieGone(req)]);
  }
  return { userOf, startSession, forgetSession: (tokenHash) => { lastTouched.delete(tokenHash); } };
}

/**
 * Does the password belong to the account?
 * @param {any} db
 * @param {number} userId
 * @param {string} password
 * @returns {Promise<boolean>}
 */
async function passwordMatches(db, userId, password) {
  const user = db.prepare('SELECT pass FROM users WHERE id = ?').get(userId);
  return !!(user && password && await passwordMatchesAsync(String(password), user.pass));
}

/**
 * From outside: only with two-factor. Same status as for a wrong password (401). The message tells the owner what is missing, so it also
 * tells a stranger that the password was right: the attempt therefore counts like a wrong one, and the owner finds it in the log.
 * @param {any} req
 * @param {Record<string, any>} user account (row from users)
 * @param {{ where: string, count: () => void, HttpError: import('../core/types.js').HttpErrorClass }} attempt origin for the log, the throttle, the error
 * @returns {void}
 * @throws {HttpError} 401, 429 once the address is blocked
 */
function checkFromOutside(req, user, { where, count, HttpError }) {
  if (!req.isExternal || user.totp_secret) return;
  console.warn(`Anmeldung: richtiges Passwort für „${user.name}“ ${where} abgelehnt (von außen ohne Zwei-Faktor-Anmeldung). Warst du das nicht, ändere das Passwort`);
  count();
  throw new HttpError(401, 'Von außen nur mit Zwei-Faktor-Anmeldung. Richte sie im Heimnetz unter Einstellungen › Konto & Benutzer bzw. Mein Konto ein.');
}

/**
 * Sign-in, sessions, two-factor, user management and permission check.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, send: import('../core/types.js').SendFn,
 *   readBody: import('../core/types.js').ReadBodyFn, setupCode?: { require: (req: any) => void, sync: () => string|null, required: () => boolean } }} deps
 * @returns {{ userOf: Function, allowed: typeof allowed, handle: Function, reset: () => void, reset2fa: () => void, userCount: () => number,
 *   external: () => { enabled: boolean, proxies: string[] }, secure: (req: object) => boolean, checkPassword: (uid: number, pw: string) => Promise<boolean>,
 *   loginThrottle: ReturnType<typeof createLoginThrottle> }}
 */
export function createAuth({ db, HttpError, send, readBody, setupCode = NO_SETUP_CODE }) {
  ensureAuthTables(db);
  /** Error 401 with a "please sign in" marker for the UI. @returns {Error} */
  const authRequired = () => Object.assign(new HttpError(401, 'Bitte anmelden'), { auth: true });
  const { getExternalAccess, setExternalAccess, handleExternal } = createAccessFromOutside({ db, HttpError, send, readBody });

  /** Number of accounts. @returns {number} */
  const userCount = () => db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  /** Account by ID. @type {(id: number) => User|undefined} */
  const userById = (id) => /** @type {User|undefined} */ (db.prepare('SELECT * FROM users WHERE id = ?').get(id));
  const { newRecovery, secondFactor } = createBackupCodes(db);
  /** Validate a new password (length). @type {(password: unknown) => string} */
  const checkedPassword = (password) => {
    // text only: otherwise a JSON object became the password "[object Object]" (audit run 6, BT6-8)
    if (typeof password !== 'string') throw new HttpError(400, 'Passwort fehlt');
    if (password.length < MIN_PASSWORD_LENGTH) throw new HttpError(400, 'Passwort: mindestens 8 Zeichen');
    if (String(password).length > MAX_PASSWORD_LENGTH) throw new HttpError(400, 'Passwort: höchstens 200 Zeichen');
    return String(password);
  };
  /** Validate account names. @type {(name: unknown) => string} */
  const checkedName = (name) => {
    const trimmed = String(name || '').trim();
    if (!/^[\p{L}\p{N} ._-]{2,32}$/u.test(trimmed)) throw new HttpError(400, 'Name: 2–32 Zeichen (Buchstaben, Ziffern, Leerzeichen, . _ -)');
    return trimmed;
  };
  /** Validate a role; guests are not created here but under guests (gateway). @type {(role: string) => string} */
  const checkedRole = (role) => {
    if (role === ROLE_GUEST) throw new HttpError(400, 'Gäste gibt es nur über die Pforte. Lade sie unter „Gäste“ ein');
    if (!Object.hasOwn(ROLES, role)) throw new HttpError(400, 'Unbekannte Rolle');
    return role;
  };
  const { userOf, startSession, forgetSession } = createSessions(db, userById);
  const { brake, failed, succeeded, networkLock } = createLoginThrottle(HttpError, (name) => !!userByName(db, name));
  // unknown name: compute anyway (no timing leak "name exists"); the hash is computed in the thread pool, the start does not wait
  const DUMMY = hashPasswordAsync(crypto.randomBytes(12).toString('hex'));
  /**
   * Check the password again before a change to the own account (with throttle).
   * @param {any} req
   * @param {any} me
   * @param {unknown} password
   * @param {string} message error text
   * @returns {Promise<void>}
   */
  async function requireOwnPassword(req, me, password, message) {
    brake(req, me.name);
    if (!await passwordMatchesAsync(String(password), me.pass)) { failed(req, me.name); throw new HttpError(400, message); }
  }

  // ---------- /api/auth/setup, login, logout (reachable without sign-in) ----------
  /** Create the first account (admin) and sign in - only as long as there is none yet. @param {any} req @param {any} res @returns {Promise<void>} */
  async function handleSetup(req, res) {
    if (userCount() > 0) throw accountExists(HttpError);
    setupCode.require(req); // before the body is read (s12d3-3)
    const body = await readBody(req);
    const name = checkedName(body.name), password = checkedPassword(body.password);
    // Check and create in ONE step: whoever holds back the request body until the owner has set up must
    // not be able to create a second admin account afterwards (the check above would then be minutes old)
    const run = db.prepare("INSERT INTO users (name, pass, role) SELECT ?, ?, 'admin' WHERE NOT EXISTS (SELECT 1 FROM users)").run(name, await hashPasswordAsync(password));
    if (!run.changes) throw accountExists(HttpError);
    const id = Number(run.lastInsertRowid);
    const user = userById(id);
    startSession(req, res, user);
    setupCode.sync(); settingSet(db, WIZARD_OPEN, Date.now()); changelogRemember(db); // the first account exists: the code goes, the update search waits
    console.log(`Anmeldung: Admin-Konto „${name}“ angelegt`);
    send(res, 200, { ok: true, user: publicUser(user) });
  }
  /**
   * Account with two-factor sign-in: check password and code together. The answer never reveals whether the password alone
   * was correct - without a code the answer is always "enter code", with a code the same message for every error. An attempt without a code
   * counts as a failed attempt (otherwise passwords could be tried out without a throttle); the successful sign-in resets
   * the count.
   * @param {any} req
   * @param {any} user account with totp_secret
   * @param {{ code?: string }} body input
   * @param {boolean} passwordOk result of the password check (always computed beforehand: same run time)
   * @returns {void}
   * @throws {HttpError} 401 with need_code
   */
  function checkTwoFactorLogin(req, user, body, passwordOk) {
    const needCode = (message) => Object.assign(new HttpError(401, message), { need_code: true });
    if (!body.code) { failedAttempt(req, user.name); throw needCode('Code aus der Authenticator-App eingeben'); }
    if (!passwordOk || !secondFactor(user, body.code)) {
      failedAttempt(req, user.name);
      console.warn(`Anmeldung: fehlgeschlagen für „${user.name}“ (Passwort oder Code falsch) ${fromWhere(req)}`);
      throw needCode('Passwort oder Code falsch (Code abgelaufen?)');
    }
  }
  /** Sign in with name, password and, if needed, code (throttle, mandatory two-factor from outside). @param {any} req @param {any} res @returns {Promise<any>} */
  async function handleLogin(req, res) {
    const body = await readBody(req);
    const loginName = String(body.name || '').trim();
    brake(req, loginName);
    const found = userByName(db, loginName);
    const user = found && found.role !== ROLE_GUEST ? found : undefined; // shadow accounts of the gateway guests count as an unknown name (M9)
    const passwordOk = await passwordMatchesAsync(String(body.password), user ? user.pass : await DUMMY);
    if (user && user.totp_secret) checkTwoFactorLogin(req, user, body, passwordOk);
    else if (!user || !passwordOk) {
      failedAttempt(req, loginName);
      // do not put the typed name in the log - it could be a password typed by mistake
      console.warn(`Anmeldung: fehlgeschlagen für ${user ? `„${user.name}“ (falsches Passwort)` : 'einen unbekannten Namen'} ${fromWhere(req)}`);
      throw new HttpError(401, LOGIN_WRONG);
    }
    checkFromOutside(req, user, { where: fromWhere(req), count: () => failedAttempt(req, loginName), HttpError });
    succeeded(req, loginName);
    if (!req.isExternal) loginRemember(user.name, brakeAddressOf(req)); // only for the hint "devices through the same address"
    console.log(`Anmeldung: ${user.name} angemeldet ${fromWhere(req)}${user.totp_secret ? ' mit Zwei-Faktor' : ''}`);
    startSession(req, res, user, !!user.totp_secret);
    send(res, 200, { ok: true, user: publicUser(user) });
  }
  /**
   * Count a failed attempt (general throttle).
   * @param {any} req
   * @param {string} name name entered
   * @returns {void}
   */
  function failedAttempt(req, name) {
    failed(req, name);
    // address counter for unknown names full: same wait message as there - does not reveal that the account exists (A8a-03)
    const network = networkLock(req);
    if (network) throw new HttpError(429, network);
  }
  /** Sign out: delete the session, clear the cookie. @param {any} req @param {any} res @returns {void} */
  function handleLogout(req, res) {
    for (const tokenHash of tokensOf(req).map(sha256Hex)) { db.prepare('DELETE FROM sessions WHERE token = ?').run(tokenHash); forgetSession(tokenHash); }
    res.setHeader('Set-Cookie', [removeCookie(COOKIE), ...oldCookieGone(req)]);
    send(res, 200, { ok: true });
  }
  /** Change the own password (old one required); sign out other devices. @param {any} req @param {any} res @param {any} me @returns {Promise<void>} */
  async function handlePasswordChange(req, res, me) {
    const body = await readBody(req);
    await requireOwnPassword(req, me, body.old, 'Bisheriges Passwort stimmt nicht');
    const password = checkedPassword(body.password);
    db.prepare('UPDATE users SET pass = ? WHERE id = ?').run(await hashPasswordAsync(password), me.id);
    // sign out other devices, this one stays signed in
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token <> ?').run(me.id, ownTokenHash(req));
    send(res, 200, { ok: true });
  }
  // Two-factor sign-in and user management (own parts above)
  const { handle2fa } = createTwoFactor({ db, HttpError, send, readBody, userById, newRecovery, requireOwnPassword });
  const { handleUsers } = createUserAdmin({ db, HttpError, send, readBody, userById, checkedName, checkedPassword, checkedRole, authRequired });

  /**
   * Routes /api/auth/…
   * @param {any} req
   * @param {any} res
   * @param {string} action
   * @param {string} subAction
   * @param {any} me
   * @returns {Promise<boolean>} true if answered
   */
  async function handleAuthRoutes(req, res, action, subAction, me) {
    const method = req.method;
    if (action === 'state' && method === 'GET') { send(res, 200, authState(req, me)); return true; }
    if (action === 'setup' && method === 'POST') { await handleSetup(req, res); return true; }
    if (action === 'setup-code' && method === 'POST') { setupCode.require(req); send(res, 200, { ok: true, required: setupCode.required() }); return true; }
    if (action === 'login' && method === 'POST') { await handleLogin(req, res); return true; }
    if (action === 'logout' && method === 'POST') { handleLogout(req, res); return true; }
    // from here on signed in only
    if (!me) throw authRequired();
    if (action === 'me' && method === 'GET') { send(res, 200, publicUser(me)); return true; }
    if (action === 'password' && method === 'POST') { await handlePasswordChange(req, res, me); return true; }
    if (action === 'sessions' && method === 'GET') {
      send(res, 200, db.prepare('SELECT created_at, last_seen, agent, mfa FROM sessions WHERE user_id = ? ORDER BY last_seen DESC').all(me.id));
      return true;
    }
    if (action === '2fa' && await handle2fa(req, res, me, subAction)) return true;
    if (action === 'external') return handleExternal(req, res, me);  if (/^(bind|listen)$/.test(action)) return createBindRoute({ db, HttpError, send, readBody })(req, res, me);
    return false;
  }
  /** On an empty installation: hints for the setup page (damaged database set aside, Docker data folder empty). @returns {Record<string, string>} */
  function databaseHint() {
    const r = /** @type {{ value: string }|undefined} */ (db.prepare("SELECT value FROM settings WHERE key = 'database_aside'").get());
    try { return { ...startHintFields(), ...(r ? { db_aside: String(JSON.parse(r.value)) } : {}) }; } catch { return {}; }
  }
  /**
   * State for GET /api/auth/state.
   * @param {any} req
   * @param {User|null} me
   * @returns {Record<string, any>}
   */
  function authState(req, me) {
    return { setup: userCount() === 0, user: publicUser(me), external: !!req.isExternal, ...(userCount() === 0 ? { setup_code: setupCode.required(), ...databaseHint() } : {}) };
  }

  /**
   * Routes /api/auth/… (reachable without sign-in) and /api/users (admin).
   * @param {any} req
   * @param {any} res
   * @param {string[]} parts path parts after /api/
   * @param {any} me
   * @returns {Promise<boolean>} answered?
   */
  async function handle(req, res, parts, me) {
    const [resource, action, subAction] = parts;
    if (resource === 'auth') return handleAuthRoutes(req, res, action, subAction, me);
    if (resource === 'users') return handleUsers(req, res, action, me);
    return false;
  }
  /** Emergency: delete all accounts. @returns {void} */
  function reset() { db.exec('DELETE FROM sessions; DELETE FROM users;'); }
  /** Emergency on the command line: two-factor off for everyone, access from outside off. @returns {void} */
  function reset2fa() {
    db.exec('UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_last = NULL, recovery = NULL; UPDATE sessions SET mfa = 0');
    setExternalAccess({ enabled: false });
  }
  /** Check the password again (before far-reaching actions such as "reset everything"). @type {(userId: number, password: string) => Promise<boolean>} */
  const checkPassword = (userId, password) => passwordMatches(db, userId, password);
  return { userOf, allowed, handle, reset, reset2fa, userCount, external: getExternalAccess, secure, checkPassword,
    loginThrottle: { brake, failed, succeeded, networkLock } };
}
