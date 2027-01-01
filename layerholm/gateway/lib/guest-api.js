// Guest interface on the guest port: account (/api/auth/*), invitation (/api/public/invitation/*), wishes (/api/wishes*, in wish-api.js) and the pages /guest and /e/<key>.
// Entry: createGuestApi(ctx).handleRequest(req, res, path) → true if the request was handled here.
// Security: cookie HttpOnly + SameSite=Strict (+ Secure behind HTTPS), writes only as JSON and only from the own page (Origin),
// every reply without a hint whether a name exists. Outside means: coming through a proxy (X-Forwarded-For) or having no private address.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { DELETE_DAYS_STANDARD } from './cleanup.js';
import { forUnknownHome } from './access-rules.js';
import { createInfo } from './info.js';
import { infoText, guestInfo as buildInfo } from './info-guest.js';
import { readJson, sendJson } from './http-helpers.js';
import { guestBody, setGuestDialect } from './guest-names.js';
import { oldNameOf, resolveRoute } from './route-aliases.js';
import { IP_DAYS_STANDARD } from './ip-log.js';
import { insideChecker } from './inner-networks.js';
import { passwordRules } from './password.js';
import { setting } from './helpers.js';
import { emergencyLocked } from './emergency.js';
import { resetOn } from './reset-links.js';
import { TIMEZONE_STANDARD } from './wish-states.js';
import { createLog } from './log.js';
import { programFolder } from './config.js';
import { otpAddress, newSecret } from './totp.js';
import { createWishes } from './wishes.js';
import { createMessages } from './wish-messages.js';
import { createAppointment } from './wish-appointment.js';
import { fileRoute } from './file-api.js';
import { wishRoute } from './wish-api.js';
import { imageRoute } from './image-api.js';
import { RequestError } from './sync.js';
import { legalTextsRead } from './legal-texts.js';
import { accessRules, factorDemand } from './access-rules.js';

const COOKIE = 'gateway_session';
/** Cookie name until R32 E1b: still read for a transition period (nobody is logged out), answered with the new cookie and a deletion of the old one */
const OLD_COOKIE = oldNameOf('cookie', COOKIE);
/** Cookie name over HTTPS: the __Host- prefix binds it to the address, Secure and Path=/ (a11a-7, D3); without HTTPS the prefix does not work. */
const COOKIE_HTTPS = `__Host-${COOKIE}`;
const COOKIE_FORM_HTTPS = new RegExp(`(?:^|;\\s*)${COOKIE_HTTPS}=([a-f0-9]{64})`);
/** HSTS only over HTTPS (a11a-7, D3): half a year, without subdomains. */
const HSTS = 'max-age=15552000';
const COOKIE_FORM = new RegExp(`(?:^|;\\s*)(?:__Host-)?${COOKIE}=([a-f0-9]{64})`);
const OLD_COOKIE_FORM_HTTPS = new RegExp(`(?:^|;\\s*)__Host-${OLD_COOKIE}=([a-f0-9]{64})`);
const OLD_COOKIE_FORM = new RegExp(`(?:^|;\\s*)${OLD_COOKIE}=([a-f0-9]{64})`);
const PASSWORD_CHECK_MAX = 200;
const COOKIE_MAX_SEC = 604800;
const MS_PER_SECOND = 1000;
const PAGES = {
  '/guest': 'guest.html', '/guest.js': 'guest.js', '/guest-wishes.js': 'guest-wishes.js', '/guest-new.js': 'guest-new.js',
  '/guest-file.js': 'guest-file.js',
  '/guest-image.js': 'guest-image.js',
  '/guest-pickup.js': 'guest-pickup.js', '/guest-head.js': 'guest-head.js', '/guest-two-factor.js': 'guest-two-factor.js',
  '/privacy': 'privacy.html', '/privacy.js': 'privacy.js', '/privacy-text.js': 'privacy-text.js',
  '/license': 'LICENSE', '/notice': 'NOTICE', // copies of the files of the app: the gateway may read only its own folder
  '/imprint': 'legal.html', '/privacy-statement': 'legal.html', '/legal.js': 'legal.js',
  '/invitation.js': 'invitation.js', '/gateway.css': 'gateway.css', '/layerholm-favicon.svg': 'layerholm-favicon.svg',
  '/layerholm-mark.svg': 'layerholm-mark.svg',
};
const FILES = [...Object.values(PAGES), 'invitation.html', 'reset.html', 'closed.html', 'not-found.html'];
/** Content type by file ending; the files without one are LICENSE and NOTICE */
const TYPES = { '': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8' };
const PAGES_HEAD = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
  'Content-Security-Policy': ["default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "connect-src 'self'",
    "form-action 'self'", "base-uri 'none'", "frame-ancestors 'none'"].join('; '),
};
/** Paths that also work from outside without HTTPS: they accept neither password nor invitation. */
const WITHOUT_HTTPS = new Set(['/api/auth/state', '/api/auth/logout', '/api/auth/info', '/api/auth/legal-texts']);
/** Header of the page's background poll (every 30 s): it does not keep the session alive. */
const HEAD_BACKGROUND = 'x-guest-background';
/** Header of the pages from before the update (still understood) */
const HEAD_BACKGROUND_OLD = oldNameOf('header', HEAD_BACKGROUND);
const HTTPS_NEEDED = 'Von außen geht die Anmeldung nur über eine verschlüsselte Verbindung (https). Öffne die Adresse mit https oder frag bei der Werkstatt nach.';
/** Open during an emergency lock (lib/emergency.js): privacy notice and sign-out; everything else under /api/ reports "closed" */
const CLOSED_OPEN = new Set(['/api/auth/info', '/api/auth/logout']);
const CLOSED_TEXT = 'Vorübergehend geschlossen.';
const CLOSED_PAGE = /^\/(?:guest|(?:e|reset)\/[A-Za-z0-9_-]{1,128})?$/;
const INVITATION_PATH = /^\/api\/public\/invitation\/([A-Za-z0-9_-]{1,128})$/;
const RESET_PATH = /^\/api\/public\/reset\/([A-Za-z0-9_-]{1,128})$/;

