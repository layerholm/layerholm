// Configuration of the guest gateway: environment variables, plus an optional gateway.env file in the data folder (formerly pforte.env).
// Entry point: loadConfig(env). The gateway is off without GATEWAY_ENABLED=1 (default) and does not start then.
// Rule: environment variable before file before default. Ports 3100 (guests) and 3101 (internal, app only) can be changed.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEGACY_ENV, legacyEnvTranslate, legacyEnvLines } from './legacy-env.js';
import { legacyRows, oldNameOf } from './route-aliases.js';

/** Defaults (concept A1, A7). The internal sync port binds only to the own address until someone sets something else. */
const STANDARD_PORT = 3100;
const STANDARD_SYNC_PORT = 3101;
const STANDARD_WINDOW_SEC = 120;
const STANDARD_BODY_BYTES = 65536;
const STANDARD_EVENT_PAGE = 100;
const MB = 1048576;
const STANDARD_FILE_MB = 50;
const STANDARD_PLACE_MB = 500;
const STANDARD_TAG_MB = 150;
const DEFAULT_UPLOADS_PER_DAY = 3;
const STANDARD_APP_STILL_HOURS = 48;
/** Limit of the file that clamd still scans (StreamMaxLength, clamd default: 25 MB) */
const STANDARD_CLAMD_MB = 25;
/** Guest photos: 6 MB per image (a phone photo is 2 to 5 MB), at most 6 per wish (including the messages) */
const STANDARD_IMAGE_MB = 6;
const STANDARD_IMAGES_PER_WISH = 6;
const DEFAULTS = {
  port: STANDARD_PORT, host: '0.0.0.0', syncPort: STANDARD_SYNC_PORT, syncHost: '127.0.0.1',
  windowSec: STANDARD_WINDOW_SEC, maxBodyBytes: STANDARD_BODY_BYTES, eventPage: STANDARD_EVENT_PAGE,
  fileMb: STANDARD_FILE_MB, filesSpaceMb: STANDARD_PLACE_MB, fileDayMb: STANDARD_TAG_MB, fileUploadsPerDay: DEFAULT_UPLOADS_PER_DAY, appSilentHours: STANDARD_APP_STILL_HOURS,
  clamdMb: STANDARD_CLAMD_MB, imageMb: STANDARD_IMAGE_MB, imagesPerWish: STANDARD_IMAGES_PER_WISH,
};
const PORT_MAX = 65535;
const WINDOW_MAX_SEC = 3600;
const BODY_MAX_BYTES = 1048576;
const PAGE_MAX = 1000;
/** never more than the app loads from the gateway (gateway-files.js: 60 MB) */
const FILE_MB_MAX = 60;
const PLACE_MB_MAX = 100000;
const UPLOADS_MAX = 100;
const IMAGE_MB_MAX = 25;
const IMAGES_PER_WISH_MAX = 20;
const HOURS_MAX = 8760;
const HOUR_SEC = 3600;
const ENV_FILE = 'gateway.env';
/** Name of the settings file before the English names; it still counts when gateway.env is missing (a note goes to the log) */
const OLD_ENV_FILE = oldNameOf('env-file', ENV_FILE);
/** Words of a settings switch (the old words of the time before are read from the alias table) */
const switchWords = (/** @type {string} */ value) => legacyRows('env-value').filter((r) => r.name === value).map((r) => r.old);
const TRUE = new Set(['1', 'true', ...switchWords('true')]);
const OUT = new Set(['0', 'false', ...switchWords('false')]);

/** Error in the configuration (the message is meant for the operator, without secrets). */
export class ConfigError extends Error {}

/**
 * Read the "NAME=value" lines of an env file; blank lines and lines starting with # are skipped.
 * @param {string} text File content
 * @returns {Record<string, string>}
 */
export function readEnvText(text) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
  }
  return out;
}

