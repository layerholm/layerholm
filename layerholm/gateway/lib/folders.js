// A file where a folder of the gateway belongs: say so in German instead of "key file missing" or a raw ENOTDIR at start.
import fs from 'node:fs';
import path from 'node:path';

/**
 * Stop with a German message if the folder path (or a part above it) is a file.
 * @param {string} folder
 * @returns {void}
 * @throws {Error}
 */
export function folderCheck(folder) {
  let found = path.resolve(folder);
  while (!fs.existsSync(found) && found !== path.dirname(found)) found = path.dirname(found);
  if (fs.statSync(found, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`Der Ordner „${folder}“ lässt sich nicht anlegen. „${found}“ ist eine Datei. Benenne sie um oder verschiebe sie und starte den Gast-Zugang neu.`);
  }
}