/**
 * JSON body of a guest request with English names (the guest pages send them; a page from before the update sends German ones, translated here).
 * @param {any} c context (req)
 * @returns {Promise<Record<string, any>>}
 */
function readBody(c) {
  return readJson(c.req).then(guestBody);
}

/**
 * Is the address private (home network) or local?
 * @param {string} address
 * @returns {boolean}
 */
export function isPrivate(address) {
  const a = address.replace(/^::ffff:/i, '');
  if (net.isIPv4(a)) return /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a);
  return a === '::1' || /^f[cd][0-9a-f]{2}:/i.test(a) || /^fe80:/i.test(a);
}

/**
 * Address without the "::ffff:" prefix (IPv4 in IPv6 notation), lower case.
 * @param {string} a
 * @returns {string}
 */
const plain = (a) => String(a).replace(/^::ffff:/i, '').toLowerCase();

/** Gateway of the add-on network of Home Assistant: connections of many clients can arrive from it, so it must not be entered as a proxy */
const SHARED_ADDRESS = '172.30.32.1';
/** At most so many different addresses get a hint line per start */
const PROXY_HINTS_MAX = 8;

/**
 * Hint for the operator: a request carries proxy headers but comes from an address that is not registered, so the headers do not count. One line
 * per address. Only addresses of the home or container network are named: a proxy sits there, and no address of a guest on the internet is logged.
 * @param {string[]} trusted registered proxies
 * @param {(line: string) => void} [print] output
 * @returns {(req: import('node:http').IncomingMessage) => void}
 */
export function proxyHint(trusted, print = (line) => console.log(line)) {
  const known = new Set(trusted.map(plain)), said = new Set();
  return (req) => {
    if (!req.headers['x-forwarded-for'] && !req.headers['x-forwarded-proto']) return;
    const from = plain(req.socket.remoteAddress || '');
    if (known.has(from) || said.has(from) || said.size >= PROXY_HINTS_MAX || !isPrivate(from)) return;
    said.add(from);
    print(from === SHARED_ADDRESS
      ? `Hinweis: Eine Anfrage mit Proxy-Kopfzeile kommt von ${from}. Unter dieser Adresse kommen auch andere an, trag sie nicht ein. `
        + 'Leite den Proxy an den Hostnamen des Add-ons weiter.'
      : `Hinweis: Eine Anfrage mit Proxy-Kopfzeile kommt von ${from}. Diese Adresse ist nicht als HTTPS-Proxy eingetragen, die Kopfzeile zählt darum nicht. `
        + 'Ist das dein Proxy, trag sie ein (Home-Assistant-Add-on: Option guest_proxy, sonst GATEWAY_PROXY_ADDRESSES).');
  };
}