/**
 * Whole number within the allowed range from a text value.
 * @param {string} name Name of the setting (for the message)
 * @param {string|undefined} raw Value or undefined (then default)
 * @param {number} defaults
 * @param {number} min smallest allowed value
 * @param {number} max largest allowed value
 * @returns {number}
 * @throws {ConfigError} on text, a decimal number or a value outside the range
 */
function number(name, raw, defaults, min, max) {
  if (raw === undefined || raw === '') return defaults;
  const n = Number(raw);
  if (!/^\d+$/.test(raw) || n < min || n > max) throw new ConfigError(`${name} muss eine ganze Zahl von ${min} bis ${max} sein.`);
  return n;
}

/**
 * Address (IPv4 or IPv6) from a text value; names are not allowed, so nothing has to be resolved.
 * @param {string} name
 * @param {string|undefined} raw
 * @param {string} defaults
 * @returns {string}
 * @throws {ConfigError}
 */
function address(name, raw, defaults) {
  if (raw === undefined || raw === '') return defaults;
  if (!net.isIP(raw)) throw new ConfigError(`${name} muss eine IP-Adresse sein (z. B. 127.0.0.1 oder 0.0.0.0).`);
  return raw;
}

/** Default of the registered proxies: only the own machine (reverse proxy on the same device). */
const PROXY_DEFAULT = ['127.0.0.1', '::1'];
const PROXY_MAX = 16;
const IPV4_BITS = 32;
const IPV6_BITS = 128;

/**
 * List of IP addresses (comma separated) from a text value; names are not allowed.
 * @param {string} name
 * @param {string|undefined} raw
 * @param {string[]} defaults
 * @returns {string[]}
 * @throws {ConfigError}
 */
function addressList(name, raw, defaults) {
  if (raw === undefined || raw === '') return defaults;
  const list = raw.split(',').map((t) => t.trim()).filter(Boolean);
  if (!list.length || list.length > PROXY_MAX || list.some((a) => !net.isIP(a))) {
    throw new ConfigError(`${name} muss eine Liste von IP-Adressen sein (durch Komma getrennt, höchstens ${PROXY_MAX}).`);
  }
  return list;
}

/**
 * Networks that count as "inside" (GATEWAY_INNER_NETWORKS): addresses or networks with a prefix, comma separated, e.g. 192.168.178.0/24.
 * @param {string|undefined} raw
 * @returns {string[]}
 * @throws {ConfigError}
 */
function insideMeshes(raw) {
  const list = String(raw || '').split(',').map((t) => t.trim()).filter(Boolean);
  /** Is the entry an address or a network with a prefix? */
  const gut = (/** @type {string} */ t) => {
    const [adr, prefix] = t.split('/');
    if (!net.isIP(adr)) return false;
    if (prefix === undefined) return true;
    return /^\d{1,3}$/.test(prefix) && Number(prefix) <= (net.isIPv6(adr) ? IPV6_BITS : IPV4_BITS);
  };
  if (list.length > PROXY_MAX || list.some((t) => !gut(t))) {
    throw new ConfigError(`GATEWAY_INNER_NETWORKS muss eine Liste von Adressen oder Netzen sein (z. B. 192.168.178.0/24, durch Komma getrennt, höchstens ${PROXY_MAX}).`);
  }
  return list;
}

/**
 * Does the gateway run in a Docker container? GATEWAY_DOCKER=1 or 0 decides; otherwise the file /.dockerenv tells (it is under
 * `node --permission` usually not readable, so docker-entrypoint.sh sets GATEWAY_DOCKER=1).
 * @param {string|undefined} raw Value of GATEWAY_DOCKER
 * @returns {boolean}
 */
function inDocker(raw) {
  const t = String(raw || '').toLowerCase();
  if (TRUE.has(t)) return true;
  if (OUT.has(t)) return false;
  try { return fs.existsSync('/.dockerenv'); } catch { return false; /* no read access (permission model): unknown, not Docker */ }
}

