// Set-up code (decision 15.12.2026, finding s12d3-3): as long as there is no account, the routes that build the first state of the
// installation (first admin account, restoring a backup, importing a package) need a random code that only the owner of the machine can
// read: it is written to the data folder (mode 0600, on Windows only administrators, SYSTEM and the service account) and to the log.
// The code is reused over restarts and removed as soon as an account exists. LAYERHOLM_SETUP_CODE=0 turns the duty off.
// Entry points: createSetupCode({ dataDir, userCount, HttpError }) -> { sync, announce, require, required }.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { environment } from '../core/environment.js';
import { sameConstantTime } from '../util/util.js';

/** File in the data folder that holds the code (also read by install.sh and the Windows set-up) */
export const SETUP_CODE_FILE = 'setup-code.txt';
/** Request header that carries the code */
export const SETUP_CODE_HEADER = 'x-setup-code';
/** Letters and digits without look-alikes (no 0 O 1 I L), 31 characters */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const GROUPS = 3, GROUP_LENGTH = 4;
const FILE_MODE = 0o600;
/** Wrong codes counted over this window ... */
const FAIL_WINDOW_MS = 10 * 60 * 1000;
/** ... and an address is locked above this many (a code has about 60 bit, so this is far beyond any guessing) */
const MAX_FAILS = 8;
/** Generous limit over all addresses together within the same window (against guessing from many addresses). Short lock, ends by itself. */
const MAX_FAILS_ALL = 200;
/** Addresses remembered at most (oldest dropped first) */
const MAX_ADDRESSES = 500;
const ICACLS_TIMEOUT_MS = 10000;
const MS_PER_MINUTE = 60000;

/**
 * New random code in the form ABCD-EFGH-JKMN.
 * @returns {string}
 */