/**
 * Does the request come from outside, and did it arrive encrypted? We take the X-Forwarded-For/-Proto header only from registered proxies
 * (GATEWAY_PROXY=1, list GATEWAY_PROXY_ADDRESSES, default only the own machine): from there the last address of the chain that is not
 * a registered proxy counts. From any other address such a header counts as an attempt to deceive: outside, address of the sender.
 * A registered proxy without X-Forwarded-For counts as outside (a proxy must report the origin).
 * @param {import('node:http').IncomingMessage} req
 * @param {string[]|boolean} [proxyAddresses] registered proxies; empty, false or missing = trust none
 * @param {(address: string) => boolean|null} [inside] Checker for GATEWAY_INNER_NETWORKS and Docker (a11a-5); null or missing = private address is inside
 * @returns {{ outside: boolean, address: string, https: boolean }}
 */
export function originOf(req, proxyAddresses = [], inside = () => null) {
  const direct = req.socket.remoteAddress || '';
  /** Is the address "inside"? An entry in GATEWAY_INNER_NETWORKS and the Docker default take precedence over the private-address rule. */
  const isInside = (/** @type {string} */ a) => inside(a) ?? isPrivate(a);
  const trusted = Array.isArray(proxyAddresses) ? proxyAddresses.map(plain) : [];
  const chain = String(req.headers['x-forwarded-for'] || '').split(',').map((t) => t.trim()).filter(Boolean);
  const fromProxy = trusted.includes(plain(direct));
  if (!fromProxy) return { outside: chain.length ? true : !(direct !== '' && isInside(direct)), address: direct, https: false };
  const ip = [...chain].reverse().find((a) => !trusted.includes(plain(a))) || '';
  if (!ip) return { outside: true, address: direct, https: false };
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',').pop()?.trim().toLowerCase();
  return { outside: !net.isIP(ip) || !isInside(ip), address: ip, https: proto === 'https' };
}

/**
 * Guest interface.
 * @param {{ db: import('node:sqlite').DatabaseSync,
 *   config: { proxy: boolean, cookieSecure: boolean, proxyAddresses: string[], allowHttp: boolean, docker?: boolean, innerNetworks?: string[] },
 *   accounts: ReturnType<typeof import('./accounts.js').createAccounts>, sessions: ReturnType<typeof import('./sessions.js').createSessions>,
 *   files?: ReturnType<typeof import('./files.js').createFiles>, images?: ReturnType<typeof import('./images.js').createImages>,
 *   log?: ReturnType<typeof createLog>, nowSec?: () => number,
 *   onFetch?: (accountId: string) => void }} ctx onFetch: counts a reading fetch of a signed-in account (lib/heavy-fetch.js)
 * @returns {{ handleRequest: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, path: string) => Promise<boolean>,
 *   notFound: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, path: string) => void }}
 */
