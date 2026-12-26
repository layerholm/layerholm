// Folders the app creates at start. If a file lies where a folder belongs (or the folder cannot be created), the start ends with a
// German sentence that names the path and what to do, instead of a stack trace (EEXIST/ENOTDIR).
import fs from 'node:fs';
import path from 'node:path';

/**
 * The part of the path that exists and is not a folder.
 * @param {string} folder
 * @returns {string|null} null if nothing is in the way
 */
function fileInTheWay(folder) {
  let part = path.resolve(folder);
  while (!fs.existsSync(part) && part !== path.dirname(part)) part = path.dirname(part);
  return fs.existsSync(part) && !fs.statSync(part).isDirectory() ? part : null;
}

/**
 * Message for a folder that could not be created.
 * @param {string} folder
 * @param {NodeJS.ErrnoException} error
 * @returns {string} German, for the console
 */
function folderProblem(folder, error) {
  const file = fileInTheWay(folder);
  const head = `FEHLER: Layerholm startet nicht, der Ordner „${folder}“ lässt sich nicht anlegen.`;
  if (file) return `${head} „${file}“ ist eine Datei. Benenne sie um oder verschiebe sie und starte Layerholm neu.`;
  return `${head} Prüfe, ob Layerholm dort schreiben darf und ob Platz frei ist, und starte neu. Meldung des Systems: ${error.message}`;
}

/**
 * Create a folder the app needs; if that fails, say why and end the start.
 * @param {string} folder
 * @param {{ mode?: number, undo?: () => void }} [options] mode: rights for newly created folders; undo: what the start has already changed and has to
 *   take back before it ends
 * @returns {void}
 */
export function startFolder(folder, { mode, undo } = {}) {
  try { fs.mkdirSync(folder, { recursive: true, mode }); } catch (e) {
    console.error(folderProblem(folder, /** @type {NodeJS.ErrnoException} */ (e)));
    if (undo) undo();
    process.exit(1);
  }
}
