// A restore never loses a file it replaces: the previous one stays aside until the database is in place. A failed restore puts the files back;
// after a hard stop they lie in backups/replaced-files-…. Used by the package import (lib/core/package-info.js) and the database restore of a
// .db backup (lib/backup/backups.js).
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { errorText } from '../util/util.js';
import { copyWhole, sameContent, writeCause, writeCode } from './write-failure.js';

/** Folder in the backup folder with the replaced files of a restore that has not finished */
export const REPLACED_PREFIX = 'replaced-files-';
/** Message for a database that fails the check (nothing has been written yet) */
export const BROKEN_DATABASE = 'Die Datenbank in der Sicherung ist beschädigt. Es wurde nichts geändert. Nimm eine andere Sicherung.';
const HTTP_BAD_REQUEST = 400, HTTP_NO_SPACE = 507;
const RANDOM_BASE = 36, RANDOM_END = 8;
/** Length of `YYYY-MM-DDTHH:MM:SS` in an ISO time */
const TO_SECONDS = 19;
/** @typedef {ReturnType<typeof createReplaced>} Replaced */

/**
 * Move the previous file aside. On another drive it is copied, unless the new file is identical (then nothing has to happen).
 * @param {string} target file that is about to be replaced
 * @param {string} saved place aside
 * @param {string} source new file
 * @returns {boolean} false = identical, leave the target as it is
 */
function setAside(target, saved, source) {
  fs.mkdirSync(path.dirname(saved), { recursive: true });
  try { fs.renameSync(target, saved); } catch {
    if (sameContent(source, target)) return false;
    copyWhole(target, saved);
  }
  return true;
}

/** Put one file back as it was. @param {string} target @param {string|null} saved null = there was none @returns {void} */
function putBack(target, saved) {
  fs.rmSync(target, { force: true });
  if (!saved) return;
  try { fs.renameSync(saved, target); } catch { copyWhole(saved, target); fs.rmSync(saved, { force: true }); }
}

/**
 * The files one restore replaces or adds.
 * @param {string} backupDir backup folder
 * @returns {{ put: (source: string, target: string, name: string, move: (from: string, to: string) => void) => void,
 *   undo: () => string, done: () => void }}
 */
export function createReplaced(backupDir) {
  const stamp = `${new Date().toISOString().slice(0, TO_SECONDS).replace(/:/g, '-')}-${Math.random().toString(RANDOM_BASE).slice(2, RANDOM_END)}`;
  const folder = `${REPLACED_PREFIX}${stamp}`, root = path.join(backupDir, folder);
  /** @type {[string, string|null][]} */
  const moved = [];
  return {
    /** Move a new file into place; `name` = its path inside the package. */
    put(source, target, name, move) {
      let saved = null;
      if (fs.existsSync(target)) {
        saved = path.join(root, name);
        if (!setAside(target, saved, source)) { fs.rmSync(source, { force: true }); return; }
      }
      moved.push([target, saved]); // before the move: a failed one is undone as well
      move(source, target);
    },
    /** Put everything back. Returns the folder that still holds files (''= everything is as before). */
    undo() {
      let left = 0;
      for (const [target, saved] of moved.reverse()) {
        try { putBack(target, saved); } catch (e) { left++; console.error('Zurücklegen gescheitert:', target, errorText(e)); }
      }
      if (!left) fs.rmSync(root, { recursive: true, force: true });
      return left ? folder : '';
    },
    /** The restore is complete: the previous files are not needed any more. */
    done() {
      if (!fs.existsSync(root)) return;
      // renamed first: a stop while deleting leaves a temporary folder that the start removes, not one that looks unfinished
      const gone = path.join(backupDir, `.restore-old-${stamp}`);
      try { fs.renameSync(root, gone); fs.rmSync(gone, { recursive: true, force: true }); } catch (e) { console.error('Alte Dateien bleiben liegen:', errorText(e)); }
    },
  };
}

/**
 * The error of a restore that failed while writing, in words the user can act on.
 * @param {any} e cause
 * @param {string} left folder with files that could not be put back ('' = everything is as before)
 * @param {import('./types.js').HttpErrorClass} HttpError
 * @returns {Error}
 */
export function restoreFailed(e, left, HttpError) {
  console.error('Zurückspielen gescheitert:', e);
  const cause = String(writeCause(e)).replace(/[.\s]+$/, '');
  const state = left ? `Einige Dateien sind schon ersetzt. Die alten liegen in backups/${left}.` : 'Deine Daten und Dateien sind wie vorher.';
  const status = e?.status || (['ENOSPC', 'EDQUOT'].includes(writeCode(e)) ? HTTP_NO_SPACE : HTTP_BAD_REQUEST);
  return Object.assign(new HttpError(status, `Das Zurückspielen ist gescheitert: ${cause}. ${state}`), e?.reason ? { reason: e.reason } : {});
}

/** Folders of restores that were interrupted. @param {string} backupDir @returns {string[]} */
export function replacedLeft(backupDir) {
  try { return fs.readdirSync(backupDir).filter((n) => n.startsWith(REPLACED_PREFIX)); } catch { return []; } // no backup folder yet
}

/**
 * Run the writing part of a restore: if it fails, the replaced files go back (the database rolls itself back).
 * @template T
 * @param {string} backupDir backup folder
 * @param {import('./types.js').HttpErrorClass} HttpError
 * @param {(replaced: Replaced) => Promise<T>} write
 * @returns {Promise<T>}
 */
export async function replacing(backupDir, HttpError, write) {
  const replaced = createReplaced(backupDir);
  let result;
  try { result = await write(replaced); } catch (e) { throw restoreFailed(e, replaced.undo(), HttpError); }
  replaced.done();
  return result;
}

/**
 * Does the whole file pass SQLite's quick_check? On its own connection, so that damage never touches the running database.
 * @param {string} file path
 * @returns {boolean}
 */
export function databaseSound(file) {
  try {
    const copy = new DatabaseSync(file, { readOnly: true });
    try { return copy.prepare('PRAGMA quick_check').get()?.quick_check === 'ok'; } finally { copy.close(); }
  } catch { return false; /* cannot even be opened */ }
}

/**
 * Remove photos and models of wishes that do not (or no longer) exist in the database or whose photo/file is deleted there –
 * after a media package: it may contain photos of deleted guests, the database (including the deletion list) is not restored in the process.
 * @param {import('./types.js').Db} db
 * @param {string} photoDir folder of the wish photos
 * @param {string} modelDir folder of the uploaded models
 * @returns {number} removed files/folders
 */
export function wishFilesWithoutWishRemove(db, photoDir, modelDir) {
  // without a wish table (print wishes never used, test database) nothing is known – then delete nothing
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'wishes'").get()) return 0;
  let n = 0;
  /** Remove every entry of the folder that no wish knows. @param {string} dir @param {Set<string>} known */
  const clear = (dir, known) => {
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      if (!known.has(f)) { fs.rmSync(path.join(dir, f), { recursive: true, force: true }); n++; }
    }
  };
  clear(photoDir, new Set(db.prepare('SELECT photo FROM wishes WHERE photo IS NOT NULL').all().map((r) => String(r.photo))));
  clear(modelDir, new Set(db.prepare('SELECT id FROM wishes WHERE file_name IS NOT NULL').all().map((r) => String(r.id))));
  if (n) console.log(`Medienpaket: ${n} Wunsch-Datei(en) ohne Wunsch entfernt (gelöschte Gäste bleiben gelöscht)`);
  return n;
}
