// Failures of writing (disk full, permissions, faulty drive): the cause as German text, files that are only replaced once the new content is
// complete, and the handling of a failed encrypted snapshot (K1c).
import fs from 'node:fs';
import path from 'node:path';
import { errorText } from '../util/util.js';
import { HttpError } from '../http/http-error.js';

/** Cause of a write error in one sentence that a layperson understands */
const CAUSES = { ENOSPC: 'der Speicher ist voll', EDQUOT: 'das Kontingent ist aufgebraucht', EACCES: 'es fehlt die Schreibberechtigung',
  EPERM: 'es fehlt die Schreibberechtigung', EROFS: 'das Ziel ist schreibgeschützt',
  EIO: 'der Datenträger meldet einen Fehler', EISDIR: 'an der Stelle liegt ein Ordner', EMFILE: 'zu viele Dateien sind offen' };
/** SQLite result codes (lower byte) with the same meaning: read-only, I/O error, full */
const SQLITE_CODES = /** @type {Record<number, string>} */ ({ 8: 'EROFS', 10: 'EIO', 13: 'ENOSPC' });
/** Lower byte of an extended SQLite result code = its primary code */
const SQLITE_PRIMARY = 0xff;
/** Attempts and wait time when deleting */
const REMOVE_TRIES = 5, REMOVE_WAIT_MS = 100;
/** HTTP status `storage full` and `unavailable` (the UI shows 500 only as `Interner Fehler`, without the cause) */
const HTTP_NO_SPACE = 507, HTTP_UNAVAILABLE = 503;

/**
 * Cause of an error while writing as a German text (disk full, write-protected …), otherwise the message of the error.
 * @param {unknown} e error
 * @returns {string}
 */
export function writeCause(e) {
  const code = writeCode(e);
  if (!code || /** @type {any} */ (e)?.german) return errorText(e); // german: the message already names the cause
  return `${/** @type {Record<string, string>} */ (CAUSES)[code]} (${code})`;
}
/**
 * Code of a known write error, from the file system or from SQLite ('' = something else).
 * @param {unknown} e error
 * @returns {string}
 */
export function writeCode(e) {
  const { code = '', errcode = 0 } = /** @type {{ code?: string, errcode?: number }} */ (e ?? {});
  if (code === 'ERR_SQLITE_ERROR') return SQLITE_CODES[errcode & SQLITE_PRIMARY] ?? '';
  return Object.hasOwn(CAUSES, code) ? code : '';
}
/** Hidden name next to the target (packages skip hidden files). @param {string} file @returns {string} */
const sideName = (file) => path.join(path.dirname(file), `.${path.basename(file)}.tmp`);
/**
 * Write a file completely or not at all: on an error the previous content stays and no half file is left.
 * @param {string} file target
 * @param {string|Uint8Array} content
 * @returns {void}
 */