/**
 * Target of the virus scanner clamd: empty = instant scan off; a path (Unix socket, on Windows a named pipe \\.\pipe\…), "unix:<path>" or "tcp:<IP>:<port>".
 * Names are not resolved (IP addresses only), so the gateway never asks the outside (SEC-12).
 * @param {string|undefined} raw
 * @returns {{ path: string }|{ host: string, port: number }|null}
 * @throws {ConfigError}
 */
export function clamdTarget(raw) {
  const t = String(raw || '').trim();
  if (!t) return null;
  const tcp = /^tcp:(.+):(\d{1,5})$/i.exec(t);
  if (tcp) {
    const port = Number(tcp[2]);
    const host = tcp[1].replace(/^\[|\]$/g, '');
    if (!net.isIP(host) || port < 1 || port > PORT_MAX) throw new ConfigError('GATEWAY_CLAMD muss tcp:<IP-Adresse>:<Port> lauten (ohne Rechnernamen).');
    return { host, port };
  }
  const sockPath = t.replace(/^unix:/i, '');
  if (!/^([/\\]|[A-Za-z]:[/\\])/.test(sockPath) || /\p{Cc}/u.test(sockPath)) {
    throw new ConfigError('GATEWAY_CLAMD muss ein absoluter Socket-Pfad, unix:<Pfad> oder tcp:<IP>:<Port> sein.');
  }
  return { path: sockPath };
}

/**
 * Data folder of the app for the separation self-test (M5): absolute paths, separated by semicolons; empty = not given.
 * @param {string|undefined} raw
 * @returns {string[]}
 * @throws {ConfigError}
 */
function appDataList(raw) {
  const list = String(raw || '').split(';').map((s) => s.trim()).filter(Boolean);
  if (list.length > PROXY_MAX || list.some((p) => !/^([/\\]|[A-Za-z]:[/\\])/.test(p) || /\p{Cc}/u.test(p))) {
    throw new ConfigError(`GATEWAY_APP_DATA muss eine Liste absoluter Pfade sein (durch Semikolon getrennt, höchstens ${PROXY_MAX}).`);
  }
  return list;
}

/**
 * Program folder of the gateway (the folder that contains server.js).
 * @returns {string}
 */
export function programFolder() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
}

/**
 * Read gateway.env in the data folder (missing: empty). If only the old pforte.env exists, it applies and a hint line names the new file;
 * if both exist, gateway.env applies and pforte.env is ignored (hint).
 * @param {string} dataFolder
 * @returns {{ values: Record<string, string>, lines: string[] }}
 */
function fileValues(dataFolder) {
  const file = path.join(dataFolder, ENV_FILE), old = path.join(dataFolder, OLD_ENV_FILE);
  if (fs.existsSync(file)) {
    const ignored = fs.existsSync(old) ? [`Hinweis: ${OLD_ENV_FILE} ist veraltet und wird ignoriert, weil ${ENV_FILE} da ist.`] : [];
    return { values: readEnvText(fs.readFileSync(file, 'utf8')), lines: ignored };
  }
  if (!fs.existsSync(old)) return { values: {}, lines: [] };
  return { values: readEnvText(fs.readFileSync(old, 'utf8')),
    lines: [`Hinweis: Die Datei ${OLD_ENV_FILE} ist veraltet, bitte in ${ENV_FILE} umbenennen (der alte Name gilt vorerst weiter).`] };
}

/**
 * Settings for file uploads (M4): off by default; the instant scan only with a configured clamd.
 * @param {Record<string, string|undefined>} w Values from environment and configuration file
 * @param {string} dataFolder
 * @returns {{ files: boolean, filesFolder: string, fileMaxBytes: number, filesSpaceBytes: number, fileDayBytes: number, fileUploadsPerDay: number,
 *   appSilentSec: number, clamd: ReturnType<typeof clamdTarget>, clamdStrict: boolean, clamdMaxBytes: number }}
 * @throws {ConfigError} on unusable values
 */
