// Database › the command that deletes what was set aside. Until the beta this file also turned the database back for an older version;
// v2026.12.29 reads the database as it is, so every other call only says so (the instructions of v2026.12.29 call this file).
//   node lib/db/names-rollback.js --drop-aside --data <data folder>      (the app is stopped meanwhile)
// install.sh and rollback-windows.ps1 look for the word --previous in this file; without it they pass the German switches of long ago:
//   node lib/db/names-rollback.js --data <data folder> --previous <folder> [--check | --yes | --auto | --values-back]
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { DB_NAME } from './database-name.js';
import { namesAsideDrop, asideDropMore } from './names-aside.js';

/** Return of --check: nothing to do */
const NOT_NEEDED = 3;

/**
 * Delete old tables, columns and settings that were set aside (--drop-aside).
 * @param {string} dataDir data folder
 * @returns {number} return value
 */
function asideDrop(dataDir) {
  const db = new DatabaseSync(path.join(dataDir, DB_NAME));
  try {
    const tables = namesAsideDrop(/** @type {any} */ (db)), more = asideDropMore(/** @type {any} */ (db));
    console.log(`${tables} beiseitegelegte Tabelle(n) gelöscht, ${more.columns} Spalte(n), ${more.settings} Einstellung(en).`);
    if (more.failed.length) console.log(`Nicht gelöscht, weil die Datenbank es nicht zulässt (Index oder Trigger hängt daran): ${more.failed.join(', ')}`);
    return 0;
  } finally { db.close(); }
}

/**
 * Command line.
 * @param {string[]} args arguments without node and script
 * @returns {number} return value
 */
export function main(args) {
  const dataDir = args.includes('--data') ? String(args[args.indexOf('--data') + 1] ?? '') : '';
  if (args.includes('--drop-aside')) return asideDrop(dataDir);
  console.log('Datenbank: Für den Weg zurück ist nichts zu tun. Die vorige Version liest sie, wie sie ist.');
  return args.includes('--check') ? NOT_NEEDED : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
