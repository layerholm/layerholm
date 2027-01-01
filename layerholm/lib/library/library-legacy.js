// Old names of the model library, read from the legacy tables (layerholm/legacy/aliases-p*.tsv), never written in code.
import { writeWholeAsync } from '../core/write-failure.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { legacyAliases } from '../../shared/legacy-files.js';

const LEGACY_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'legacy');
/** @type {ReturnType<typeof legacyAliases>|null} */
let table = null;

/**
 * Old names for a current name of one alias kind (e.g. an old file name in a model folder).
 * @param {string} kind alias kind (`file`, `json-key`)
 * @param {string} name current name
 * @returns {string[]}
 */
export function legacyNamesOf(kind, name) {
  table ??= legacyAliases(LEGACY_DIR);
  return table.filter((a) => a.kind === kind && a.name === name).map((a) => a.old);
}

/**
 * Path of a file in a model folder: the current name, or an old name when only that one exists.
 * @param {string} dir model folder
 * @param {string} name current file name
 * @returns {string}
 */
export function fileWithFallback(dir, name) {
  const current = path.join(dir, name);
  if (fs.existsSync(current)) return current;
  return legacyNamesOf('file', name).map((old) => path.join(dir, old)).find((p) => fs.existsSync(p)) ?? current;
}

/**
 * Delete the old-named copies of a file after the current one was written, so a stale copy never wins.
 * @param {string} dir model folder
 * @param {string} name current file name
 * @returns {void}
 */
export function dropOldFiles(dir, name) {
  for (const old of legacyNamesOf('file', name)) fs.rmSync(path.join(dir, old), { force: true });
}

/**
 * Write a file in a model folder (asynchronously) and delete its old-named copies.
 * @param {string} dir model folder
 * @param {string} name current file name
 * @param {Buffer} data content
 * @returns {Promise<void>}
 */
export async function writeFileDropOld(dir, name, data) {
  await writeWholeAsync(path.join(dir, name), data);
  dropOldFiles(dir, name);
}
