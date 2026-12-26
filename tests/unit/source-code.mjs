// Shared helper for unit tests that search the server source text ("no copy left outside of …").
// Not a test itself (name without .test). Searches layerholm/lib (recursively) and layerholm/server.js.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');

/** All .js files under a folder. @param {string} d @param {string[]} [out] @returns {string[]} */
function files(d, out = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) files(p, out); else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

/**
 * Server files (relative to layerholm/) whose source text matches the pattern – without the allowed file.
 * @param {RegExp} pattern
 * @param {string} allowed File name in which the pattern may appear (e.g. 'util.js')
 * @returns {string[]}
 */
export function serverFilesWith(pattern, allowed) {
  return [...files(path.join(APP, 'lib')), path.join(APP, 'server.js')]
    .filter((p) => path.basename(p) !== allowed && pattern.test(fs.readFileSync(p, 'utf8')))
    .map((p) => path.relative(APP, p).replace(/\\/g, '/'));
}