export function newSetupCode() {
  const letters = Array.from({ length: GROUPS * GROUP_LENGTH }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
  return letters.match(new RegExp(`.{${GROUP_LENGTH}}`, 'g'))?.join('-') ?? '';
}

/**
 * Input as typed (lower case, spaces, missing dashes) brought to the stored form; anything else comes back as an empty string.
 * @param {unknown} input
 * @returns {string}
 */
export function normalizeSetupCode(input) {
  const flat = String(input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (flat.length !== GROUPS * GROUP_LENGTH) return '';
  return flat.match(new RegExp(`.{${GROUP_LENGTH}}`, 'g'))?.join('-') ?? '';
}

/**
 * Is the duty switched on? Default yes; LAYERHOLM_SETUP_CODE=0 (or false, off, no) turns it off.
 * @param {Record<string, string|undefined>} [env]
 * @returns {boolean}
 */
export function setupCodeEnabled(env = process.env) {
  return !['0', 'false', 'off', 'no'].includes(String(environment('SETUP_CODE', env) ?? '').trim().toLowerCase());
}

/**
 * Windows: only administrators, SYSTEM and the account of this process may touch the file (the inherited rights of the data folder
 * may let every user read). Fails closed: when the rights cannot be set, the caller removes the file and the set-up stays locked.
 * @param {string} file
 * @returns {void}
 * @throws {Error} when whoami or icacls fail
 */
function restrictOnWindows(file) {
  const system32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  const options = { encoding: /** @type {const} */ ('utf8'), timeout: ICACLS_TIMEOUT_MS, windowsHide: true };
  const sid = /S-1-[0-9-]+/.exec(execFileSync(path.join(system32, 'whoami.exe'), ['/user', '/fo', 'csv', '/nh'], options))?.[0];
  if (!sid) throw new Error('Konto dieses Prozesses nicht ermittelbar');
  execFileSync(path.join(system32, 'icacls.exe'), [file, '/inheritance:r', '/grant:r', '*S-1-5-18:F', '*S-1-5-32-544:F', `*${sid}:F`], { ...options, stdio: 'ignore' });
}

/**
 * Run as root (`--reset-password` through docker exec): the file has to belong to the owner of the data folder, or the app cannot read it.
 * @param {number} fd open file
 * @param {string} folder data folder
 * @param {{ getuid?: () => number }} [proc] process (for tests)
 * @param {(fd: number, uid: number, gid: number) => void} [chown] (for tests)
 * @returns {void}
 */
export function giveToFolderOwner(fd, folder, proc = process, chown = fs.fchownSync) {
  if (proc.getuid?.() !== 0) return;
  const owner = fs.statSync(folder);
  chown(fd, owner.uid, owner.gid);
}

/**
 * Write the code file so that it is never readable by others: created empty with 0600 (Windows: rights set first), then filled.
 * @param {string} file
 * @param {string} code
 * @returns {void}
 */
function writeCodeFile(file, code) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.rmSync(tmp, { force: true });
  const fd = fs.openSync(tmp, 'wx', FILE_MODE);
  try {
    if (process.platform === 'win32') restrictOnWindows(tmp);
    else { fs.fchmodSync(fd, FILE_MODE); giveToFolderOwner(fd, path.dirname(file)); }
    fs.writeSync(fd, `${code}\n`);
  } catch (e) { fs.closeSync(fd); fs.rmSync(tmp, { force: true }); throw e; }
  fs.closeSync(fd);
  fs.renameSync(tmp, file);
}

/** SHA-256 of a text, so that both sides of the comparison have the same length. @param {string} text @returns {Buffer} */
function digestOf(text) { return crypto.createHash('sha256').update(text).digest(); }

/** The first account was created meanwhile (409): the app switches to the sign-in. */
export const accountExists = (/** @type {new (status: number, message: string) => Error} */ HttpError) => Object.assign(
  new HttpError(409, 'Es gibt schon ein Konto. Melde dich an'), { reason: 'account_exists' });
/**
 * After `--reset-password`: name the new code in the output of that command. Windows: a file written here would be readable by this account only,
 * not by the service, so the app creates it at its next start.
 * @param {{ announce: () => void, file: string }} setupCode
 * @param {string} [platform]
 * @param {Record<string, string|undefined>} [env]
 * @returns {void}
 */
export function announceAfterReset(setupCode, platform = process.platform, env = process.env) {
  if (platform !== 'win32') { setupCode.announce(); return; }
  if (setupCodeEnabled(env)) console.log(`Den neuen Einrichtungscode legt Layerholm beim nächsten Start an. Er steht dann in der Datei ${setupCode.file}.`);
}

/** Stand-in without a duty, for callers that get no set-up code (tests that build the pieces themselves) */
export const NO_SETUP_CODE = {
  /** Nothing to check. @returns {void} */
  require() {},
  /** Nothing to keep in line. @returns {null} */
  sync() { return null; },
  /** Never needed. @returns {boolean} */
  required() { return false; },
};

/**
 * Set-up code: file in the data folder, check of requests, limit of wrong tries.
 * Wrong codes are counted per address (addressOf, in the app the same key as the login brake, proxy rules included), so one device
 * cannot lock the owner out. Above that, a generous limit over all addresses together (MAX_FAILS_ALL per window) answers 429 to every wrong code
 * until old failures leave the window (the right code passes the global lock, not the lock of its own address); only failures below the limit are counted,
 * so an attacker cannot extend the lock by hammering.
 * The owner can always end it at once by restarting Layerholm (the counters live in memory).
 * @param {{ dataDir: string, userCount: () => number, HttpError: import('../core/types.js').HttpErrorClass,
 *   env?: Record<string, string|undefined>, now?: () => number, addressOf?: (req: any) => string }} deps
 * @returns {{ sync: () => string|null, announce: () => void, required: () => boolean, require: (req: import('node:http').IncomingMessage) => void,
 *   file: string }}
 */
export function createSetupCode({ dataDir, userCount, HttpError, env = process.env, now = Date.now,
  addressOf = (req) => String(req.socket?.remoteAddress ?? '') }) {
  const file = path.join(dataDir, SETUP_CODE_FILE);
  /** @type {Map<string, number[]>} times of the wrong codes per address */
  const failsOf = new Map();
  /** @type {number[]} times of the wrong codes of all addresses together */
  let failsAll = [];
  /** @param {number[]} list @param {number} at @returns {number[]} */
  const recent = (list, at) => list.filter((t) => at - t < FAIL_WINDOW_MS);
  /** @param {number} minutes @returns {Error} */
  const tooMany = (minutes) => new HttpError(429, `Zu viele falsche Einrichtungscodes. Warte ${minutes} Minute(n) oder starte Layerholm neu.`);

  /** Code stored in the file, or '' when missing or damaged. @returns {string} */
  function stored() {
    return fs.existsSync(file) ? normalizeSetupCode(fs.readFileSync(file, 'utf8')) : '';
  }
  /**
   * Bring the file in line with the state: code present while there is no account and the duty is on, otherwise no file.
   * @returns {string|null} the code that is valid now, null = none needed
   */
  function sync() {
    if (!setupCodeEnabled(env) || userCount() > 0) { fs.rmSync(file, { force: true }); return null; }
    const code = stored();
    if (code) return code;
    const fresh = newSetupCode();
    writeCodeFile(file, fresh);
    return fresh;
  }
  /** Does a request need the code right now? @returns {boolean} */
  const required = () => sync() !== null;
  /** Start: make sure the code exists and say where it is in the log. @returns {void} */
  function announce() {
    let code = null;
    try { code = sync(); } catch (e) {
      console.error(`Einrichtungscode: Datei ${SETUP_CODE_FILE} nicht schreibbar (${/** @type {Error} */ (e).message}). `
        + 'Das erste Konto lässt sich so nicht anlegen. Ausweg: LAYERHOLM_SETUP_CODE=0 setzen.');
    }
    if (code) console.log(`Einrichtungscode für das erste Konto: ${code} (steht auch in der Datei ${file})`);
  }
  /**
   * Refuse a request without the right code. Does nothing when no code is needed.
   * @param {import('node:http').IncomingMessage} req
   * @returns {void}
   * @throws {HttpError} 403 without or with a wrong code, 429 after too many wrong ones
   */
  function requireCode(req) {
    const code = sync();
    if (!code) return;
    const at = now(), address = addressOf(req);
    const given = normalizeSetupCode(req.headers[SETUP_CODE_HEADER]);
    const own = recent(failsOf.get(address) ?? [], at);
    if (own.length >= MAX_FAILS) throw tooMany(Math.ceil((FAIL_WINDOW_MS - (at - own[0])) / MS_PER_MINUTE)); // a locked address stays locked, even for the right code
    if (given && sameConstantTime(digestOf(given), digestOf(code))) return; // the global lock never stops the right code
    failsAll = recent(failsAll, at);
    if (failsAll.length >= MAX_FAILS_ALL) throw tooMany(Math.ceil((FAIL_WINDOW_MS - (at - failsAll[0])) / MS_PER_MINUTE));
    if (!given) throw new HttpError(403, 'Dafür brauchst du den Einrichtungscode.'); // no guess, so no count
    if (!failsOf.has(address) && failsOf.size >= MAX_ADDRESSES) failsOf.delete(/** @type {string} */ (failsOf.keys().next().value));
    failsOf.delete(address); // re-insert: the map stays ordered by last use
    failsOf.set(address, [...own, at]);
    failsAll.push(at);
    throw new HttpError(403, 'Der Einrichtungscode stimmt nicht.');
  }
  return { sync, announce, required, require: requireCode, file };
}
