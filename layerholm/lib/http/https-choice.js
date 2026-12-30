// The choice of the own HTTPS on Windows: what the settings page stores (setting https_app), what counts over what, and the checks before anything
// is saved. Order of precedence on Windows without a container: the choice stored in the app, then the environment of the service (Windows setup,
// start-windows). Everywhere else only the environment counts. The Windows setup drops the stored choice when the user chooses there on purpose
// (marker file https-reset.flag, like listen-reset.flag). The app keeps PATHS, never the content of certificate or key.
// Entry points: isWindowsApp, httpsStored, httpsResetApply, readChoice, checkChoice, loadFiles, envConfig, filesProblem.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isContainer } from './listen-scope.js';
import { CODES, checkPair } from './tls-check.mjs';

/** Name of the setting in the settings table: { on, port, cert, key } */
export const HTTPS_SETTING = 'https_app';
/** Marker file the Windows setup writes into the data folder when the user chose HTTPS on purpose */
export const HTTPS_RESET_FLAG = 'https-reset.flag';
/** Standard port of https://, the one port below 1024 that is allowed */
export const WEB_PORT = 443;
/** Ports from this one on need no special rights */
const FIRST_FREE_PORT = 1024;
/** Highest port number */
const LAST_PORT = 65535;
/** Port unless the user names another one */
export const DEFAULT_PORT = 8443;
/** Port of the own HTTPS in the Home Assistant add-on when "https" is on there */
const ADDON_HTTPS_PORT = 8443;
/** Ports of the guest gateway */
const GATEWAY_PORTS = [3100, 3101];
/** A certificate chain or a key is a few kilobytes */
const MAX_FILE_BYTES = 1024 * 1024;
/** So many links are followed until a path counts as broken */
const MAX_LINKS = 10;

/** @typedef {{ on: boolean, port: number, cert: string, key: string }} HttpsChoice */
/** guard = the paths come from the app and must lie on this PC, also at a restart or renewal
 * @typedef {{ port: number, cert: string, key: string, guard?: boolean }} HttpsConfig */

/** Runs the app on Windows without a container? LAYERHOLM_WINDOWS=1|0 decides for tests. @param {NodeJS.ProcessEnv} [env] @returns {boolean} */
export function isWindowsApp(env = process.env) {
  const windows = env.LAYERHOLM_WINDOWS ? env.LAYERHOLM_WINDOWS === '1' : process.platform === 'win32';
  return windows && !isContainer(env);
}

/**
 * Read the stored choice (unreadable or of the wrong shape = none).
 * @param {import('../core/types.js').Db} db
 * @returns {HttpsChoice|null}
 */
