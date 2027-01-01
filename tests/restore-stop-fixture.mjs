// Fixture of tests/unit/restore-safety.test.mjs: restores a package and ends the process hard between the files and the database.
import { DatabaseSync } from 'node:sqlite';
import { createPackageImport } from '../layerholm/lib/core/package-info.js';

const [data, file] = process.argv.slice(2);
const db = new DatabaseSync(':memory:');
const trash = { restoreBackup: () => process.exit(7) };
await createPackageImport({ db, DATA_DIR: data, HttpError: Error, trash, today: () => '2026-12-31' }).importFile(file);