export function createGuestApi({ db, config, accounts, sessions, files, images, log = createLog(), nowSec:
  nowSec = () => Math.floor(Date.now() / MS_PER_SECOND), onFetch }) {
  const services = { wishes: createWishes({ db, nowSec, files, images }),
    messages: createMessages({ db, nowSec, images }), appointment: createAppointment({ db,
    nowSec }), files, images,
    info: createInfo({ db }) };
  /** "Inside" by the Docker default and GATEWAY_INNER_NETWORKS (a11a-5, D4). */
  const inside = insideChecker({ docker: Boolean(config.docker), networks: config.innerNetworks || [] });
  const pagesFiles = new Map(FILES.map((n) => [n, fs.readFileSync(path.join(programFolder(), 'public', n))]));

  /** Set the cookie with the session token (or delete it). */
  const cookieHead = (/** @type {string} */ token, /** @type {number} */ sec, /** @type {boolean} */ https = false, /** @type {string} */ name = COOKIE) => {
    const safe = config.cookieSecure || https;
    return `${safe ? `__Host-${name}` : name}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${sec}${safe ? '; Secure' : ''}`;
  };
  /** Static pages, invitation page and redirect of "/"; true if the path belonged here. */
  const page = (/** @type {string} */ method, /** @type {import('node:http').ServerResponse} */ res, /** @type {string} */ urlPath) => {
    const read = method === 'GET' || method === 'HEAD'; // HEAD gets the same head as GET, without the body (s12d3-4)
    if (read && Object.hasOwn(PAGES, urlPath)) sendFile(res, PAGES[/** @type {'/guest'} */ (urlPath)], method === 'HEAD');
    else if (read && /^\/e\/[A-Za-z0-9_-]{1,128}$/.test(urlPath)) sendFile(res, 'invitation.html', method === 'HEAD');
    else if (read && resetOn(db) && /^\/reset\/[A-Za-z0-9_-]{1,128}$/.test(urlPath)) sendFile(res, 'reset.html', method === 'HEAD'); // feature off: the page does not exist
    else if (read && urlPath === '/') {
      res.writeHead(302, { Location: '/guest', 'Cache-Control': 'no-store' });
      res.end();
    } else return false;
    return true;
  };
  /** Origin of the request with the registered proxies and inner networks. */
  const originFrom = (/** @type {import('node:http').IncomingMessage} */ req) => originOf(req, config.proxy ? config.proxyAddresses : [], inside);
  const hintProxy = proxyHint(config.proxy ? config.proxyAddresses : []);
  /** Under Docker without inner networks "only in the home network" would be wrong for a guest at home. */
  const noHome = Boolean(config.docker) && !(config.innerNetworks || []).length;
  /** Delete the cookie: both names, because which one was set depended on the connection. */
  const cookieDelete = () => [cookieHead('', 0, false).replace(/^__Host-/, ''), cookieHead('', 0, true), ...cookieDeleteOld()];
  /** Delete the cookie of the name before R32 E1b (both forms) */
  const cookieDeleteOld = () => [cookieHead('', 0, false, OLD_COOKIE).replace(/^__Host-/, ''), cookieHead('', 0, true, OLD_COOKIE)];

  /**
   * Logged-in account from the cookie (or null). The cookie of the old name (until R32 E1b) is still read, so nobody is logged out by the update; a request with
   * it is answered with the new cookie (same token, same session) and the deletion of the old one. The new name wins when both come.
   */
  const current = (/** @type {import('node:http').IncomingMessage} */ req, /** @type {boolean} */ outside, /** @type {import('node:http').ServerResponse} */ res) => {
    const raw = String(req.headers.cookie || '');
    // s3-2: under HTTPS only the __Host- cookie counts (a plain cookie from a subdomain or from a plaintext time would otherwise get through)
    const https = config.cookieSecure || originFrom(req).https;
    const m = https ? COOKIE_FORM_HTTPS.exec(raw) : COOKIE_FORM.exec(raw);
    const old = m ? null : (https ? OLD_COOKIE_FORM_HTTPS : OLD_COOKIE_FORM).exec(raw);
    const token = (m || old)?.[1];
    if (!token) return { token: '', account: null };
    const found = sessions.verify(token, outside, req.headers[HEAD_BACKGROUND] === '1' || req.headers[HEAD_BACKGROUND_OLD] === '1');
    if (old && found) res.setHeader('Set-Cookie', [cookieHead(token, COOKIE_MAX_SEC, https), ...cookieDeleteOld()]);
    return { token, account: found };
  };

  /** Begin a session: reply with a cookie. */
  const loginAnswer = (/** @type {import('node:http').ServerResponse} */ res, /** @type {any} */ result, /** @type {object} */ extra, /** @type {boolean} */ https = false) => {
    res.setHeader('Set-Cookie', cookieHead(result.token, COOKIE_MAX_SEC, https));
    sendJson(res, 200, { ok: true, name: result.name, ...extra });
  };

  /** Serve a page or script. */
  const sendFile = (/** @type {import('node:http').ServerResponse} */ res, /** @type {string} */ name, /** @type {boolean} */ headOnly = false) => {
    const content = /** @type {Buffer} */ (pagesFiles.get(name));
    res.writeHead(200, { ...PAGES_HEAD, 'Content-Type': TYPES[/** @type {'.js'} */ (path.extname(name))], 'Content-Length': content.length });
    res.end(headOnly ? undefined : content);
  };

  /** Emergency lock: pages show "Temporarily closed" (503), the interface answers with 503 and closed: true; true if the request was answered with that. */
  const closedReply = (/** @type {string} */ method, /** @type {import('node:http').ServerResponse} */ res, /** @type {string} */ urlPath) => {
    if (urlPath.startsWith('/api/')) {
      if (CLOSED_OPEN.has(urlPath)) return false;
      sendJson(res, 503, { error: CLOSED_TEXT, closed: true });
      return true;
    }
    if (!CLOSED_PAGE.test(urlPath) || (method !== 'GET' && method !== 'HEAD')) return false;
    const content = /** @type {Buffer} */ (pagesFiles.get('closed.html'));
    res.writeHead(503, { ...PAGES_HEAD, 'Content-Type': TYPES['.html'], 'Content-Length': content.length, 'Retry-After': '3600' });
    res.end(method === 'HEAD' ? undefined : content);
    return true;
  };

  /**
   * Unknown address: a browser (it asks for text/html) gets the friendly page like an invalid invitation; API calls and everything else get JSON (ad12d2-6).
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {string} urlPath path ('' when the request line had no usable path)
   * @returns {void}
   */
  const notFound = (req, res, urlPath) => {
    setGuestDialect(res);
    const method = req.method || '';
    const browser = (method === 'GET' || method === 'HEAD') && !urlPath.startsWith('/api/') && String(req.headers.accept || '').includes('text/html');
    if (!browser) return sendJson(res, 404, { error: 'nicht gefunden' });
    const content = /** @type {Buffer} */ (pagesFiles.get('not-found.html'));
    res.writeHead(404, { ...PAGES_HEAD, 'Content-Type': TYPES['.html'], 'Content-Length': content.length });
    res.end(method === 'HEAD' ? undefined : content);
  };

  return {
    notFound,
    /** Handle a request; false if the path does not belong to the guest interface. */
    async handleRequest(req, res, requestPath) {
      const urlPath = resolveRoute(requestPath); // an old address (printed or cached) gets the route that replaced it
      const method = req.method || '';
      setGuestDialect(res);
      if (config.cookieSecure || originFrom(req).https) res.setHeader('Strict-Transport-Security', HSTS);
      if (emergencyLocked(db) && closedReply(method, res, urlPath)) return true;
      if (page(method, res, urlPath)) return true;
      if (!urlPath.startsWith('/api/')) return false;
      hintProxy(req);
      const h = originFrom(req);
      if (h.outside && !h.https && !config.allowHttp && !WITHOUT_HTTPS.has(urlPath)) {
        const tokenPath = urlPath.startsWith('/api/public/invitation/') || urlPath.startsWith('/api/public/reset/'); // the token must not reach the log
        log('unencrypted_rejected', { address: h.address, 'urlPath': tokenPath ? '/api/public/…' : urlPath });
        throw new RequestError(403, HTTPS_NEEDED);
      }
      const ctx = { req, res, h, db, config, accounts, sessions, services, loginAnswer, cookieHead,
        cookieDelete, currentAccount: (/** @type {any} */ rq, /** @type {boolean} */ out) => current(rq, out, res), onFetch };
      return (await deriveOn(ctx, urlPath, method).catch((e) => { throw noHome ? forUnknownHome(e) : e; })) !== false;
    },
  };
}