function fileConfig(w, dataFolder) {
  /** Strict check: explicitly on/off, otherwise on as soon as clamd is configured (D5). */
  const strict = (/** @type {string|undefined} */ raw, /** @type {boolean} */ defaults) => {
    const t = String(raw || '').toLowerCase();
    return TRUE.has(t) ? true : OUT.has(t) ? false : defaults;
  };
  const clamd = clamdTarget(w.GATEWAY_CLAMD);
  return {
    files: TRUE.has(String(w.GATEWAY_FILES || '').toLowerCase()), filesFolder: path.join(dataFolder, 'files'),
    fileMaxBytes: number('GATEWAY_FILE_MAX_MB', w.GATEWAY_FILE_MAX_MB, DEFAULTS.fileMb, 1, FILE_MB_MAX) * MB,
    filesSpaceBytes: number('GATEWAY_FILES_SPACE_MB', w.GATEWAY_FILES_SPACE_MB, DEFAULTS.filesSpaceMb, 1, PLACE_MB_MAX) * MB,
    fileDayBytes: number('GATEWAY_FILE_DAY_MB', w.GATEWAY_FILE_DAY_MB, DEFAULTS.fileDayMb, 1, PLACE_MB_MAX) * MB,
    fileUploadsPerDay: number('GATEWAY_FILE_UPLOADS_PER_DAY', w.GATEWAY_FILE_UPLOADS_PER_DAY, DEFAULTS.fileUploadsPerDay, 1, UPLOADS_MAX),
    appSilentSec: number('GATEWAY_FILE_APP_SILENT_HOURS', w.GATEWAY_FILE_APP_SILENT_HOURS, DEFAULTS.appSilentHours, 1, HOURS_MAX) * HOUR_SEC,
    clamd, clamdStrict: strict(w.GATEWAY_CLAMD_STRICT, Boolean(clamd)),
    clamdMaxBytes: number('GATEWAY_CLAMD_MAX_MB', w.GATEWAY_CLAMD_MAX_MB, DEFAULTS.clamdMb, 1, FILE_MB_MAX) * MB,
  };
}

/**
 * Guest photos (attachments to wishes and messages). Whether the feature is on is decided by the app (feature "guest_gateway_photos", command features_set); only the
 * limits and the virus check are here: it is mandatory (without a reachable clamd the gateway accepts no photo) and only switched off explicitly with GATEWAY_IMAGE_SCAN=0.
 * @param {Record<string, string|undefined>} w
 * @returns {{ imageMaxBytes: number, imagesPerWish: number, imageScan: boolean }}
 * @throws {ConfigError} on unusable values
 */
function imageConfig(w) {
  return { imageMaxBytes: number('GATEWAY_IMAGE_MAX_MB', w.GATEWAY_IMAGE_MAX_MB, DEFAULTS.imageMb, 1, IMAGE_MB_MAX) * MB,
    imagesPerWish: number('GATEWAY_IMAGES_PER_WISH', w.GATEWAY_IMAGES_PER_WISH, DEFAULTS.imagesPerWish, 1, IMAGES_PER_WISH_MAX),
    imageScan: !OUT.has(String(w.GATEWAY_IMAGE_SCAN || '').toLowerCase()) };
}

/** The rows of the table that concern the gateway */
const GATEWAY_TABLE = LEGACY_ENV.filter((e) => e.scope === 'gateway');

/**
 * Merge values from environment and gateway.env; old variable names are mapped to the new ones. For each name the environment wins over
 * the file first, then the new name over the old one, whatever the source (a12b-3: PFORTE_COOKIE_SECURE=0 in the environment used to beat
 * GATEWAY_COOKIE_SECURE=1 from the file).
 * @param {Record<string, string|undefined>} env usually process.env
 * @returns {{ dataFolder: string, w: Record<string, string|undefined>, lines: string[] }} Data folder, values, hint lines about old names
 */
function readValues(env) {
  const own = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined));
  const dataFolder = path.resolve(legacyEnvTranslate(own, GATEWAY_TABLE).values.GATEWAY_DATA_DIR || path.join(programFolder(), 'data'));
  const file = fileValues(dataFolder);
  const found = legacyEnvTranslate({ ...file.values, ...own }, GATEWAY_TABLE);
  return { dataFolder, w: found.values, lines: [...file.lines, ...legacyEnvLines(found)] };
}

