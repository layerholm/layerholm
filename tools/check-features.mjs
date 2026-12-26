// Checks the list of features (layerholm/lib/core/features.js): every key only once, and every key that the
// server or browser asks for (feat...('...') like feat/featOn/featureOn, functionAn('...'), ...FeatOn('...'), isOn(..., '...')) is in the list.
// Why: unknown keys count as "on", so a typo would silently never switch a feature off.
// Also: nobody reads the stored choice (ui.features) themselves, otherwise they rebuild the defaults and drift
// apart as soon as a defaultOn changes. Allowed only in DIRECT_ALLOWED (with a reason).
// Usage: node tools/check-features.mjs  (exit 1 on a deviation); also runs before the package build
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'layerholm');
const { FEATURES } = await import(pathToFileURL(path.join(APP, 'lib', 'core', 'features.js')).href);
// All queries with a fixed key: feat...('x') (feat, featOn, featureOn, featTitle ...), functionAn('x'), ...FeatOn('x')
// and isOn(settings, 'x') - check run 8, J8-03: functionAn was missed before
// Key in '...', "..." or `...` (check run 9, J9-09: before, only single quotes)
const QUERY = /\b(?:feat[A-Za-z]*|functionAn|[a-z]+FeatOn|isOn\([^,()]+,)\s*\(?\s*(['"`])([a-z_]+)\1/g;
/**
 * Direct access to the stored choice: ....features, ...['features'] and destructuring like const { features } = s.ui
 * (the check missed the last two until check run 9, J9-09).
 */
const DIRECT = /\.features\b|\[\s*(['"`])features\1\s*\]|\{[^{}]*\bfeatures\b[^{}]*\}\s*=(?![=>])/g;
/** Files that may touch ui.features themselves: path relative to layerholm/ → reason. */
const DIRECT_ALLOWED = {
  'lib/core/features.js': 'isOn selbst',
  'lib/core/settings.js': 'stores the choice (setSettings checks the keys)',
  'lib/core/feature-names.js': 'table old → new and renaming of the stored choice (request and migration)',
  'lib/db/values-json.js': 'migration of the keys in the stored choice at start and on the way back (NAMES_VERSION 4)',
  'lib/core/demo.js': 'switches features on for the sample data and restores the choice afterwards',
  'public/feature-switches.js': 'feat() in the browser and the switches under Settings › Features',
};

/**
 * All .js files under server.js, lib/ and public/ (without vendor).
 * @returns {string[]} full paths
 */
function files() {
  const lib = fs.readdirSync(path.join(APP, 'lib'), { recursive: true }).map((n) => path.join(APP, 'lib', String(n)));
  const pub = fs.readdirSync(path.join(APP, 'public')).map((n) => path.join(APP, 'public', n));
  return [path.join(APP, 'server.js'), ...lib, ...pub].filter((n) => n.endsWith('.js'));
}

/**
 * Check one file: queried keys that do not exist, and lines that read the stored choice themselves.
 * @param {string} name path relative to layerholm/
 * @param {string} src source text
 * @param {Set<string>} known keys from lib/core/features.js
 * @returns {{ unknown: string[], direct: string[] }}
 */
export function fileCheck(name, src, known) {
  const unknown = [...src.matchAll(QUERY)].filter((m) => !known.has(m[2])).map((m) => `${name}: '${m[2]}'`);
  if (Object.hasOwn(DIRECT_ALLOWED, name)) return { unknown, direct: [] };
  const direct = [];
  src.split('\n').forEach((line, i) => { if (DIRECT.test(line)) direct.push(`${name}:${i + 1}`); DIRECT.lastIndex = 0; });
  return { unknown, direct };
}

/**
 * Call from the command line: check all files and report.
 * @returns {number} exit code (0 fine, 1 deviation)
 */
function main() {
  const key = FEATURES.map((f) => f.key);
  const duplicate = key.filter((k, i) => key.indexOf(k) !== i);
  const known = new Set(key);
  const unknown = [], direct = [];
  for (const file of files()) {
    const r = fileCheck(path.relative(APP, file).replace(/\\/g, '/'), fs.readFileSync(file, 'utf8'), known);
    unknown.push(...r.unknown);
    direct.push(...r.direct);
  }
  if (duplicate.length) console.error(`Duplicate keys in lib/core/features.js: ${duplicate.join(', ')}`);
  if (unknown.length) console.error(`Queried, but not in lib/core/features.js:\n  ${unknown.join('\n  ')}`);
  if (direct.length) console.error(`Reads ui.features itself (instead of isOn/featOn/feat):\n  ${direct.join('\n  ')}`);
  if (duplicate.length || unknown.length || direct.length) return 1;
  console.log(`Features: ${FEATURES.length} (${FEATURES.filter((f) => f.defaultOn === false).length} off by default): all queries known.`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) process.exitCode = main();
