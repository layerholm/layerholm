// What programs the tests need - and what is missing on this machine.
// One source for tests/all.mjs (header line of the run), tests/helpers.mjs (skipping inside a script) and tools/check.mjs.
// Mandatory = without it parts of the tests cannot run; they then report "SKIPPED", never a failure.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'layerholm');

/**
 * Find a program on the search path (without starting anything).
 * @param {string} name program name without extension
 * @returns {boolean}
 */
export function inPath(name) {
  const suffixes = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  return (process.env.PATH || '').split(path.delimiter).filter(Boolean).some((d) => suffixes.some((e) => fs.existsSync(path.join(d, name + e))));
}

/**
 * Does the program run with --version (only if it is on the search path)?
 * @param {string} name program name
 * @param {string[]} [args] arguments to try
 * @returns {boolean}
 */
function running(name, args = ['--version']) {
  return inPath(name) && spawnSync(name, args, { stdio: 'ignore', timeout: 120000 }).status === 0;
}

/**
 * Are system fonts for PDF receipts present? Uses the same search as the app (lib/pdf/ttf.js).
 * @returns {Promise<boolean>}
 */
export async function fontsPresent() {
  const { findFonts } = await import(pathToFileURL(path.join(APP, 'lib', 'pdf', 'ttf.js')).href);
  return !!findFonts(path.join(os.tmpdir(), 'layerholm-no-fonts'));
}

/**
 * Programs missing for the tests.
 * @returns {Promise<Array<{ name: string, hint: string, usedFor: string, mandatory: boolean }>>}
 */
export async function missingPrograms() {
  const missing = [];
  if (!(await fontsPresent())) {
    missing.push({ name: 'fonts-dejavu-core', hint: 'Debian/Ubuntu: apt install fonts-dejavu-core', mandatory: true,
      usedFor: 'PDF-Belege in den Tests belegarchiv, belegleser, mail, platten-mahnwesen, zugferd' });
  }
  if (!running('ffmpeg')) missing.push({ name: 'ffmpeg', hint: 'apt install ffmpeg', usedFor: 'Zeitraffer-Video', mandatory: false });
  if (!running('bash', ['-c', 'echo ok'])) {
    missing.push({ name: 'bash', hint: 'Linux/macOS: bash; Windows: Git for Windows', mandatory: false, usedFor: 'Installationsskripte (Tests install-*, docker-entrypoint)' });
  }
  if (!running('git')) missing.push({ name: 'git', hint: 'apt install git', usedFor: 'Test gitignore-geheimnisse', mandatory: false });
  return missing;
}

/**
 * Header lines for the run: one line per missing program with the package name and the consequence.
 * @returns {Promise<string[]>}
 */
export async function environmentLines() {
  return (await missingPrograms()).map((f) => `Umgebung unvollständig: ${f.name} fehlt (${f.hint}) – betrifft: ${f.usedFor}; das wird übersprungen.`);
}