export function httpsStored(db) {
  try {
    const row = /** @type {{ value: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(HTTPS_SETTING));
    const v = row ? JSON.parse(row.value) : null;
    const fits = v && typeof v.on === 'boolean' && Number.isInteger(v.port) && typeof v.cert === 'string' && typeof v.key === 'string';
    return fits ? v : null;
  } catch { return null; } // table or value unreadable: no choice stored
}

/**
 * Apply the setup's deliberate choice: delete the stored choice once, then remove the flag file.
 * @param {import('../core/types.js').Db} db
 * @param {string} dataDir
 * @returns {boolean} true when the flag was there
 */
export function httpsResetApply(db, dataDir) {
  const flag = `${dataDir}/${HTTPS_RESET_FLAG}`;
  if (!fs.existsSync(flag)) return false;
  db.prepare('DELETE FROM settings WHERE key = ?').run(HTTPS_SETTING);
  fs.rmSync(flag, { force: true });
  return true;
}

/**
 * Settings for the own HTTPS from the environment: HTTPS_PORT + TLS_CERT + TLS_KEY (PEM files); in the Home Assistant add-on the options
 * "https", "certfile", "keyfile" (certificates from /ssl).
 * @param {NodeJS.ProcessEnv} env
 * @returns {HttpsConfig|null} null if no HTTPS is set up
 */
export function envConfig(env) {
  let port = Number(env.HTTPS_PORT || 0), cert = env.TLS_CERT || '', key = env.TLS_KEY || '';
  try {
    const o = JSON.parse(fs.readFileSync('/data/options.json', 'utf8'));
    if (o && o.https) {
      port = port || ADDON_HTTPS_PORT;
      cert = cert || path.join('/ssl', o.certfile || 'fullchain.pem');
      key = key || path.join('/ssl', o.keyfile || 'privkey.pem');
    }
  } catch { /* not Home Assistant */ }
  return port && cert && key ? { port, cert, key } : null;
}

/** A refusal with a German sentence for the user; reason and file are what the status page shows. */
export class HttpsRefused extends Error {
  /** @param {string} message @param {string} [reason] @param {string} [file] */
  constructor(message, reason = message, file = '') {
    super(message);
    this.reason = reason;
    this.file = file;
  }
}

/** Windows drive path or, elsewhere, an absolute path that is no network share. @param {string} file @returns {boolean} */
function onThisComputer(file) {
  if (process.platform !== 'win32') return file.startsWith('/') && !file.startsWith('//');
  return /^[A-Za-z]:[\\/]/.test(file) && !file.slice('C:'.length).includes(':');
}

/** Target of a link, without the long-path prefix Windows puts in front of drive paths. @param {string} link @returns {string} */
const linkTarget = (link) => fs.readlinkSync(link).replace(/^\\\\\?\\(?=[A-Za-z]:|Volume\{)/, '');

/**
 * Every part of the path, one after the other: a link that leads to a network share would send the account of the app to a foreign computer, so
 * the target is read (nothing is opened) before anything follows it.
 * @param {string} file
 * @param {number} [hops]
 * @returns {boolean} true = stays on this computer
 */
function linksStayLocal(file, hops = 0) {
  if (hops > MAX_LINKS || !onThisComputer(file)) return false;
  const { root } = path.parse(file), parts = file.slice(root.length).split(/[\\/]+/).filter(Boolean);
  let at = root;
  for (let i = 0; i < parts.length; i++) {
    const next = path.join(at, parts[i]);
    let link = false;
    try { link = fs.lstatSync(next).isSymbolicLink(); } catch { return true; } // missing: the caller says so
    if (!link) { at = next; continue; }
    const target = linkTarget(next);
    if (path.isAbsolute(target) && !onThisComputer(target)) return false; // before path.resolve, which would tidy a share into a folder
    if (target.startsWith('Volume{')) { at = next; continue; } // a drive mounted into a folder
    return linksStayLocal(path.resolve(at, target, ...parts.slice(i + 1)), hops + 1);
  }
  return true;
}

/** A mapped network drive shows its share as the real path. @param {string} file @param {(file: string) => string} realpath @returns {boolean} */
function realOnThisComputer(file, realpath) {
  try { return !realpath(file).startsWith('\\\\'); } catch { return true; } // missing: the caller says so
}

/**
 * Refuses every path that is not a file on this computer (UNC, \\?\, //server, network drive, link to a share).
 * @param {string} file
 * @param {(file: string) => string} [realpath]
 * @returns {void}
 */
export function localPathCheck(file, realpath = fs.realpathSync.native) {
  if (linksStayLocal(file) && realOnThisComputer(file, realpath)) return;
  const text = `Layerholm liest nur Dateien auf diesem PC. Kopiere diese Datei in einen Ordner auf einem Laufwerk dieses PCs: ${file}`;
  throw new HttpsRefused(text, 'Datei liegt nicht auf diesem PC', file);
}

/** Why a file cannot be read, as a refusal; nothing of its content. @param {any} e @param {string} file @returns {HttpsRefused} */
function readRefused(e, file) {
  if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return new HttpsRefused(`Diese Datei gibt es nicht: ${file}`, 'Datei fehlt', file);
  if (e.code === 'EACCES' || e.code === 'EPERM') {
    return new HttpsRefused(`Layerholm darf diese Datei nicht lesen (als Dienst: Konto „Lokaler Dienst“): ${file}`, 'keine Leserechte', file);
  }
  return new HttpsRefused(`Diese Datei lässt sich nicht lesen: ${file}`, 'Datei nicht lesbar', file);
}

/** Content of one of the two files. @param {string} file @param {boolean} guard @returns {Buffer} */
function readPem(file, guard) {
  if (guard) localPathCheck(file);
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) throw new HttpsRefused(`Das ist keine Zertifikats- oder Schlüsseldatei: ${file}`, 'keine PEM-Datei', file);
    return fs.readFileSync(file);
  } catch (e) {
    throw e instanceof HttpsRefused ? e : readRefused(e, file);
  }
}

/**
 * Certificate and key from the files, with the end of the certificate and its first host name.
 * @param {HttpsConfig} cfg
 * @returns {{ options: { cert: Buffer, key: Buffer }, notAfter: number, name: string }}
 */
export function loadFiles(cfg) {
  const cert = readPem(cfg.cert, !!cfg.guard), key = readPem(cfg.key, !!cfg.guard);
  const x509 = new crypto.X509Certificate(cert);
  const name = (x509.subjectAltName || '').split(', ').find((n) => n.startsWith('DNS:') && !n.includes('*'))?.slice('DNS:'.length) || '';
  return { options: { cert, key }, notAfter: Date.parse(x509.validTo), name };
}

/** The sentences of the setup (https.iss, HttpsPairText); a test keeps them the same. @type {Record<number, string>} */
export const PAIR_TEXT = {
  [CODES.certUnreadable]: 'Das Zertifikat lässt sich nicht lesen.',
  [CODES.keyUnreadable]: 'Der Schlüssel lässt sich nicht lesen.',
  [CODES.noCert]: 'Die Datei für das Zertifikat enthält kein Zertifikat im PEM-Format.',
  [CODES.noKey]: 'Die Datei für den Schlüssel enthält keinen privaten Schlüssel im PEM-Format.',
  [CODES.keyEncrypted]: 'Der Schlüssel ist mit einem Passwort geschützt. Layerholm braucht ihn ohne Passwort.',
  [CODES.mismatch]: 'Zertifikat und Schlüssel passen nicht zusammen.',
  [CODES.expired]: 'Das Zertifikat ist abgelaufen.',
  [CODES.early]: 'Das Zertifikat gilt noch nicht. Prüfe das Datum dieses PCs.',
  [CODES.refused]: 'Das Zertifikat oder der Schlüssel ist zu schwach oder beschädigt.',
};
/** What to do about it at the start of the app, where no window is open. @type {Record<number, string>} */
const PAIR_ADVICE = {
  [CODES.keyEncrypted]: 'Speichere ihn ohne Passwort und starte Layerholm neu.',
  [CODES.mismatch]: 'Nimm den Schlüssel, der zu diesem Zertifikat gehört, und starte Layerholm neu.',
};
const PAIR_ADVICE_OTHER = 'Tausch die Datei aus und starte Layerholm neu.';

/** What is wrong with the pair in these files; ok when it cannot be told. @param {HttpsConfig} cfg @returns {number} */
function pairCode(cfg) {
  try {
    return checkPair(readPem(cfg.cert, !!cfg.guard).toString('utf8'), readPem(cfg.key, !!cfg.guard).toString('utf8'));
  } catch { return CODES.ok; } // not readable any more: the general sentence
}

/**
 * Why HTTPS cannot use the files, the file name last behind ": " or " · " (cut off for non-admins); nothing of their content.
 * @param {any} e
 * @param {HttpsConfig} cfg
 * @returns {string}
 */
export function filesProblem(e, cfg) {
  if (e instanceof HttpsRefused) return e.file ? `${e.reason}: ${e.file}` : e.reason;
  const code = pairCode(cfg), files = `${cfg.cert}, ${cfg.key}`;
  if (!PAIR_TEXT[code]) return `Zertifikat oder Schlüssel unbrauchbar: ${files}`;
  return `${PAIR_TEXT[code]} ${PAIR_ADVICE[code] || PAIR_ADVICE_OTHER} · ${files}`;
}

/** Also the sentence of the setup */
export const PORT_RANGE_TEXT = 'Der HTTPS-Port muss 443 oder eine Zahl zwischen 1024 und 65535 sein (normal: 8443).';
/** Also the sentence of the setup */
export const PORT_TAKEN_BY_APP_TEXT = 'Der HTTPS-Port darf nicht der normale Port sein und auch nicht 3100 oder 3101 (die nutzt der Gast-Zugang).';
/** Also the sentence of the setup */
export const portBusyText = (/** @type {number} */ port) => `Den Port ${port} benutzt schon ein anderes Programm. Wähle einen anderen HTTPS-Port (normal: 8443).`;

/** Why the port cannot be used, "" = fine. @param {number} port @param {number} httpPort @returns {string} */
export function httpsPortProblem(port, httpPort) {
  if (!Number.isInteger(port) || (port !== WEB_PORT && (port < FIRST_FREE_PORT || port > LAST_PORT))) return PORT_RANGE_TEXT;
  return port === httpPort || GATEWAY_PORTS.includes(port) ? PORT_TAKEN_BY_APP_TEXT : '';
}

/** A pasted path often comes with quotes around it. @param {unknown} value @returns {string} */
const pasted = (value) => String(typeof value === 'string' ? value : '').trim().replace(/^"(.*)"$/, '$1').trim();

/**
 * What the settings page sent, in shape. A missing port is the default.
 * @param {any} body
 * @returns {HttpsChoice}
 */
export function readChoice(body) {
  if (!body || typeof body !== 'object' || typeof body.on !== 'boolean') throw new HttpsRefused('Schalte HTTPS ein oder aus.');
  const port = body.port === undefined || body.port === '' ? DEFAULT_PORT : Number(body.port);
  return { on: body.on, port: Number.isInteger(port) && port > 0 && port <= LAST_PORT ? port : (body.on ? 0 : DEFAULT_PORT), cert: pasted(body.cert), key: pasted(body.key) };
}

/**
 * Everything that can be said before the port is opened: port number, files, PEM, fitting, not run out, no password.
 * @param {HttpsChoice} choice with on = true
 * @param {number} httpPort
 * @returns {HttpsConfig}
 */
export function checkChoice(choice, httpPort) {
  const port = httpsPortProblem(choice.port, httpPort);
  if (port) throw new HttpsRefused(port);
  if (!choice.cert || !choice.key) throw new HttpsRefused('Trag den Pfad zum Zertifikat und den Pfad zum Schlüssel ein.');
  const cfg = { port: choice.port, cert: choice.cert, key: choice.key, guard: true };
  const cert = readPem(cfg.cert, true).toString('utf8'), key = readPem(cfg.key, true).toString('utf8');
  const code = checkPair(cert, key);
  if (code !== CODES.ok) throw new HttpsRefused(PAIR_TEXT[code]);
  return cfg;
}
