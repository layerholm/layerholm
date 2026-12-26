// Creates the file list of tools/type-check/tsconfig.browser.json from layerholm/public/index.html (R16).
// The load order of the <script> files then stands in one place only: index.html. The configuration stays in Git,
// so the diff and the type run stay visible; tools/check.mjs calls this before the type check.
// Usage:
//   node tools/browser-scripts.mjs            write the list into tsconfig.browser.json (only when it differs)
//   node tools/browser-scripts.mjs --check    write nothing, return 1 on a deviation
// Not included are vendor/ (foreign code, only declared via browser-globals.d.ts) and gen/ (made by the server when it delivers).
// Return: 0 = fine (or written), 1 = differs (only with --check), 2 = file is missing or has no "files" list.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeArgs } from './legacy-flags.mjs';

const HIER = path.dirname(fileURLToPath(import.meta.url));
const INDEX = path.join(HIER, '..', 'layerholm', 'public', 'index.html');
const CONFIG = path.join(HIER, 'type-check', 'tsconfig.browser.json');
/** First entry of the list: type declarations for the browser globals (no file from index.html) */
const DECLARATION = 'browser-globals.d.ts';
const FILES_BLOCK = /"files": \[[^\]]*\]/;

/**
 * Scripts from index.html in load order (without vendor/ and gen/).
 * @param {string} html content of index.html
 * @returns {string[]} file names relative to public/
 */
export function scriptsOutIndex(html) {
  return [...html.matchAll(/<script src="([^"]+\.js)"/g)].map((m) => m[1]).filter((f) => !f.startsWith('vendor/') && !f.startsWith('gen/'));
}

/**
 * Configuration text with a new "files" list (everything else stays character by character).
 * @param {string} text content of tsconfig.browser.json
 * @param {string[]} scripts file names relative to public/
 * @returns {string|null} new text, null when the text has no "files" list
 */
export function configNew(text, scripts) {
  if (!FILES_BLOCK.test(text)) return null;
  const lines = [DECLARATION, ...scripts.map((s) => `../../layerholm/public/${s}`)].map((f) => `    ${JSON.stringify(f)}`).join(',\n');
  return text.replace(FILES_BLOCK, () => `"files": [\n${lines}\n  ]`);
}

/**
 * Call from the command line.
 * @param {string[]} argv arguments
 * @returns {number} exit code
 */
export function main(argv) {
  argv = normalizeArgs(argv);
  if (!fs.existsSync(INDEX) || !fs.existsSync(CONFIG)) { console.error('index.html or tsconfig.browser.json is missing'); return 2; }
  const old = fs.readFileSync(CONFIG, 'utf8');
  const fresh = configNew(old, scriptsOutIndex(fs.readFileSync(INDEX, 'utf8')));
  if (fresh === null) { console.error('tsconfig.browser.json has no "files" list'); return 2; }
  if (fresh === old) { console.log('tsconfig.browser.json: file list matches index.html'); return 0; }
  if (argv.includes('--check')) { console.log('tsconfig.browser.json: file list differs from index.html (node tools/browser-scripts.mjs rewrites it)'); return 1; }
  fs.writeFileSync(CONFIG, fresh);
  console.log('tsconfig.browser.json: file list rewritten from index.html');
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