/**
 * Build and check the configuration from the environment and gateway.env.
 * @param {Record<string, string|undefined>} env usually process.env
 * @returns {{ enabled: boolean, dataFolder: string, port: number, host: string, syncPort: number, syncHost: string, windowSec: number,
 *   maxBodyBytes: number, eventPage: number, proxy: boolean, cookieSecure: boolean, proxyAddresses: string[], allowHttp: boolean,
 *   docker: boolean, innerNetworks: string[], dbAside: boolean, appDataDirs: string[], dbFile: string, keyFile: string, files: boolean,
 *   fileMaxBytes: number, filesSpaceBytes: number, fileDayBytes: number,
 *   fileUploadsPerDay: number, appSilentSec: number, clamd: ReturnType<typeof clamdTarget>, clamdStrict: boolean, clamdMaxBytes: number, filesFolder: string,
 *   imageMaxBytes: number, imagesPerWish: number, imageScan: boolean, legacyLines: string[] }}
 * @throws {ConfigError} on unusable values
 */
export function loadConfig(env) {
  const { dataFolder, w, lines } = readValues(env);
  const k = {
    legacyLines: lines,
    enabled: TRUE.has(String(w.GATEWAY_ENABLED || '').toLowerCase()), dataFolder,
    port: number('GATEWAY_PORT', w.GATEWAY_PORT, DEFAULTS.port, 0, PORT_MAX), host: address('GATEWAY_HOST', w.GATEWAY_HOST, DEFAULTS.host),
    syncPort: number('GATEWAY_SYNC_PORT', w.GATEWAY_SYNC_PORT, DEFAULTS.syncPort, 0, PORT_MAX),
    syncHost: address('GATEWAY_SYNC_HOST', w.GATEWAY_SYNC_HOST, DEFAULTS.syncHost),
    windowSec: number('GATEWAY_WINDOW_SEC', w.GATEWAY_WINDOW_SEC, DEFAULTS.windowSec, 1, WINDOW_MAX_SEC),
    maxBodyBytes: number('GATEWAY_MAX_BODY', w.GATEWAY_MAX_BODY, DEFAULTS.maxBodyBytes, 1, BODY_MAX_BYTES),
    eventPage: number('GATEWAY_EVENT_PAGE', w.GATEWAY_EVENT_PAGE, DEFAULTS.eventPage, 1, PAGE_MAX),
    proxy: TRUE.has(String(w.GATEWAY_PROXY || '').toLowerCase()), cookieSecure: TRUE.has(String(w.GATEWAY_COOKIE_SECURE || '').toLowerCase()),
    proxyAddresses: addressList('GATEWAY_PROXY_ADDRESSES', w.GATEWAY_PROXY_ADDRESSES, PROXY_DEFAULT),
    allowHttp: TRUE.has(String(w.GATEWAY_ALLOW_HTTP_FROM_OUTSIDE || '').toLowerCase()),
    docker: inDocker(w.GATEWAY_DOCKER), innerNetworks: insideMeshes(w.GATEWAY_INNER_NETWORKS),
    dbAside: !OUT.has(String(w.GATEWAY_BROKEN_DB_ASIDE || '').toLowerCase()),
    appDataDirs: appDataList(w.GATEWAY_APP_DATA), dbFile: path.join(dataFolder, 'gateway.db'), keyFile: path.join(dataFolder, 'sync-key.json'),
    ...fileConfig(w, dataFolder), ...imageConfig(w),
  };
  // Port 0 = chosen by the system (tests only); the same fixed ports would make the second start fail
  if (k.port !== 0 && k.port === k.syncPort) throw new ConfigError('GATEWAY_PORT und GATEWAY_SYNC_PORT dürfen nicht gleich sein.');
  return k;
}