/**
 * Map the path of the interface to the action.
 * @param {any} c context (request, reply, origin, services)
 * @param {string} urlPath
 * @param {string} method
 * @returns {Promise<boolean|undefined>} false if the path is unknown
 */
async function deriveOn(c, urlPath, method) {
  const inviteRow = INVITATION_PATH.exec(urlPath);
  if (inviteRow) return invitationAction(c, inviteRow[1], method);
  const reset = RESET_PATH.exec(urlPath);
  if (reset) return resetOn(c.db) ? invitationAction(c, reset[1], method, true) : false; // feature off: no such route
  
  if (c.services.files && (urlPath.startsWith('/api/files') || urlPath.endsWith('/file'))) {
    const account = needsAccount(c);
    if (await fileRoute(c, account, c.services.files, urlPath, method)) return true;
  }
  if (c.services.images && urlPath.startsWith('/api/images') && await imageRoute(c, needsAccount(c), c.services.images, urlPath, method)) return true;
  if (urlPath === '/api/wishes' || urlPath.startsWith('/api/wishes/')) return wishRoute(c, needsAccount(c), c.services, urlPath, method);
  if (urlPath === '/api/auth/state' && method === 'GET') return state(c);
  if (urlPath === '/api/auth/info' && method === 'GET') return info(c);
  if (urlPath === '/api/auth/legal-texts' && method === 'GET') return legalTexts(c);
  if (urlPath === '/api/auth/data-access' && method === 'GET') return guestInfo(c);
  if (urlPath === '/api/auth/two-factor' && method === 'GET') return twoFactor(c, (account) => c.accounts.factorState(account));
  if (method !== 'POST') return false;
  const factor = FACTOR_ACTIONS[/** @type {keyof typeof FACTOR_ACTIONS} */ (urlPath)];
  if (factor) return twoFactor(c, factor);
  const action = { '/api/auth/login': login, '/api/auth/logout': logout, '/api/auth/password': password, '/api/auth/delete-account': accountDelete,
    '/api/public/password-rules': rules }[urlPath];
  return action ? action(c) : false;
}

