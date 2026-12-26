// Find Chrome/Chromium for the documentation tools (R19): tools/build-booklets.mjs --pdf and tools/guide-images.mjs.
// Order: $CHROME (exactly as set), then the usual places of the system:
//   Windows  chrome.exe under Program Files, Program Files (x86) and %LOCALAPPDATA%
//   macOS    /Applications/Google Chrome.app and /Applications/Chromium.app
//   Linux    google-chrome, google-chrome-stable, chromium, chromium-browser in the search path
// When nothing is found, the message names all candidates and the variable $CHROME.
import fs from 'node:fs';
import path from 'node:path';

/** Program names that can be in the search path on Linux (and macOS with Homebrew) */
const PATH_NAMES = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome'];

/**
 * Fixed places per system.
 * @param {string} platform process.platform
 * @param {Record<string, string|undefined>} env environment
 * @returns {string[]}
 */
function fixedPlaces(platform, env) {
  if (platform === 'win32') {
    const rel = path.join('Google', 'Chrome', 'Application', 'chrome.exe');
    return [env.PROGRAMFILES || 'C:\\Program Files', env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', env.LOCALAPPDATA || '']
      .filter(Boolean).map((d) => path.join(d, rel));
  }
  if (platform === 'darwin') {
    return ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'];
  }
  return [];
}

/**
 * Places in the search path (PATH) for the known program names.
 * @param {string} platform process.platform
 * @param {Record<string, string|undefined>} env environment
 * @returns {string[]}
 */
function pathPlaces(platform, env) {
  const suffixes = platform === 'win32' ? ['.exe', ''] : [''];
  const folder = (env.PATH || env.Path || '').split(path.delimiter).filter(Boolean);
  return PATH_NAMES.flatMap((n) => folder.flatMap((d) => suffixes.map((e) => path.join(d, n + e))));
}

/**
 * Search for Chrome.
 * @param {{ env?: Record<string, string|undefined>, platform?: string, exists?: (p: string) => boolean }} [opt] environment, system and file check (replaceable for tests)
 * @returns {{ path: string|null, tried: string[] }} path found (or null) and all places checked
 */
export function chromeSearch({ env = process.env, platform = process.platform, exists = fs.existsSync } = {}) {
  if (env.CHROME) return { path: exists(env.CHROME) ? env.CHROME : null, tried: [`$CHROME = ${env.CHROME}`] };
  const candidates = [...fixedPlaces(platform, env), ...pathPlaces(platform, env)];
  return { path: candidates.find((k) => exists(k)) || null, tried: candidates };
}

/**
 * Message when there is no Chrome.
 * @param {string[]} tried places checked
 * @param {boolean} set was $CHROME set?
 * @returns {string}
 */
export function chromeError(tried, set) {
  if (set) return `Chrome nicht gefunden: ${tried[0]} gibt es nicht. $CHROME muss auf die Programmdatei zeigen (chrome.exe, google-chrome, chromium).`;
  const names = ['chrome.exe (Windows)', 'google-chrome / google-chrome-stable (Linux)', 'chromium / chromium-browser (Linux)', 'Google Chrome.app / Chromium.app (macOS)'];
  return `Chrome oder Chromium nicht gefunden. Gesucht: ${names.join(', ')}. Installiere einen davon oder setze $CHROME auf die Programmdatei.`;
}

/**
 * Chrome path for a tool; without a hit: message and exit with code 2.
 * @returns {string}
 */
export function chromePath() {
  const { path: found, tried } = chromeSearch();
  if (found) return found;
  console.error(chromeError(tried, !!process.env.CHROME));
  return process.exit(2);
}
