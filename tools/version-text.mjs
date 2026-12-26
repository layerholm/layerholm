// The line in layerholm/VERSION: „YYYY-MM-DD[-N] (commit)“. The app compares it with the tag of the newest GitHub release
// (lib/core/update-release.js), so it has to carry the date and the number of the day of the release that the package is built for:
// v2026.12.24-2 → „2026-12-24-2 (abc1234)“. Where the release name comes from, in this order:
//   1. LAYERHOLM_RELEASE=v2026.12.24-2 (or the argument of this script, used by the Docker workflow with the pushed tag)
//   2. a release tag on the built commit
//   3. otherwise today, with the next number if a release of today is already tagged
// Usage:  node tools/version-text.mjs [release name]   prints the line
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tagValid, versionParts, versionsDate } from '../layerholm/lib/core/update-release.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GIT = process.env.GIT || (process.platform === 'win32' && fs.existsSync('C:/Program Files/Git/cmd/git.exe') ? 'C:/Program Files/Git/cmd/git.exe' : 'git');

/**
 * Ask Git about this repository ('' without Git or without an answer).
 * @param {string[]} args
 * @returns {string}
 */
export function git(args) {
  try {
    return execFileSync(GIT, ['-c', `safe.directory=${ROOT.replace(/\\/g, '/')}`, '-C', ROOT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch { return ''; /* without Git */ }
}

/** Place of the number of the day in versionParts */
const DAY_NR = 3;

/** „YYYY-MM-DD“ or „YYYY-MM-DD-N“ of a release name. @param {string} name @returns {string} */
function versionDay(name) {
  const [, , , nr] = /** @type {number[]} */ (versionParts(name));
  return `${versionsDate(name)}${nr > 1 ? `-${nr}` : ''}`;
}

/**
 * Date part of the version.
 * @param {{ release?: string, headTags: string[], allTags: string[], today: string }} v
 * @returns {string}
 * @throws {Error} for a release name the app could not compare
 */
export function versionNumber({ release, headTags, allTags, today }) {
  if (release) {
    if (!tagValid(release)) throw new Error(`"${release}" is not a release name (expected v2026.12.24 or v2026.12.24-2)`);
    return versionDay(release);
  }
  const onHead = headTags.filter(tagValid).map(versionDay).sort(sameDayOrder);
  if (onHead.length) return onHead[onHead.length - 1];
  const used = allTags.filter((t) => tagValid(t) && versionsDate(t) === today).map((t) => /** @type {number[]} */ (versionParts(t))[DAY_NR]);
  return used.length ? `${today}-${Math.max(...used) + 1}` : today;
}

/** Order of two version day texts. @param {string} a @param {string} b @returns {number} */
function sameDayOrder(a, b) {
  const x = /** @type {number[]} */ (versionParts(a)), y = /** @type {number[]} */ (versionParts(b));
  const i = x.findIndex((n, k) => n !== y[k]);
  return i < 0 ? 0 : x[i] - y[i];
}

/** The version line of this checkout. @param {string} [release] @returns {string} */
export function versionLine(release = process.env.LAYERHOLM_RELEASE) {
  const day = versionNumber({ release, headTags: git(['tag', '--points-at', 'HEAD']).split('\n'), allTags: git(['tag', '--list']).split('\n'),
    today: new Date().toISOString().slice(0, 'YYYY-MM-DD'.length) });
  return `${day} (${git(['rev-parse', '--short', 'HEAD']) || 'development'})`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(versionLine(process.argv[2] || process.env.LAYERHOLM_RELEASE));
}
