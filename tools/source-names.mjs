// Helpers to read declared names from JavaScript sources (used by tools/ambiguous-names.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKIPPED_FOLDERS = ['node_modules', 'fixtures', 'public', 'data', 'vendor'];

/**
 * Source text without comments and without the content of strings.
 * @param {string} src source text
 * @returns {string}
 */
export function codeOnly(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:\\])\/\/.*$/gm, '$1')
    .replace(/([(,=:!&|?{;[]|^|\breturn)\s*\/(?![/*])(?:[^/\\\n[]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[a-z]*/gm, '$1 /x/')
    .replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, "''").replace(/`(?:[^`\\]|\\.)*`/g, '``');
}

/**
 * Names declared in a source text (function, class, const, let, var), without comments and strings.
 * @param {string} src source text
 * @returns {string[]}
 */
export function declaredNames(src) {
  const names = new Set();
  for (const m of codeOnly(src).matchAll(/\b(?:function\*?|class|const|let|var)\s+([A-Za-z_$][\w$äöüßÄÖÜ]*)/g)) names.add(m[1]);
  return [...names];
}

/**
 * JavaScript files of a folder (or the file itself), without vendor and test data folders.
 * @param {string} rel path relative to the repository
 * @returns {string[]}
 */
export function filesOf(rel) {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) return [];
  if (fs.statSync(abs).isFile()) return [rel];
  return fs.readdirSync(abs, { withFileTypes: true }).flatMap((e) => {
    const sub = `${rel}/${e.name}`;
    if (e.isDirectory()) return SKIPPED_FOLDERS.includes(e.name) ? [] : filesOf(sub);
    return /\.m?js$/.test(e.name) ? [sub] : [];
  });
}
