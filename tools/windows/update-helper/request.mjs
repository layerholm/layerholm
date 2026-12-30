// What the update helper reads from the installation: the request of the app (NOT trusted), versions and the settings of the service.
import fs from 'node:fs';
import path from 'node:path';

const REQUEST_MAX = 64;
const REQUEST_AGE_MAX_S = 600;
const REQUEST_EARLY_S = 60;
const MS_PER_S = 1000;
const DEFAULT_PORT = 3000;
const TAG = /^v?(?:\d{4}\.\d{1,2}\.\d{1,2}|\d{4}-\d{1,2}-\d{1,2})(?:-\d{1,3})?$/;

/** A reason to stop: `code` for the app, the message for the log. It never contains anything from a rejected request. */
export class Refused extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) { super(message); this.code = code; }
}

/** Remove the request, whatever the app put there. A link goes itself, never its target. @param {string} file @returns {void} */
export function requestDrop(file) {
  try { fs.unlinkSync(file); } catch {
    try { fs.rmdirSync(file); } catch { /* gone already, or a folder with something in it: it stays and is refused again */ }
  }
}

/** The content, read once from an open file. @param {string} file @param {number} now @returns {string} */
function requestRead(file, now) {
  if (!fs.lstatSync(file).isFile()) throw new Refused('bad-request', 'Auftrag ist keine normale Datei');
  const handle = fs.openSync(file, 'r');
  try {
    const stat = fs.fstatSync(handle);
    if (!stat.isFile() || stat.size > REQUEST_MAX) throw new Refused('bad-request', 'Auftrag ist zu groß oder keine normale Datei');
    const age = (now - stat.mtimeMs) / MS_PER_S;
    if (age > REQUEST_AGE_MAX_S || age < -REQUEST_EARLY_S) throw new Refused('old-request', `Auftrag ist zu alt (${Math.round(age)} s)`);
    const data = Buffer.alloc(REQUEST_MAX);
    return data.toString('utf8', 0, fs.readSync(handle, data, 0, REQUEST_MAX, 0)).trim();
  } finally { fs.closeSync(handle); }
}

/**
 * Take the request: read it once and remove it.
 * @param {string} file
 * @param {number} now
 * @returns {string|null} release name, null = there is none
 * @throws {Refused}
 */
export function requestTake(file, now) {
  try { fs.lstatSync(file); } catch { return null; /* started without a request */ }
  try {
    const tag = requestRead(file, now);
    if (!TAG.test(tag)) throw new Refused('bad-request', 'Auftrag enthält keinen Release-Namen');
    return tag;
  } catch (e) {
    if (e instanceof Refused) throw e;
    throw new Refused('bad-request', 'Auftrag nicht lesbar');
  } finally { requestDrop(file); }
}

/** [year, month, day, number of the day], as lib/core/update-release.js reads it. @param {string} text @returns {number[]|null} */
export function versionParts(text) {
  const m = /(\d{4})[-.](\d{1,2})[-.](\d{1,2})(?:-(\d{1,3})(?!\d))?/.exec(text);
  return m && [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4] || 1)];
}
/** Do both texts name the same release? @param {string} a @param {string} b @returns {boolean} */
export const sameVersion = (a, b) => !!versionParts(a) && String(versionParts(a)) === String(versionParts(b));
/** Is the release newer than what is installed? @param {string} tag @param {string} installed @returns {boolean} */
export function isNewer(tag, installed) {
  const [a, b] = [versionParts(tag), versionParts(installed)];
  if (!a || !b) return false;
  const at = a.findIndex((n, i) => n !== b[i]);
  return at >= 0 && a[at] > b[at];
}

/** First line of the VERSION file. @param {string} root program folder @returns {string} '' without one */
export function installedVersion(root) {
  try { return fs.readFileSync(path.join(root, 'app', 'VERSION'), 'utf8').split(/\r?\n/)[0].trim(); } catch { return ''; /* development copy */ }
}

/** Value of an environment variable in the description of a service. @param {string} xml @param {string} name @returns {string} '' = not there */
export function serviceValue(xml, name) {
  return (new RegExp(`<env name="${name}" value="([^"]*)"`).exec(xml)?.[1] || '')
    .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&amp;', '&');
}

/**
 * Data folder and port from the service description the setup writes (layerholm-service.xml, only administrators may change it).
 * @param {string} root program folder
 * @returns {{ dataDir: string, port: number }}
 */
export function serviceSettings(root) {
  const xml = fs.readFileSync(path.join(root, 'layerholm-service.xml'), 'utf8');
  const dataDir = serviceValue(xml, 'DATA_DIR');
  if (!path.isAbsolute(dataDir)) throw new Error('DATA_DIR is missing in layerholm-service.xml');
  return { dataDir, port: Number(serviceValue(xml, 'PORT')) || DEFAULT_PORT };
}