export function writeWhole(file, content) {
  const tmp = sideName(file);
  try { fs.writeFileSync(tmp, content); fs.renameSync(tmp, file); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
}
/**
 * Like writeWhole, without blocking the server.
 * @param {string} file target
 * @param {string|Uint8Array} content
 * @returns {Promise<void>}
 */
export async function writeWholeAsync(file, content) {
  const tmp = sideName(file);
  try { await fs.promises.writeFile(tmp, content); await fs.promises.rename(tmp, file); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
}
/**
 * Copy a file completely or not at all (same rule as writeWhole).
 * @param {string} source
 * @param {string} file target
 * @returns {void}
 */
export function copyWhole(source, file) {
  const tmp = sideName(file);
  try { fs.copyFileSync(source, tmp); fs.renameSync(tmp, file); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
}
const COMPARE_CHUNK = 1024 * 1024;
/** Same bytes in both files? @param {string} a @param {string} b @returns {boolean} */
export function sameContent(a, b) {
  const size = fs.statSync(a).size;
  if (size !== fs.statSync(b).size) return false;
  const fa = fs.openSync(a, 'r'), fb = fs.openSync(b, 'r'), x = Buffer.alloc(COMPARE_CHUNK), y = Buffer.alloc(COMPARE_CHUNK);
  try {
    /** Chunk of both files from a position on equal? */
    const same = (/** @type {number} */ at) => x.subarray(0, fs.readSync(fa, x, 0, COMPARE_CHUNK, at)).equals(y.subarray(0, fs.readSync(fb, y, 0, COMPARE_CHUNK, at)));
    for (let at = 0; at < size; at += COMPARE_CHUNK) if (!same(at)) return false;
    return true;
  } finally { fs.closeSync(fa); fs.closeSync(fb); }
}
/**
 * Put a file into a folder without overwriting one: the same content is left where it is, another content gets a counter
 * in the name ("part (2).gcode.3mf").
 * @param {string} source
 * @param {string} dir target folder
 * @param {string} name wanted file name
 * @returns {{ ok: true, file: string, present: boolean, renamed: boolean }} present = it was there already
 */
export function copyIntoShare(source, dir, name) {
  const ext = /(\.gcode)?\.[^.]*$/i.exec(name)?.[0] || '', stem = name.slice(0, name.length - ext.length);
  for (let n = 1; ; n++) {
    const file = n === 1 ? name : `${stem} (${n})${ext}`, target = path.join(dir, file);
    const present = fs.existsSync(target);
    if (present && !sameContent(source, target)) continue;
    if (!present) copyWhole(source, target);
    return { ok: true, file, present, renamed: n > 1 };
  }
}
/**
 * Delete a file and, with a locked handle (Windows, the stream is still closing), retry briefly; reports a remainder loudly but does not throw.
 * @param {string} file file
 * @returns {Promise<void>}
 */
export async function removeSure(file) {
  for (let i = 0; i < REMOVE_TRIES; i++) {
    if (tryRemove(file, i === REMOVE_TRIES - 1)) return;
    await new Promise((resolve) => setTimeout(resolve, REMOVE_WAIT_MS));
  }
}
/**
 * Delete a file once.
 * @param {string} file file
 * @param {boolean} last last attempt: an error is reported loudly
 * @returns {boolean} true = deleted
 */
function tryRemove(file, last) {
  try { fs.rmSync(file, { force: true }); return true; } catch (e) {
    if (last) console.error(`FEHLER: ${file} konnte nicht gelöscht werden, bitte von Hand entfernen –`, errorText(e));
    return last;
  }
}
/**
 * Error for a failed encryption step: 507 if storage is full, otherwise 503, with the cause in the German text.
 * @param {string} what occasion, starts the message (e.g. the state before the update)
 * @param {unknown} cause error while writing
 * @returns {HttpError}
 */
export function encryptFailure(what, cause) {
  console.error(`${what} wurde nicht verschlüsselt, der Zwischenstand ist gelöscht –`, errorText(cause));
  const full = ['ENOSPC', 'EDQUOT'].includes(String(/** @type {any} */ (cause)?.code));
  return new HttpError(full ? HTTP_NO_SPACE : HTTP_UNAVAILABLE, `${what} konnte nicht verschlüsselt werden: ${writeCause(cause)}. `
    + 'Der unverschlüsselte Zwischenstand wurde gelöscht, es wurde nichts verändert. Behebe die Ursache und versuche es noch einmal.');
}

/**
 * Close a write stream and wait for it, before its file is removed. The stream opens the file in the background: removing before it is closed
 * can run before the file exists, and the file would then stay.
 * @param {import('node:fs').WriteStream|null} stream
 * @returns {Promise<void>}
 */
export async function closeStream(stream) {
  if (stream && !stream.closed) await /** @type {Promise<void>} */ (new Promise((ok) => { stream.once('close', () => ok()); stream.destroy(); }));
}
