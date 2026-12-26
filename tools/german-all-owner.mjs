// Owner of a file: every file of the repository belongs to exactly one package (1..6) of the English-names work, listed in
// tools/name-owner-map.json. An explicit entry in `files` wins, then the first matching glob of `rules` (`**` = any folders, `*` = one name part).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAP_FILE = path.join(ROOT, 'tools', 'name-owner-map.json');

/**
 * Glob to regular expression.
 * @param {string} glob pattern with `**` and `*`
 * @returns {RegExp}
 */
export function globToRegExp(glob) {
  const body = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\/\*\*$/, '\u0001').replace(/\*\*\//g, '\u0000').replace(/\*/g, '[^/]*')
    .replace(/\u0000/g, '(?:.*/)?').replace(/\u0001/g, '(?:/.*)?');
  return new RegExp(`^${body}$`);
}

/**
 * Read the owner map and prepare the rules.
 * @param {string} [file] path of the map (default: tools/name-owner-map.json)
 * @returns {{ packages: Record<string, string>, shared: { path: string, rule: string }[], files: Record<string, number>, rules: { re: RegExp, glob: string, pkg: number }[] }}
 */
export function loadOwnerMap(file = MAP_FILE) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  return { packages: raw.packages, shared: raw.shared, files: raw.files, rules: raw.rules.map(([glob, pkg]) => ({ re: globToRegExp(glob), glob, pkg })) };
}

/**
 * Package number of a file, or 0 when no entry matches.
 * @param {ReturnType<typeof loadOwnerMap>} map owner map
 * @param {string} rel path relative to the repository
 * @returns {number}
 */
export function ownerOf(map, rel) {
  if (rel in map.files) return map.files[rel];
  const rule = map.rules.find((r) => r.re.test(rel));
  return rule ? rule.pkg : 0;
}
