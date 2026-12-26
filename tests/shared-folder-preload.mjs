// Preload for a test that runs several gateways on one database (node --import): they differ only in their settings. It switches the
// lock of the data folder off (shared/data-guard.js); tests/second-instance-test.mjs checks the lock itself.
import { DatabaseSync } from 'node:sqlite';

const exec = DatabaseSync.prototype.exec;
/** exec without the statement that takes the folder lock. @param {string} sql @returns {void} */
function execWithoutFolderLock(sql) {
  if (sql !== 'BEGIN EXCLUSIVE') exec.call(this, sql);
}
DatabaseSync.prototype.exec = execWithoutFolderLock;