/** Second factor of the own account ("Mein Konto"): path to action with the body of the request. */
const FACTOR_ACTIONS = {
  '/api/auth/two-factor/start': (/** @type {any} */ account, /** @type {any} */ b, /** @type {any} */ a) => a.factorStart(account, b.password, b.code),
  '/api/auth/two-factor/confirm': (/** @type {any} */ account, /** @type {any} */ b, /** @type {any} */ a) => a.factorConfirm(account, b.code),
  '/api/auth/two-factor/off': (/** @type {any} */ account, /** @type {any} */ b, /** @type {any} */ a) => a.factorOff(account, b.password, b.code),
  '/api/auth/two-factor/recovery': (/** @type {any} */ account, /** @type {any} */ b, /** @type {any} */ a) => a.factorCodes(account, b.password, b.code),
};

/**
 * Signed-in guest reads or changes the own second factor.
 * @param {any} c
 * @param {(account: any, body: any, accounts: any) => any} action
 * @returns {Promise<boolean>}
 */
async function twoFactor(c, action) {
  const account = needsAccount(c);
  const b = c.req.method === 'POST' ? await readBody(c) : {};
  sendJson(c.res, 200, await action(account, b, c.accounts));
  return true;
}

/**
 * State for the interface: signed in or not (without data of third parties).
 * @param {any} c
 * @returns {boolean}
 */
function state(c) {
  const { account } = c.currentAccount(c.req, c.h.outside);
  sendJson(c.res, 200, account ? { signed_in: true, name: account.name, totp: Boolean(account.totp_secret), outside: c.h.outside } : { signed_in: false });
  return true;
}

/**
 * Hints for the interface without sign-in: who the workshop is and how to reach it (for the privacy notice; text from the app, text only).
 * @param {any} c
 * @returns {boolean}
 */
function info(c) {
  /** Read a setting as text. */
  const t = (/** @type {string} */ k) => setting(c.db, k, '');
  sendJson(c.res, 200, { workshop: t('workshop'), contact: t('contact'), delete_days: Number(t('delete_days')) || DELETE_DAYS_STANDARD,
    ip_days: Math.min(Number(t('ip_days')) || IP_DAYS_STANDARD, IP_DAYS_STANDARD), // the log keeps at most 7 days (ip-log.js), so show no more (k12d3-5)
    app_deletes: t('app_delete') !== '0', backup_months: Number(t('backup_months')) || 0,
    customers: legalTextsRead(c.db).customers, https: c.h.https, outside: c.h.outside, reset: resetOn(c.db) });
  return true;
}

/**
 * Imprint and privacy statement of the workshop, public and without sign-in (text only; empty as long as the app does not report "guests are customers too").
 * @param {any} c
 * @returns {boolean}
 */
function legalTexts(c) {
  sendJson(c.res, 200, legalTextsRead(c.db));
  return true;
}

/**
 * The information of the signed-in guest about their data in the gateway (Art. 15 GDPR): the same answer the app fetches for the workshop (never check values or secrets),
 * plus the responsible person and the deadlines. The part in the workshop's app comes from the workshop (the gateway does not know it).
 * @param {any} c
 * @returns {boolean}
 */
function guestInfo(c) {
  const account = needsAccount(c);
  /** Read a setting as text. */
  const t = (/** @type {string} */ k) => setting(c.db, k, '');
  const raw = c.services.info.forAccount(String(account.kid));
  const p = { workshop: t('workshop'), contact: t('contact'), deleteDays: Number(t('delete_days')) || DELETE_DAYS_STANDARD,
    ipDays: Math.min(Number(t('ip_days')) || IP_DAYS_STANDARD, IP_DAYS_STANDARD), zone: t('timezone') || TIMEZONE_STANDARD, nowSec: Math.floor(Date.now() / MS_PER_SECOND) };
  const a = buildInfo({ raw, ...p });
  if (new URL(String(c.req.url), 'http://x').searchParams.get('format') === 'text') {
    c.res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    c.res.end(infoText(a));
    return true;
  }
  sendJson(c.res, 200, a);
  return true;
}

