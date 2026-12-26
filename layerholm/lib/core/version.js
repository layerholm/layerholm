// Which version is running. One rule for every way of installing (package, install.sh from a clone, start-windows, Docker, add-on):
//   1. the file VERSION (release packages; install.sh writes it for a clone or a source ZIP); in a Git checkout it is passed over,
//      there it can only be a leftover of tools/build-packages.mjs and would hide every later change,
//   2. a Git checkout: „2026-12-24 (abc1234)“ on a release tag, else „2026-12-24 (Git abc1234)“, with changed files „(Git abc1234-1a2b3c4d)“,
//   3. otherwise from the content of the program: „2026-12-24 (Quelltext 1a2b3c4d)“, the date is the newest one in CHANGELOG.md.
// A changed program always gives another version, the same program the same one: the backup `Stand vorher` depends on that.
// The update check compares only the date of a version from source (lib/core/update-release.js).
// Usage:  node lib/core/version.js <program folder>   prints the line
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tagValid, versionParts, versionsDate } from './update-release.js';

/** Version when nothing can be read: every start then backs up (lib/core/package-info.js) */
export const UNKNOWN_VERSION = 'Fassung unbekannt';
/** Characters of a Git id and of a content id */
const GIT_CHARS = 7, HASH_CHARS = 8;
const GIT_TIMEOUT_MS = 20000;
/** The program: what counts for the content id */
const CONTENT = ['server.js', 'package.json', 'CHANGELOG.md', 'public', 'lib', 'ai', 'shared', 'legacy', 'gateway'];
/** Never part of the content id: runtime data, caches, hidden files */
const SKIPPED = /^(\.|__pycache__$|node_modules$)|\.(pyc|db|db-wal|db-shm|env)$/;
/** Heading of the change list: „## 25.12.2026: …“ */
const HEADING = /^## (\d{1,2})\.(\d{1,2})\.(\d{4})\b/gm;
const known = new Map();

/** Files below one entry of the program, relative to the program folder. @param {string} dir @param {string} rel @returns {string[]} */
function filesOf(dir, rel) {
  const full = path.join(dir, rel);
  if (!fs.existsSync(full)) return [];
  if (!fs.statSync(full).isDirectory()) return [rel];
  return fs.readdirSync(full).filter((name) => !SKIPPED.test(name) && `${rel}/${name}` !== 'gateway/data').flatMap((name) => filesOf(dir, `${rel}/${name}`));
}

/** Id of the program files. @param {string} dir @returns {string} */
function contentId(dir) {
  const files = CONTENT.flatMap((entry) => filesOf(dir, entry)).sort();
  if (!files.includes('server.js')) throw new Error(`no program in ${dir}`);
  const hash = crypto.createHash('sha256');
  for (const f of files) hash.update(`${f}\0`).update(fs.readFileSync(path.join(dir, f))).update('\0');
  return hash.digest('hex').slice(0, HASH_CHARS);
}

/** Newest date of the change list as YYYY-MM-DD ('' without one). @param {string} dir @returns {string} */
function changeDay(dir) {
  let text = '';
  try { text = fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8'); } catch { return ''; /* without the list no date */ }
  const days = [...text.matchAll(HEADING)].map(([, d, m, y]) => `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`);
  return days.sort().at(-1) || '';
}

/**
 * Ask Git about the checkout that holds the program folder.
 * @param {string} dir program folder
 * @param {string} top top folder of the checkout
 * @param {string[]} args
 * @returns {string}
 */
function git(dir, top, args) {
  const settings = ['--no-optional-locks', '-c', `safe.directory=${top.replace(/\\/g, '/')}`, '-c', 'core.fsmonitor=false'];
  return execFileSync('git', [...settings, '-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: GIT_TIMEOUT_MS }).trim();
}

/** Version of the newest release tag in the decoration of a commit ('' without one). @param {string} names @returns {string} */
function releaseDay(names) {
  const days = [...names.matchAll(/tag: ([^,]+)/g)].map((m) => m[1]).filter(tagValid).map((tag) => {
    const [, , , nr] = /** @type {number[]} */ (versionParts(tag));
    return { day: versionsDate(tag), nr };
  });
  const last = days.sort((a, b) => String(a.day).localeCompare(String(b.day)) || a.nr - b.nr).at(-1);
  return last ? `${last.day}${last.nr > 1 ? `-${last.nr}` : ''}` : '';
}

/**
 * Version of a Git checkout. Only the folder itself or its parent count as checkout, and only when server.js is tracked there
 * (a copy of the program inside another repository is not a checkout).
 * @param {string} dir program folder
 * @returns {string} '' without a checkout or without Git
 */
function gitVersion(dir) {
  const top = [dir, path.dirname(dir)].find((d) => fs.existsSync(path.join(d, '.git')));
  if (!top) return '';
  try {
    git(dir, top, ['ls-files', '--error-unmatch', 'server.js']);
    const [day, id, names = ''] = git(dir, top, ['log', '-1', '--format=%cs%x09%H%x09%D']).split('\t');
    const short = id.slice(0, GIT_CHARS);
    const changed = git(dir, top, ['status', '--porcelain', '--', '.']) !== '';
    if (changed) return `${day} (Git ${short}-${contentId(dir)})`;
    const release = releaseDay(names);
    return release ? `${release} (${short})` : `${day} (Git ${short})`;
  } catch { return ''; /* no Git here or a checkout it cannot read: the content decides */ }
}

/** Version from the content alone. @param {string} dir @returns {string} */
function sourceVersion(dir) {
  const day = changeDay(dir), id = `Quelltext ${contentId(dir)}`;
  return day ? `${day} (${id})` : id;
}

/** Content of the VERSION file ('' without one). @param {string} dir @returns {string} */
function versionFile(dir) {
  try { return fs.readFileSync(path.join(dir, 'VERSION'), 'utf8').trim(); } catch { return ''; /* clone or source ZIP */ }
}

/** Read the version of a program folder. @param {string} dir @returns {string} */
export function versionRead(dir) {
  try { return gitVersion(dir) || versionFile(dir) || sourceVersion(dir); } catch { return UNKNOWN_VERSION; }
}

/** Version of the running program: read once per folder. @param {string} dir @returns {string} */
export function versionOf(dir) {
  const key = path.resolve(dir);
  if (!known.has(key)) known.set(key, versionRead(key));
  return known.get(key);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(versionRead(path.resolve(process.argv[2] || '.')));