/** Must the password meet every rule unless a second factor is set up? @param {any} c @returns {boolean} */
function strictFromOutside(c) {
  try { return accessRules(c.db, c.h.outside).strictWithoutTotp; } catch { return false; /* not open from outside: nothing to tell */ }
}

/**
 * Password rules for the display "what is still missing" (the rules exist only on the server, the interface has no copy).
 * @param {any} c
 * @returns {Promise<boolean>}
 */
async function rules(c) {
  const b = await readBody(c);
  const list = passwordRules(typeof b.password === 'string' ? b.password.slice(0, PASSWORD_CHECK_MAX) : '', [typeof b.name === 'string' ? b.name : '']);
  const all = strictFromOutside(c); // from outside with the level "strong password" every rule is needed without a second factor
  sendJson(c.res, 200, { rules: list.map((r) => ({ text: r.text, ok: r.ok, required: all || r.key === 'length' })), needs_all: all });
  return true;
}

/**
 * Log in.
 * @param {any} c
 * @returns {Promise<boolean>}
 */
async function login(c) {
  const b = await readBody(c);
  const result = await c.accounts.signIn({ name: b.name, password: b.password, code: b.code, outside: c.h.outside, address: c.h.address });
  c.loginAnswer(c.res, result, {}, c.h.https);
  return true;
}

/**
 * Sign out (the session ends in the database too).
 * @param {any} c
 * @returns {boolean}
 */
function logout(c) {
  const { token } = c.currentAccount(c.req, c.h.outside);
  if (token) c.sessions.end(token);
  c.res.setHeader('Set-Cookie', c.cookieDelete());
  sendJson(c.res, 200, { ok: true });
  return true;
}

/**
 * Account from the session, or 401.
 * @param {any} c
 * @returns {any}
 * @throws {RequestError} 401
 */
function needsAccount(c) {
  const { account } = c.currentAccount(c.req, c.h.outside);
  if (!account) throw new RequestError(401, 'Bitte anmelden.');
  if (c.onFetch && c.req.method === 'GET') c.onFetch(String(account.kid)); // reading fetch: counts for "heavy_fetch"
  return account;
}

/**
 * Change password.
 * @param {any} c
 * @returns {Promise<boolean>}
 */
async function password(c) {
  const account = needsAccount(c);
  const b = await readBody(c);
  const result = await c.accounts.changePassword(account, b.old_password, b.new_password, c.h.outside);
  sendJson(c.res, 200, { ok: true, others_signed_out: result.others });
  return true;
}

/**
 * Delete the account yourself.
 * @param {any} c
 * @returns {Promise<boolean>}
 */
async function accountDelete(c) {
  const account = needsAccount(c);
  const b = await readBody(c);
  await c.accounts.deleteSelf(account, b.password);
  c.res.setHeader('Set-Cookie', c.cookieDelete());
  sendJson(c.res, 200, { ok: true });
  return true;
}

/**
 * Invitation: GET shows the name and a suggestion for the second factor, POST creates the account.
 * @param {any} c
 * @param {string} token
 * @param {string} method
 * @returns {Promise<boolean>}
 */
async function invitationAction(c, token, method, isReset = false) {
  const { accounts, h: { address, outside } } = c;
  if (method === 'GET') {
    const checked = isReset ? accounts.checkReset(token, address, outside) : accounts.checkInvitation(token, address);
    const secret = newSecret();
    const demand = factorDemand(c.db, outside);
    sendJson(c.res, 200, { name: checked.name, secret, uri: otpAddress(secret, checked.name), ...demand });
    return true;
  }
  if (method !== 'POST') return false;
  const b = await readBody(c);
  const redeem = isReset ? accounts.redeemReset : accounts.redeemInvitation;
  const result = await redeem({ token, password: b.password, secret: b.secret, code: b.code, outside, address });
  c.loginAnswer(c.res, result, { recovery: result.recovery }, c.h.https);
  return true;
}
